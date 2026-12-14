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
let from: unknown = history.state?.from;
let deferred = false;

/** Show the page for the current address, scrolled to the top with focus on the content. */
export function showPage() {
  if (page === address()) return;
  page = address();
  from = history.state?.from;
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

// The active editor can defer a requested link or filter change until the user
// chooses to continue. Browser history and server-led page changes remain authoritative.
type NavigationGuard = (to: string, proceed: () => void) => void;
let guard: NavigationGuard | undefined;
export function guardNavigation(check: NavigationGuard) {
  guard = check;
  return () => { if (guard === check) guard = undefined; };
}

export function navigate(to: string, rememberOrigin = false) {
  if (to === address()) return;
  const proceed = () => {
    history.pushState(rememberOrigin ? { from: page } : null, '', to);
    follow();
  };
  if (guard) guard(to, proceed);
  else proceed();
}

/** Show another address in place of this one, without a history entry. */
export function replaceAddress(to: string) {
  if (to === address()) return;
  history.replaceState(null, '', to);
  follow();
}

function origin() {
  if (typeof from !== 'string') return;
  return { to: from, path: from.split('?')[0] };
}

/** Used only to mark a workspace section as active. */
export function originPath() {
  return origin()?.path;
}

/** Only restore a same-workspace destination explicitly allowed by the detail view. */
export function returnLink(allowed: Record<string, string>) {
  const previous = origin();
  if (previous && Object.hasOwn(allowed, previous.path)) return { to: previous.to, label: allowed[previous.path] };
}

/** Update an in-page selection without moving focus, scrolling or adding a history entry. */
export function replaceSearch(search: URLSearchParams) {
  if (page !== address()) return;
  const query = search.toString();
  const next = location.pathname + (query ? '?' + query : '');
  if (next === page) return;
  history.replaceState(history.state, '', next);
  page = next;
  notify();
}

const pageSearch = () => (page.includes('?') ? page.slice(page.indexOf('?')) : '');

/** The path of the page on screen. */
export const usePath = () => useSyncExternalStore(subscribe, pagePath, () => '/');
/** The query string of the page on screen. */
export const useSearch = () => new URLSearchParams(useSyncExternalStore(subscribe, pageSearch, () => ''));
/** The path in the address bar. While the next page loads it is ahead of usePath. */
export const useAddress = () => useSyncExternalStore(subscribe, () => location.pathname, () => '/');

export function Link({ to, onClick, rememberOrigin, back, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & {
  to: string; rememberOrigin?: boolean; back?: boolean;
}) {
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    if (back && history.state?.from === to && history.length > 1) history.back();
    else navigate(to, rememberOrigin);
  };
  return <a href={to} onClick={go} {...rest} />;
}
