import { useCallback, useEffect, useRef, useState } from 'react';
import type { TranslationKey } from './i18n/translations';
import type { SearchResult, ViewMode } from './types';

const SEARCH_DELAY_MS = 350;

export function useCatalogSearch(view: ViewMode, setView: (view: ViewMode) => void, t: TranslationKey) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResult | null>(null);
  const [localMatches, setLocalMatches] = useState<string[] | null>(null);
  const [searchFailed, setSearchFailed] = useState(false);
  const previousView = useRef<ViewMode>('home');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const requestId = useRef(0);
  const searchPending = !!searchQuery.trim() && !searchResults && !searchFailed;

  // IPC calls cannot be cancelled. Invalidate their replies immediately on
  // input, including the debounce interval before the next request starts.
  const invalidate = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    requestId.current++;
  }, []);
  useEffect(() => invalidate, [invalidate]);

  const resetSearch = useCallback(() => {
    invalidate();
    setSearchQuery('');
    setSearchResults(null);
    setLocalMatches(null);
    setSearchFailed(false);
  }, [invalidate]);

  async function runSearch(query: string) {
    invalidate();
    const id = requestId.current;
    if (view !== 'search') previousView.current = view;
    setView('search');
    setSearchResults(null);
    setLocalMatches(null);
    setSearchFailed(false);
    // Do not wait for command-line managers to show the installed index.
    window.getbox.searchLocal(query).then(
      (ids) => { if (requestId.current === id) setLocalMatches(ids ?? []); },
      () => { if (requestId.current === id) setLocalMatches([]); },
    );
    try {
      const result = await window.getbox.search(query);
      if (requestId.current !== id) return;
      if (result.stale && !result.fromCache && !result.results.length) setSearchFailed(true);
      else setSearchResults(result);
    } catch {
      if (requestId.current === id) setSearchFailed(true);
    }
  }

  function handleSearchChange(value: string) {
    setSearchQuery(value);
    const query = value.trim();
    if (query === searchQuery.trim()) return;
    invalidate();
    setSearchResults(null);
    setLocalMatches(null);
    setSearchFailed(false);
    if (!query) {
      if (view === 'search') setView(previousView.current);
      return;
    }
    timer.current = setTimeout(() => void runSearch(query), SEARCH_DELAY_MS);
  }

  function handleSearchSubmit() {
    const query = searchQuery.trim();
    if (!query || (searchPending && timer.current === undefined)) return;
    void runSearch(query);
  }

  const searchBadge = searchResults?.fromCache
    ? searchResults.stale ? t.search.stale : t.search.fromCache
    : undefined;

  return {
    searchQuery, searchResults, localMatches, searchBadge, searchPending, searchFailed,
    handleSearchChange, handleSearchSubmit, resetSearch,
  };
}
