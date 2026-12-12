import { replaceSearch, useSearch } from '../router';

/** Only the selected category follows a reload. Free text stays in the current form. */
export function useStatusFilter<const T extends string>(allowed: readonly T[], fallback: T) {
  const search = useSearch();
  const value = allowed.find(key => key === search.get('status')) ?? fallback;
  function select(next: T) {
    if (next === fallback) search.delete('status');
    else search.set('status', next);
    replaceSearch(search);
  }
  function toggle(key: T) {
    return { active: value === key, onSelect: () => select(value === key ? fallback : key) };
  }
  return { value, select, toggle };
}
