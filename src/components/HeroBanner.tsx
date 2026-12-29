import { useI18n } from '../i18n/I18nContext';
import { appDescription } from '../i18n/helpers';
import type { MergedApp, QueueJob } from '../types';
import { AppCover } from './AppMonogram';
import { NavIcon, IconChevronRight } from './Icons';
import { InstallButton } from './InstallButton';

interface HeroBannerProps {
  featured: MergedApp;
  related: MergedApp[];
  job?: QueueJob;
  onInstall: (app: MergedApp) => void;
  onRetry?: (app: MergedApp) => void;
  onCancel?: (jobId: string) => void;
  onOpen: (app: MergedApp) => void;
  onSelect: (app: MergedApp) => void;
}

export function HeroBanner({ featured, related, job, onInstall, onRetry, onCancel, onOpen, onSelect }: HeroBannerProps) {
  const { t } = useI18n();
  const desc = appDescription(featured, t);
  const tag = featured.pickTag ?? (featured.recommended ? t.app.recommended : undefined);

  return (
    <section className="hero-banner" style={{ ['--brand' as string]: featured.brandColor ?? '#3a4b5c' }}>
      <div className="hero-banner-art">
        <svg className="hero-waves" aria-hidden viewBox="0 0 900 240" preserveAspectRatio="none">
          <defs>
            <linearGradient id="wave" x1="0" x2="0.85" y1="0.25" y2="0.5">
              <stop stopColor="var(--brand)" stopOpacity="0" />
              <stop offset=".58" stopColor="var(--brand)" stopOpacity=".72" />
              <stop offset="1" stopColor="#8861fa" stopOpacity=".38" />
            </linearGradient>
            <linearGradient id="rim" x1="0" x2="1">
              <stop stopColor="#fff" stopOpacity="0" />
              <stop offset=".6" stopColor="#fff" stopOpacity=".47" />
              <stop offset="1" stopColor="#fff" stopOpacity=".05" />
            </linearGradient>
          </defs>
          <path fill="url(#wave)" stroke="url(#rim)" d="M225 245C520 220 475 -100 975 57V255Z" />
          <path fill="url(#wave)" stroke="url(#rim)" d="M160 246C450 285 600 -12 932 83V254Z" />
          <path fill="#121430" fillOpacity=".42" stroke="url(#rim)" d="M418 253C678 98 748 253 920 -15V254Z" />
          <path fill="url(#wave)" stroke="url(#rim)" d="M421 256C590 182 800 283 926 52V260Z" />
        </svg>
        <div className="hero-banner-logo" key={featured.id}>
          {featured.iconUrl ? (
            <img src={featured.iconUrl} alt="" aria-hidden />
          ) : (
            <AppCover name={featured.name} size="lg" />
          )}
        </div>
        <div className="hero-banner-info">
          {tag && <span className="hero-banner-tag"><NavIcon name="recommended" />{tag}</span>}
          <h2 className="hero-banner-title" aria-live="polite">{featured.name}</h2>
          <p className="hero-banner-desc">
            {desc.loading && <span className="desc-spinner" aria-hidden />}
            {desc.text}
          </p>
          <div className="hero-banner-actions">
            <InstallButton app={featured} job={job} onInstall={onInstall} onRetry={onRetry} onCancel={onCancel} />
            <button className="btn btn-accent" onClick={() => onOpen(featured)}>
              {t.app.details} <IconChevronRight size={15} />
            </button>
          </div>
        </div>
      </div>
      {related.length > 0 && (
        <div className="hero-banner-thumbs">
          {related.map((app) => (
            <button
              key={`${app.provider}:${app.id}`}
              type="button"
              className={`hero-thumb-item${app.id === featured.id ? ' active' : ''}`}
              onClick={() => onSelect(app)}
              aria-pressed={app.id === featured.id}
              aria-label={app.name}
              title={app.name}
            >
              {app.iconUrl ? <img src={app.iconUrl} alt="" aria-hidden /> : <AppCover name={app.name} size="sm" />}
              <span>{app.name}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
