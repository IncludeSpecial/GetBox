import { useI18n } from '../i18n/I18nContext';
import { IconSearch } from './Icons';

interface SearchFeedbackProps {
  pending: boolean;
  failed: boolean;
  onRetry: () => void;
  onClear: () => void;
}

export function SearchFeedback({ pending, failed, onRetry, onClear }: SearchFeedbackProps) {
  const { t } = useI18n();
  return (
    <div className="empty-state" role="status">
      {pending ? (
        <h3><span className="desc-spinner" aria-hidden />{t.search.pending}</h3>
      ) : (
        <>
          <div className="empty-state-icon"><IconSearch size={32} /></div>
          <h3>{failed ? t.toast.searchError : t.empty.search.title}</h3>
          {!failed && <p>{t.empty.search.text}</p>}
          <button type="button" className="btn btn-secondary" onClick={failed ? onRetry : onClear}>
            {failed ? t.queue.retry : t.search.clear}
          </button>
        </>
      )}
    </div>
  );
}
