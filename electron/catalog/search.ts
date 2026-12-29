import type { CuratedEntry } from '../providers/types.js';

const CONNECTORS = new Set(['и', 'в', 'с', 'на', 'для', 'из', 'по', 'a', 'an', 'the', 'and', 'of', 'for', 'with', 'to', 'in']);

function words(value: string): string[] {
  // Keep the meaningful suffixes of C++, C# and Notepad++.
  const text = value.normalize('NFKC').toLowerCase().replace(/ё/g, 'е')
    .replace(/\b([23])д(?=$|[^\p{L}\p{N}])/gu, '$1d');
  return text.match(/[\p{L}\p{N}]+[+#]*/gu) ?? [];
}

function matchesName(word: string, term: string): boolean {
  // Short names like Go and AI should not match Google or Mail.
  if (term.length < 3) return word === term;
  return word.startsWith(term) || word.endsWith(term) || (term.length >= 4 && word.includes(term));
}

// Light inflection handling for «база данных» / «базы данных» and «запись» / «записи».
function stem(word: string): string {
  return /^[а-я]{3,}[аы]$|^[а-я]{4,}[ьи]$/.test(word) ? word.slice(0, -1) : word;
}

function matchesTerm(words: string[], term: string): boolean {
  // Do not infer e.g. OBS from "jobs", "obscure" or similar incidental fragments.
  return term.length <= 3 ? words.includes(term) : words.some((word) => word.includes(term));
}

interface SearchText {
  names: string[];
  sourceIds: string[];
  nameWords: string[];
  aliases: string[];
  terms: string[];
  description: string[];
}

/** Reuse normalized fields across queries while allowing old remote entries to be collected. */
export function createCatalogFilter(
  categories: Record<string, string>[],
  sourceIds: (id: string) => Array<string | undefined>,
) {
  const index = new WeakMap<CuratedEntry, SearchText>();
  const categoryLabels = new Map<string, string>();
  for (const labels of categories) {
    for (const [id, label] of Object.entries(labels)) {
      if (typeof label === 'string') categoryLabels.set(words(label).map(stem).join(' '), id);
    }
  }

  function textFor(item: CuratedEntry): SearchText {
    const saved = index.get(item);
    if (saved) return saved;
    const names = [item.name, item.id, item.packageId].map(words);
    const sources = sourceIds(item.id).filter((value): value is string => typeof value === 'string').map(words);
    const keywords = (item.keywords ?? []).map(words);
    const aliases = [
      item.category, ...categories.map((labels) => labels[item.category]),
      ...item.features, ...(item.featuresEn ?? []),
    ].filter((field): field is string => typeof field === 'string').map(words);
    const nameWords = names.flat();
    const text = {
      names: names.map((parts) => parts.join('')),
      sourceIds: sources.map((parts) => parts.join('')),
      nameWords,
      aliases: [...keywords, ...aliases].map((parts) => parts.join('')),
      terms: [...new Set([
        ...nameWords, ...keywords.flat(), ...sources.flat().filter((word) => word.length > 1),
        ...aliases.flat().filter((word) => word.length > 1),
      ].map(stem))],
      description: [...words(item.description), ...words(item.descriptionEn ?? '')].filter((word) => word.length > 1).map(stem),
    };
    index.set(item, text);
    return text;
  }

  return (items: CuratedEntry[], query: string): CuratedEntry[] => {
    if (!query.trim()) return items;
    const parts = words(query);
    if (!parts.length) return [];
    const compact = parts.join('');
    const terms = parts.filter((term) => !CONNECTORS.has(term)).map(stem);
    const category = categoryLabels.get(parts.map(stem).join(' '));
    // An ID like Git.Git should not match every single mention of Git.
    const repeated = parts.length > 1 && parts.every((word) => word === parts[0]);
    const exact: CuratedEntry[] = [];
    const direct: CuratedEntry[] = [];
    const tagged: CuratedEntry[] = [];
    const additional: CuratedEntry[] = [];
    for (const item of items) {
      const text = textFor(item);
      if (text.names.includes(compact) || text.sourceIds.includes(compact)) {
        exact.push(item);
      } else if ((category && item.category === category) || text.nameWords.includes(compact) ||
        text.names.some((name) => matchesName(name, compact))) {
        direct.push(item);
      } else if (text.aliases.includes(compact)) {
        tagged.push(item);
      } else if (terms.length && !repeated) {
        let usedDescription = false;
        const found = terms.every((term) => {
          if (matchesTerm(text.terms, term)) return true;
          usedDescription = true;
          return matchesTerm(text.description, term);
        });
        if (found) (usedDescription ? additional : tagged).push(item);
      }
    }
    // Keep catalog order inside each group. Features and tags precede incidental mentions in prose.
    return exact.concat(direct, tagged, additional);
  };
}
