// A small history router: the workspaces need paths, links and back/forward, nothing more.
//
// The router keeps two locations. The address is what the browser shows. The page is what
// the workspace renders. They are the same unless a store defers pages: the live workspace
// keeps the current page on screen while it loads the next address, then shows the new page
// and its records together (see useLiveStore in data/store.tsx).
import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react';

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
};

const address = () => location.pathname + location.search;
let page = address();
let deferred = false;

/** Show the page for the current address, scrolled to the top with focus on the content. */
export function showPage() {
  if (page === address()) return;
  page = address();
  notify();
  window.scrollTo(0, 0);
  document.querySelector<HTMLElement>('#main')?.focus({ preventScroll: true });
}

/** From now on a new address becomes the page only when the caller calls showPage. */
export function deferPages() {
  deferred = true;
}

const pagePath = () => page.split('?')[0];

// The store loads records by path, so a change to the query alone shows at once.
const follow = () => (deferred && location.pathname !== pagePath() ? notify() : showPage());
window.addEventListener('popstate', follow);

export function navigate(to: string) {
  if (to === address()) return;
  history.pushState(null, '', to);
  follow();
}

const pageSearch = () => (page.includes('?') ? page.slice(page.indexOf('?')) : '');

/** The path of the page on screen. */
export const usePath = () => useSyncExternalStore(subscribe, pagePath, () => '/');
/** The query string of the page on screen. */
export const useSearch = () => new URLSearchParams(useSyncExternalStore(subscribe, pageSearch, () => ''));
/** The path in the address bar. While the next page loads it is ahead of usePath. */
export const useAddress = () => useSyncExternalStore(subscribe, () => location.pathname, () => '/');

export function Link({ to, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) {
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    navigate(to);
  };
  return <a href={to} onClick={go} {...rest} />;
}
