// Used only by the local design viewer. Share one named example, never form data or arbitrary URLs.
import pages from './pages.json';

export function announceView() {
  if (window.parent === window || window.name !== 'CaseBatonReview') return;
  const path = location.hash.slice(1) || '/';
  const canonical =
    path === '/product/?view=today'
      ? '/product/'
      : path === '/contact/?topic=walkthrough'
        ? '/contact/'
        : path;
  const key = Object.keys(pages).find((k) => pages[k][1] === canonical);
  if (key) window.parent.postMessage({ example: key }, location.protocol === 'file:' ? '*' : location.origin);
}

export function setView(hash) {
  history.replaceState(null, '', hash);
  announceView();
}
