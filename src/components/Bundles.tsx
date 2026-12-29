import { useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import { packageKey, type MergedApp, type ProfileEntry, type QueueJob } from '../types';
import { AppCover } from './AppMonogram';
import { IconCheck, IconChevronRight } from './Icons';
import './bundles.css';

interface BundleProps {
  profiles: ProfileEntry[];
  appsByKey: Map<string, MergedApp>;
}

function resolveApps(profile: ProfileEntry, appsByKey: Map<string, MergedApp>) {
  return profile.packages.flatMap(({ provider, packageId }) => appsByKey.get(packageKey(provider, packageId)) ?? []);
}

function labels(profile: ProfileEntry, locale: string) {
  return {
    name: locale === 'en' ? profile.nameEn ?? profile.name : profile.name,
    description: locale === 'en' ? profile.descriptionEn ?? profile.description : profile.description,
  };
}

export function BundlePreview({ profiles, appsByKey, onBrowse }: BundleProps & { onBrowse: (id?: string) => void }) {
  const { t, locale } = useI18n();
  if (!profiles.length) return null;
  return (
    <section className="profiles-section">
      <div className="shelf-header">
        <h3 className="shelf-title">{t.hero.profiles}</h3>
        <span className="shelf-count">{profiles.length}</span>
        <div className="shelf-spacer" />
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onBrowse()}>{t.app.seeAll}</button>
      </div>
      <div className="profiles-grid profiles-grid--preview">
        {profiles.slice(0, 4).map((profile) => {
          const apps = resolveApps(profile, appsByKey);
          return (
            <button type="button" key={profile.id} className="profile-card profile-preview" onClick={() => onBrowse(profile.id)}>
              <span className="profile-icons" aria-hidden>
                {apps.map((app) => <AppCover key={app.id} name={app.name} iconUrl={app.iconUrl} size="xs" />)}
                <IconChevronRight size={16} />
              </span>
              <strong>{labels(profile, locale).name}</strong>
              <span className="profile-summary">{apps.map((app) => app.name).join(', ')}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

interface BundleBrowserProps extends BundleProps {
  firstId?: string;
  jobs: Map<string, QueueJob>;
  onOpen: (app: MergedApp) => void;
  onInstall: (profileId: string, selected: string[]) => Promise<void>;
}

export function BundleBrowser({ firstId, profiles, appsByKey, jobs, onOpen, onInstall }: BundleBrowserProps) {
  const { t, locale } = useI18n();
  const [filter, setFilter] = useState('');
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState<string>();
  const query = filter.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const first = profiles.find((p) => p.id === firstId);
  const ordered = first ? [first, ...profiles.filter((p) => p !== first)] : profiles;
  const matches = ordered.map((profile) => ({
    profile, apps: resolveApps(profile, appsByKey), ...labels(profile, locale),
  })).filter(({ profile, apps, description }) => {
    if (!query.length) return true;
    const text = [profile.name, profile.nameEn, description, ...apps.flatMap((app) => [app.name, app.id])].join(' ').toLowerCase();
    return query.every((term) => text.includes(term));
  });

  function toggle(key: string) {
    setExcluded((previous) => {
      const next = new Set(previous);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  async function submit(id: string, ids: string[]) {
    setSubmitting(id);
    try {
      await onInstall(id, ids);
    } finally {
      setSubmitting(undefined);
    }
  }

  return (
    <section className="bundle-browser">
      <div className="list-heading">
        <h2 className="page-title">{t.hero.profiles}<span className="page-count" aria-live="polite">{matches.length}</span></h2>
        <input type="search" className="packages-filter" value={filter} placeholder={t.bundles.search}
          aria-label={t.bundles.search} onChange={(event) => setFilter(event.target.value)} />
      </div>
      <p className="page-hint">{t.bundles.hint}</p>
      {!matches.length && (
        <div className="empty-state empty-state--compact">
          <h3>{t.bundles.empty}</h3>
          <button type="button" className="btn btn-secondary" onClick={() => setFilter('')}>{t.bundles.reset}</button>
        </div>
      )}
      <div className="profiles-grid">
        {matches.map(({ profile, apps, name, description }) => {
          const choices = apps.map((app) => {
            const status = jobs.get(packageKey(app.provider, app.id))?.status;
            const queued = status === 'pending' || status === 'running';
            const key = profile.id + ':' + app.id;
            return { app, key, queued, checked: !app.isInstalled && !queued && !excluded.has(key) };
          });
          const ids = choices.filter((item) => item.checked).map(({ app }) => app.id);
          const complete = apps.length > 0 && apps.every((app) => app.isInstalled);
          const busy = choices.some((item) => item.queued);
          const action = ids.length ? `${t.app.install} (${ids.length})`
            : complete ? t.bundles.ready : busy ? t.bundles.queued : t.bundles.choose;
          return (
            <article key={profile.id} className="profile-card" aria-label={name}>
              <h3>{name}</h3>
              <p>{description}</p>
              <ul className="profile-apps">
                {choices.map(({ app, key, queued, checked }) => (
                  <li key={key} className="profile-choice">
                    <label>
                      {app.isInstalled || queued ? (
                        <span className="profile-mark" title={app.isInstalled ? t.nav.installed : t.bundles.queued}>
                          {app.isInstalled ? <IconCheck size={16} /> : <span className="desc-spinner" />}
                          <span className="visually-hidden">{app.isInstalled ? t.nav.installed : t.bundles.queued}</span>
                        </span>
                      ) : (
                        <input type="checkbox" checked={checked} onChange={() => toggle(key)} />
                      )}
                      <span aria-hidden><AppCover name={app.name} iconUrl={app.iconUrl} size="xs" /></span>
                      <span className="profile-app-name" title={app.name}>{app.name}</span>
                    </label>
                    <button type="button" className="btn-icon" aria-label={t.app.details + ' · ' + app.name} title={t.app.details} onClick={() => onOpen(app)}>
                      <IconChevronRight size={15} />
                    </button>
                  </li>
                ))}
              </ul>
              <button type="button" className="btn btn-secondary btn-sm" disabled={!ids.length || !!submitting}
                aria-label={action + ' · ' + name} aria-busy={submitting === profile.id}
                onClick={() => void submit(profile.id, ids)}>
                {action}
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}
