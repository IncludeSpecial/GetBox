import type { MergedApp, ProfileEntry } from '../providers/types.js';

type Lookup = (provider: string, id: string) => MergedApp | undefined;
type Queued = (provider: string, id: string) => boolean;

/** Recheck both the selection and live queue before starting a bundle.
 * Only package references from the bundled profile may reach the installer. */
export function planProfileInstall(
  profile: ProfileEntry,
  selected: unknown,
  lookup: Lookup,
  isQueued: Queued,
) {
  const available = new Set(profile.packages.map((pkg) => pkg.packageId));
  if (selected !== undefined && (!Array.isArray(selected) || selected.some((id) => !available.has(id)))) {
    return null;
  }
  const include = selected === undefined ? available : new Set<string>(selected);
  const items = [];
  for (const { provider, packageId } of profile.packages) {
    if (!include.delete(packageId)) continue;
    const app = lookup(provider, packageId);
    if (!app) return null;
    if (!app.isInstalled && !isQueued(provider, packageId)) {
      items.push({ provider, packageId, name: app.name });
    }
  }
  return items;
}
