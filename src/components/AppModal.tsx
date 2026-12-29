import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import { appDescription } from '../i18n/helpers';
import type { MergedApp, QueueJob } from '../types';
import { AppCover } from './AppMonogram';
import { IconChevronLeft, IconClose, IconStar, IconStarFilled } from './Icons';
import { InstallButton } from './InstallButton';
import './dialogs.css';

interface AppModalProps {
  app: MergedApp;
  job?: QueueJob;
  onClose: () => void;
  onInstall: (app: MergedApp) => void;
  onRetry?: (app: MergedApp) => void;
  onCancel?: (jobId: string) => void;
  onToggleFavorite: (app: MergedApp) => void;
  /** Apps from the same stacks; shown as chips that open their own card. */
  pairs?: MergedApp[];
  alternatives?: MergedApp[];
  onOpen?: (app: MergedApp) => void;
}

function RelatedChips({ title, apps, onOpen }: { title: string; apps: MergedApp[]; onOpen?: (app: MergedApp) => void }) {
  const { t } = useI18n();
  if (!onOpen || apps.length === 0) return null;
  return (
    <section className="modal-related">
      <h3 className="modal-related-title">{title}</h3>
      <div className="modal-related-list">
        {apps.map((a) => (
          <button key={a.id} type="button" className="related-chip" onClick={() => onOpen(a)} title={a.name}>
            <span aria-hidden><AppCover name={a.name} iconUrl={a.iconUrl} size="xs" /></span>
            <span className="related-chip-name">{a.name}</span>
            {a.isInstalled && <span className="related-chip-badge">{t.app.installedBadge}</span>}
          </button>
        ))}
      </div>
    </section>
  );
}

export function AppModal({
  app,
  job,
  onClose,
  onInstall,
  onRetry,
  onCancel,
  onToggleFavorite,
  pairs = [],
  alternatives = [],
  onOpen,
}: AppModalProps) {
  const { t } = useI18n();
  const desc = appDescription(app, t);
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const [history, setHistory] = useState<MergedApp[]>([]);
  const previous = history.at(-1);

  // Keep the native focus trap and its return target across related apps.
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  useLayoutEffect(() => {
    dialog.current!.scrollTop = 0;
    title.current?.focus({ preventScroll: true });
  }, [app.provider, app.id]);

  const openRelated = onOpen && ((next: MergedApp) => {
    setHistory((items) => [...items, app]);
    onOpen(next);
  });

  return (
    <dialog
      ref={dialog}
      className="modal"
      style={{ ['--brand' as string]: app.brandColor ?? '#3a4b5c' }}
      aria-modal="true"
      aria-labelledby={titleId}
      closedby="any"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="modal-header">
        <div aria-hidden><AppCover name={app.name} iconUrl={app.iconUrl} size="lg" /></div>
        <div className="modal-heading">
          <h2 className="modal-title" id={titleId} ref={title} tabIndex={-1}>{app.name}</h2>
          <div className="modal-provider mono">{app.provider}:{app.id}{app.version && ` · ${app.version}`}</div>
          {app.pickWhy && <div className="modal-pick-why">{app.pickWhy}</div>}
        </div>
        <button type="button" className="btn btn-icon modal-close" aria-label={t.app.close} title={t.app.close} onClick={onClose}>
          <IconClose size={18} />
        </button>
      </div>
      <p className={`modal-description${desc.loading ? ' modal-description--loading' : ''}`}>
        {desc.loading && <span className="desc-spinner" aria-hidden />}
        {desc.text}
      </p>
      {app.features && app.features.length > 0 && (
        <div className="modal-features">
          {app.features.map((f) => (
            <span key={f} className="feature-tag mono">{f}</span>
          ))}
        </div>
      )}
      <RelatedChips title={t.recommend.pairsWith} apps={pairs} onOpen={openRelated} />
      <RelatedChips title={t.recommend.alternatives} apps={alternatives} onOpen={openRelated} />
      <div className="modal-actions">
        <InstallButton app={app} job={job} onInstall={onInstall} onRetry={onRetry} onCancel={onCancel} />
        <button type="button" className="btn btn-accent" aria-pressed={app.isFavorite} onClick={() => onToggleFavorite(app)}>
          {app.isFavorite ? (
            <><IconStarFilled size={14} /> {t.app.unfavorite}</>
          ) : (
            <><IconStar size={14} /> {t.app.favorite}</>
          )}
        </button>
        {previous && onOpen && (
          <button
            type="button"
            className="btn btn-ghost modal-back"
            title={previous.name}
            onClick={() => {
              setHistory((items) => items.slice(0, -1));
              onOpen(previous);
            }}
          >
            <IconChevronLeft size={14} /> {t.app.back}
          </button>
        )}
      </div>
    </dialog>
  );
}
