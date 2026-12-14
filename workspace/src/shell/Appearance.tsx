import { useLayoutEffect, useState } from 'react';
import { preference, remember } from '../data/preferences';
import { Icon } from '../ui/Icon';

// One owner per screen. A workstation that blocks storage still gets the
// selected palette for this screen, and drops it when the session ends.
export function useAppearance() {
  const [light, setLight] = useState(() => preference('casebaton.appearance') !== 'dark');
  useLayoutEffect(() => {
    const { dataset } = document.documentElement;
    dataset.theme = light ? 'day' : 'dark';
    if (light) dataset.appearance = 'light';
    return () => {
      delete dataset.appearance;
      delete dataset.theme;
    };
  }, [light]);
  return {
    light,
    label: light ? 'Use dark appearance' : 'Use light appearance',
    toggle() {
      remember('casebaton.appearance', light ? 'dark' : 'light');
      setLight(!light);
    },
  };
}

export type Appearance = ReturnType<typeof useAppearance>;

export function AppearanceButton({ appearance }: { appearance: Appearance }) {
  return <button type="button" className="appearance" title={appearance.label} aria-label={appearance.label}
    onClick={appearance.toggle}><Icon name={appearance.light ? 'moon' : 'sun'} size={18} /></button>;
}
