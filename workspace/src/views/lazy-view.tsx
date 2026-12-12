import { lazy, type ComponentType } from 'react';
import { Btn, Notice } from '../ui/ui';

// Keep specialist screens out of the initial shift download. A failed chunk
// leaves the rest of the navigation usable, including sign-out.
export function lazyView<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  return lazy(async () => {
    try {
      return { default: await load() };
    } catch {
      return { default: Unavailable };
    }
  });
}

function Unavailable() {
  return <Notice tone="risk" action={<Btn onClick={() => location.reload()}>Reload page</Btn>}>
    This page could not load. Check your connection and reload the page.
  </Notice>;
}
