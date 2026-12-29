import { useEffect, useRef } from 'react';
import { useI18n } from '../i18n/I18nContext';
import { localeLabel } from '../i18n/helpers';
import type { Locale } from '../i18n/translations';
import { IconClose, IconSearch, IconQueue } from './Icons';
import './search.css';

interface TopBarProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSearchSubmit: () => void;
  searchBadge?: string;
  queueCount: number;
  queueOpen: boolean;
  /** 0–100 for the job currently running, when it reports measurable progress. */
  queuePercent?: number;
  onToggleQueue: () => void;
  language: Locale;
  onLanguageChange: (lang: Locale) => void;
}

export function TopBar({
  searchQuery,
  onSearchChange,
  onSearchSubmit,
  searchBadge,
  queueCount,
  queueOpen,
  queuePercent,
  onToggleQueue,
  language,
  onLanguageChange,
}: TopBarProps) {
  const { t } = useI18n();
  const searchInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.shiftKey || event.altKey || !event.ctrlKey) return;
      // Physical keys work with both Russian and English keyboard layouts.
      if (event.code !== 'KeyK' && event.code !== 'KeyF') return;
      if (document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      searchInput.current?.focus();
      searchInput.current?.select();
    }
    window.addEventListener('keydown', focusSearch);
    return () => window.removeEventListener('keydown', focusSearch);
  }, []);

  function clearSearch() {
    onSearchChange('');
    searchInput.current?.focus();
  }

  return (
    <header className="topbar">
      <div className="search-box" role="search">
        <IconSearch size={16} className="search-icon" />
        <input
          ref={searchInput}
          type="search"
          aria-label={t.search.placeholder}
          aria-keyshortcuts="Control+K Control+F"
          autoComplete="off"
          spellCheck={false}
          placeholder={t.search.placeholder}
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter' && !e.repeat) onSearchSubmit();
            if (e.key === 'Escape' && searchQuery) {
              e.preventDefault();
              e.stopPropagation();
              clearSearch();
            }
          }}
        />
        {searchQuery ? (
          <button
            type="button"
            className="search-clear"
            onClick={clearSearch}
            aria-label={t.search.clear}
            title={`${t.search.clear} (Esc)`}
          >
            <IconClose size={14} />
          </button>
        ) : (
          <kbd className="search-shortcut" aria-hidden>Ctrl K</kbd>
        )}
      </div>
      {searchBadge && <span className="search-badge mono" role="status">{searchBadge}</span>}
      <div className="topbar-actions">
        <div className="lang-switch" role="group" aria-label={t.settings.language}>
          {(['ru', 'en'] as const).map((lang) => (
            <button
              key={lang}
              type="button"
              className={`lang-btn${language === lang ? ' active' : ''}`}
              aria-pressed={language === lang}
              onClick={() => onLanguageChange(lang)}
              title={localeLabel(t, lang)}
            >
              {lang.toUpperCase()}
            </button>
          ))}
        </div>
        <button
          className={`btn btn-secondary btn-queue${queueOpen ? ' active' : ''}`}
          aria-expanded={queueOpen}
          aria-controls="queue-panel"
          onClick={onToggleQueue}
        >
          {typeof queuePercent === 'number' && (
            <span className="btn-queue-fill" style={{ width: `${Math.round(queuePercent)}%` }} aria-hidden />
          )}
          <IconQueue size={16} />
          {t.queue.title}
          {queueCount > 0 && (
            <span className="queue-badge mono">
              {typeof queuePercent === 'number' ? `${Math.round(queuePercent)}%` : queueCount}
            </span>
          )}
        </button>
      </div>
    </header>
  );
}
