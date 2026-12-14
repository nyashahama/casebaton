// Staff on shared or restricted workstations may have browser storage disabled.
// Keep the allowed keys limited to display preferences.
type PreferenceKey = 'casebaton.appearance' | 'casebaton.theme' | `casebaton.workspace.${string}`;

export function preference(key: PreferenceKey) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function remember(key: PreferenceKey, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The current view already has this choice in memory.
  }
}
