import { createRoot } from 'react-dom/client';
import { StoreProvider } from './data/store';

// The demo is the desk on the fictional shift (desk/root.js). The live workspace keeps its
// signed-in pages, styled in the same identity (live-root.ts). Each build loads only its own
// screens and styles.
const { Root } = __LIVE_WORKSPACE__ ? await import('./live-root') : await import('./desk/root.js');

createRoot(document.getElementById('root')!).render(
  <StoreProvider><Root /></StoreProvider>,
);
