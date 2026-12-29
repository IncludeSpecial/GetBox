import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  InstallOptions,
  InstallResult,
  Package,
  PackageDetails,
  PackageProvider,
  ProviderStatus,
  UpdateInfo,
} from './types.js';
import { getRuntimePaths, testWinget } from '../bootstrap/runtime.js';
import { runCliWithProgress } from './cli-progress.js';
import { cleanQuery } from './shell-args.js';
import { classifyError } from './install-errors.js';
import { parseWingetUpgrade } from '../updates/parse.js';

// WinGet is a native executable. Pass arguments directly so its intentional
// empty --query survives and package identifiers are never parsed by cmd.exe.
const execWinget = promisify(execFile);

async function runWinget(exe: string, args: string[], timeout: number) {
  const { stdout } = await execWinget(exe, args, { timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  return stdout;
}

/** winget prints in the Windows display language, so every label needs both forms. */
const FIELD_LABELS: Record<keyof PackageDetails, RegExp> = {
  description: /^(?:description|описание)\s*:\s*(.*)$/i,
  homepage: /^(?:homepage|publisher url|домашняя страница|url-адрес издателя)\s*:\s*(.*)$/i,
  publisher: /^(?:publisher|издатель)\s*:\s*(.*)$/i,
};

const ANY_LABEL = /^\s*[^\s:][^:]{0,40}:\s/;

/** `winget show` wraps long descriptions onto indented continuation lines. */
export function parseShowOutput(out: string): PackageDetails | undefined {
  const details: PackageDetails = {};
  const lines = out.split('\n');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    for (const [field, pattern] of Object.entries(FIELD_LABELS) as Array<[keyof PackageDetails, RegExp]>) {
      if (details[field]) continue;
      const match = pattern.exec(line);
      if (!match) continue;
      let value = match[1].trim();
      if (field === 'description') {
        for (let j = i + 1; j < lines.length; j++) {
          const next = lines[j];
          if (!next.trim() || ANY_LABEL.test(next)) break;
          value += ' ' + next.trim();
        }
      }
      if (value) details[field] = value;
    }
  }

  return details.description || details.homepage ? details : undefined;
}

/** winget uses non-zero exit codes when the package is already present — still a success for us. */
export function isWingetInstallSuccess(code: number, output: string): boolean {
  if (code === 0) return true;
  const text = output.slice(-3000);
  if (/Successfully installed|Успешно установлен/i.test(text)) return true;
  if (/already installed|already exists|существующ.*установлен|уже установлен/i.test(text)) return true;
  if (/No available upgrade|no applicable update|Доступные обновления не найдены|Более новые версии.*недоступны/i.test(text)) {
    return true;
  }
  // Common winget HRESULTs: already installed / no upgrade available
  if (code === -1978335189 || code === -1978335212) return true;
  return false;
}

/** The source-specific inventory always has Name, Id and Version columns.
 * A full-width cell leaves a single separating space. In that case recover
 * column offsets from the localized header, without splitting multi-word names. */
export function parseWingetList(output: string): Package[] {
  const lines = output.split(/\r?\n/);
  const divider = lines.findIndex((line) => /^\s*-{5,}\s*$/.test(line));
  if (divider < 1) return [];
  const columns = [...lines[divider - 1].split('\r').pop()!.matchAll(/\S+/g)];
  const idStart = columns[1]?.index;
  const versionStart = columns[2]?.index;
  const items: Package[] = [];
  for (const line of lines.slice(divider + 1)) {
    if (!line.trim()) continue;
    let [name, id, version] = line.trim().split(/\s{2,}/);
    if (!version && idStart && versionStart) {
      name = line.slice(0, idStart).trim();
      id = line.slice(idStart, versionStart).trim();
      version = line.slice(versionStart).trim();
    }
    if (!name || !version || !id || !/^[^-\s][^\s]*\.[^\s]+$/.test(id) || id.includes('…')) continue;
    items.push({ provider: 'winget', name, id, version });
  }
  return items;
}

export class WingetProvider implements PackageProvider {
  id = 'winget';
  displayName = 'winget';

  private wingetExe(): string | null {
    return getRuntimePaths().winget;
  }

  async available(): Promise<ProviderStatus> {
    const check = await testWinget();
    if (check.ok) return { ok: true, version: check.version };
    return {
      ok: false,
      message: 'winget недоступен. Требуется Windows 10/11 с App Installer.',
    };
  }

  async search(query: string): Promise<Package[]> {
    const exe = this.wingetExe();
    const q = cleanQuery(query);
    if (!exe || !q || !(await this.available()).ok) return [];
    try {
      const out = await runWinget(
        exe,
        ['search', q, '--accept-source-agreements', '--disable-interactivity'],
        60000,
      );
      return this.parseSearchOutput(out);
    } catch {
      return [];
    }
  }

  parseSearchOutput(out: string): Package[] {
    const results: Package[] = [];
    const lines = out.split('\n');
    let inTable = false;
    for (const line of lines) {
      if (line.includes('---')) {
        inTable = true;
        continue;
      }
      if (!inTable || !line.trim()) continue;
      const parts = line.trim().split(/\s{2,}/);
      if (parts.length < 2) continue;
      const name = parts[0];
      const id = parts[1] || name;
      if (id === 'Name' || id === '-----') continue;
      results.push({
        id,
        provider: this.id,
        name: name || id,
        version: parts[2],
      });
    }
    return results;
  }

  async listAll(): Promise<Package[]> {
    const exe = this.wingetExe();
    if (!exe) return [];
    const output = await runWinget(
      exe, ['search', '--query', '', '--source', 'winget', '--disable-interactivity'], 120000,
    );
    return parseWingetList(output);
  }

  async describe(packageId: string): Promise<PackageDetails | undefined> {
    const exe = this.wingetExe();
    if (!exe) return undefined;
    try {
      const out = await runWinget(
        exe,
        ['show', '--id', packageId, '-e', '--accept-source-agreements', '--disable-interactivity'],
        30000,
      );
      return parseShowOutput(out);
    } catch {
      return undefined;
    }
  }

  async install(packageId: string, opts: InstallOptions): Promise<InstallResult> {
    // A forced user scope excludes machine-only programs and their prerequisites.
    return this.run(packageId, ['install', '--id', packageId, '-e'], opts);
  }

  async upgrade(packageId: string, opts: InstallOptions): Promise<InstallResult> {
    return this.run(packageId, ['upgrade', '--id', packageId, '-e'], opts);
  }

  async installVersion(packageId: string, version: string, opts: InstallOptions): Promise<InstallResult> {
    return this.run(packageId, ['install', '--id', packageId, '-e', '--version', version, '--force'], opts);
  }

  async listUpgrades(): Promise<UpdateInfo[]> {
    const exe = this.wingetExe();
    if (!exe || !(await this.available()).ok) return [];
    const out = await runWinget(exe, ['upgrade', '--accept-source-agreements', '--disable-interactivity'], 120000);
    return parseWingetUpgrade(out).map((u) => ({ ...u, provider: this.id }));
  }

  private async run(packageId: string, base: string[], opts: InstallOptions): Promise<InstallResult> {
    const exe = this.wingetExe();
    if (!exe) return { ok: false, message: 'winget недоступен' };
    try {
      const args = [...base, '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity'];
      if (opts.quiet) args.push('--silent');
      const { code, output } = await runCliWithProgress(exe, args, {
        native: true,
        timeout: 600000,
        onProgress: opts.onProgress,
        signal: opts.signal,
      });
      const exitCode = code ?? 1;
      if (!isWingetInstallSuccess(exitCode, output)) {
        return { ok: false, errorCode: 'installer', message: `Ошибка winget: ${packageId}`, detail: output.slice(-500) };
      }
      return { ok: true, message: `Установлено: ${packageId}`, detail: output.slice(-500) };
    } catch (err) {
      const c = classifyError(err);
      return { ok: false, errorCode: c.code, message: c.code === 'cancelled' ? 'Установка отменена' : `Ошибка winget: ${packageId}`, detail: c.detail || c.message };
    }
  }

  async listInstalled(): Promise<Set<string>> {
    const exe = this.wingetExe();
    if (!exe || !(await this.available()).ok) return new Set();
    try {
      const out = await runWinget(exe, ['list', '--disable-interactivity'], 60000);
      const items = new Set<string>();
      let inTable = false;
      for (const line of out.split('\n')) {
        if (line.includes('---')) {
          inTable = true;
          continue;
        }
        if (!inTable) continue;
        const parts = line.trim().split(/\s{2,}/);
        if (parts.length >= 2 && parts[1]) items.add(parts[1]);
      }
      return items;
    } catch {
      return new Set();
    }
  }
}
