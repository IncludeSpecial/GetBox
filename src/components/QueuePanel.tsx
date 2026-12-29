import { useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import type { InstallErrorCode, InstallProgress, QueueJob } from '../types';
import { IconClose } from './Icons';
import './dialogs.css';

interface QueuePanelProps {
  open: boolean;
  jobs: QueueJob[];
  onClose: () => void;
  onClearDone: () => void;
  onClearAll: () => void;
  onRetryFailed: () => void;
  onCancel: (jobId: string) => void;
  onRetry: (jobId: string) => void;
  onDismiss: (jobId: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function JobProgress({ progress }: { progress?: InstallProgress }) {
  const { t } = useI18n();
  const percent = progress?.percent;
  const determinate = typeof percent === 'number';
  const phaseLabel = progress ? t.queue.phase[progress.phase] : t.queue.preparing;

  const size =
    progress?.bytesTotal && progress.bytesDone !== undefined
      ? `${formatBytes(progress.bytesDone)} / ${formatBytes(progress.bytesTotal)}`
      : undefined;
  const speed = progress?.bytesPerSecond
    ? `${(progress.bytesPerSecond / 1024 ** 2).toFixed(1)} ${t.queue.speed}`
    : undefined;

  return (
    <>
      <div
        className={`queue-progress${determinate ? '' : ' queue-progress--indeterminate'}`}
        role="progressbar"
        aria-label={phaseLabel}
        aria-valuenow={determinate ? Math.round(percent) : undefined}
      >
        <div
          className="queue-progress-fill"
          style={determinate ? { width: `${Math.round(percent)}%` } : undefined}
        />
      </div>
      <div className="queue-progress-meta">
        <span>{phaseLabel}</span>
        {size && <span className="mono">{size}</span>}
        <span className="queue-progress-spacer" />
        {speed && <span className="mono">{speed}</span>}
        {determinate && <span className="queue-progress-percent mono">{Math.round(percent)}%</span>}
      </div>
      {progress?.note && <div className="queue-item-note">{progress.note}</div>}
    </>
  );
}

function errorLabel(
  t: ReturnType<typeof useI18n>['t'],
  code?: InstallErrorCode,
  fallback?: string,
): string {
  if (code && t.queue.errors[code]) return t.queue.errors[code];
  return fallback || t.queue.errors.unknown;
}

function QueueJobRow({
  job,
  onCancel,
  onRetry,
  onDismiss,
}: {
  job: QueueJob;
  onCancel: (jobId: string) => void;
  onRetry: (jobId: string) => void;
  onDismiss: (jobId: string) => void;
}) {
  const { t } = useI18n();
  const [detailOpen, setDetailOpen] = useState(false);
  const canCancel = job.status === 'pending' || job.status === 'running';
  const canRetry = job.status === 'failed' || job.status === 'cancelled';
  const canDismiss = job.status === 'failed' || job.status === 'cancelled' || job.status === 'done';
  const friendly =
    job.status === 'failed' || job.status === 'cancelled'
      ? errorLabel(t, job.errorCode, job.message)
      : job.message;

  return (
    <div className={`queue-item ${job.status}`} role="group" aria-label={job.name}>
      <div className="queue-item-top">
        <div className="queue-item-name">
          {job.name}
          {(job.kind === 'upgrade' || job.kind === 'rollback') && (
            <span className="queue-item-kind mono">
              {job.kind === 'rollback' ? t.updates.queueRollback : t.updates.queueLabel}
              {job.fromVersion && job.toVersion ? ` ${job.fromVersion} → ${job.toVersion}` : ''}
            </span>
          )}
        </div>
        <div className="queue-item-status">
          {job.status === 'running' && job.kind === 'upgrade' ? t.updates.updating : t.queue.status[job.status]}
        </div>
      </div>
      {friendly && job.status !== 'pending' && job.status !== 'running' && (
        <div className="queue-item-detail">{friendly}</div>
      )}
      {job.detail && (job.status === 'failed' || job.status === 'cancelled') && (
        <button
          type="button"
          className="queue-detail-toggle"
          aria-expanded={detailOpen}
          onClick={() => setDetailOpen((v) => !v)}
        >
          {detailOpen ? t.queue.hideDetail : t.queue.showDetail}
        </button>
      )}
      {detailOpen && job.detail && (
        <div className="queue-item-detail mono queue-item-detail--full">{job.detail}</div>
      )}
      {job.status === 'running' && <JobProgress progress={job.progress} />}
      <div className="queue-item-actions">
        {canCancel && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onCancel(job.id)}>
            {t.queue.cancel}
          </button>
        )}
        {canRetry && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onRetry(job.id)}>
            {t.queue.retry}
          </button>
        )}
        {canDismiss && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onDismiss(job.id)}>
            {t.queue.dismiss}
          </button>
        )}
      </div>
    </div>
  );
}

export function QueuePanel({
  open,
  jobs,
  onClose,
  onClearDone,
  onClearAll,
  onRetryFailed,
  onCancel,
  onRetry,
  onDismiss,
}: QueuePanelProps) {
  const { t } = useI18n();
  const activeCount = jobs.filter((j) => j.status === 'pending' || j.status === 'running').length;
  const panel = useRef<HTMLDialogElement>(null);

  // Keep the same list (including scroll and expanded errors) when resizing.
  useLayoutEffect(() => {
    if (!open) return;
    const element = panel.current!;
    const compact = window.matchMedia('(width < 1160px)');
    const show = () => {
      if (element.open) element.close();
      element.setAttribute('aria-modal', String(compact.matches));
      element.setAttribute('closedby', compact.matches ? 'any' : 'closerequest');
      if (compact.matches) element.showModal();
      else element.show();
    };
    show();
    compact.addEventListener('change', show);
    return () => {
      compact.removeEventListener('change', show);
      element.close();
      element.removeAttribute('aria-modal');
    };
  }, [open]);

  return (
    <dialog
      id="queue-panel"
      ref={panel}
      className={`queue-panel${open ? ' open' : ''}`}
      aria-labelledby="queue-title"
      inert={!open}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="queue-header">
        <h3 id="queue-title">
          {t.queue.title} {activeCount > 0 && <span className="mono">({activeCount})</span>}
        </h3>
        <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={onClose} aria-label={t.app.close} title={t.app.close}>
          <IconClose size={16} />
        </button>
      </div>
      <div className="queue-list">
        {jobs.length === 0 ? (
          <div className="empty-state empty-state--compact">
            <p>{t.queue.empty}</p>
          </div>
        ) : (
          jobs.map((job) => (
            <QueueJobRow
              key={job.id}
              job={job}
              onCancel={onCancel}
              onRetry={onRetry}
              onDismiss={onDismiss}
            />
          ))
        )}
      </div>
      {jobs.length > 0 && (
        <div className="queue-actions">
          <button className="btn btn-ghost btn-sm" onClick={onClearDone}>
            {t.queue.clearDone}
          </button>
          <button className="btn btn-ghost btn-sm" onClick={onRetryFailed}>
            {t.queue.retryFailed}
          </button>
          <button className="btn btn-ghost btn-sm" onClick={onClearAll}>
            {t.queue.clearAll}
          </button>
        </div>
      )}
    </dialog>
  );
}
