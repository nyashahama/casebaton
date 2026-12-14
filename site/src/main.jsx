// Browser entry. Each HTML file names its page in <body data-page>; this
// loads that page's code and hydrates the prerendered markup.
import { h, hydrate, render } from 'preact';
import { Layout } from './app/layout.jsx';
import { pages, closing } from './pages.jsx';
import './styles/index.css';

const root = document.getElementById('root');
const { page = 'not-found', slug } = document.body.dataset;

pages[page]().then((body) => {
  const app = (
    <Layout page={page} closing={closing(page)}>
      {(watch) => body(watch, slug)}
    </Layout>
  );
  window.__casebaton = true;
  if (root.firstElementChild) hydrate(app, root);
  else render(app, root);
});
