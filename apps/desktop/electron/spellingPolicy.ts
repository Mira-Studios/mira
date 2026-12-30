export interface SpellingFix {
  word: string;
  suggestions: string[];
}

/** What a right-clicked page says about the misspelled word under the pointer. */
export function spellingFix(params: { isEditable?: unknown; misspelledWord?: unknown; dictionarySuggestions?: unknown } | undefined): SpellingFix | null {
  const word = params?.isEditable === true && typeof params.misspelledWord === 'string' ? params.misspelledWord.trim() : '';
  if (!word || word.length > 200) return null;
  const suggestions = Array.isArray(params?.dictionarySuggestions) ? params.dictionarySuggestions : [];
  return { word, suggestions: [...new Set(suggestions.filter((item): item is string => typeof item === 'string' && !!item.trim()))].slice(0, 5) };
}

/** Keeps the languages the spell checker knows. */
export function chooseSpellingLanguages(value: unknown, available: readonly string[]): string[] {
  return Array.isArray(value) ? available.filter((language) => value.includes(language)) : [];
}
