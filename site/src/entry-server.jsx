// Prerender entry, used by scripts/prerender.ts after the client build.
import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { Layout } from './app/layout.jsx';
import { pages, closing } from './pages.jsx';

export async function render(page, slug) {
  const body = await pages[page]();
  return renderToString(
    <Layout page={page} closing={closing(page)}>
      {(watch) => body(watch, slug)}
    </Layout>,
  );
}
