import { useSyncExternalStore } from 'react';

/** The person's choice of light or dark. "system" follows the device. Kept on this device. */
export type Theme = 'system' | 'light' | 'dark';
const KEY = 'vos.theme';
const listeners = new Set<() => void>();

const read = (): Theme => {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
};

export function applyTheme(theme: Theme = read()) {
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

export function setTheme(theme: Theme) {
  try { localStorage.setItem(KEY, theme); } catch { /* private window: still applied for this visit */ }
  applyTheme(theme);
  listeners.forEach((fn) => fn());
}

export function useTheme() {
  const theme = useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, read);
  const next: Theme = theme === 'system' ? 'light' : theme === 'light' ? 'dark' : 'system';
  const label = { system: 'Device theme', light: 'Light theme', dark: 'Dark theme' }[theme];
  return { theme, label, cycle: () => setTheme(next) };
}
