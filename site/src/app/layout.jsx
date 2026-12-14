// The frame around every page: skip link, header, the page itself, the
// closing invitation and the footer. The tour film loads only when a
// visitor asks for it.
import { h, Fragment } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { Header, Footer, Closing } from './shell.jsx';

// Pages that link to a part of themselves (/product/?view=register,
// /pilot/?view=time) open scrolled to it, with focus on its heading.
const targets = {
  product: { handoff: 'transfer-heading', hold: 'transfer-heading', register: 'register-heading' },
  pilot: { time: 'time' },
};

export function Layout({ page, closing = 'walkthrough', children }) {
  const [Watch, load] = useState(null);
  const watch = () => import('./movie.jsx').then((m) => load(() => m.Watch));
  useEffect(() => {
    const view = new URLSearchParams(location.search).get('view');
    const target = document.getElementById(targets[page]?.[view]);
    if (!target) return;
    requestAnimationFrame(() => {
      target.scrollIntoView({ block: 'start' });
      target.focus({ preventScroll: true });
    });
  }, []);
  return (
    <>
      <a
        href="#main"
        class="skip"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main').focus();
          window.scrollTo(0, 0);
        }}
      >
        Skip to content
      </a>
      <Header watch={watch} />
      <main id="main" tabIndex="-1">
        {typeof children === 'function' ? children(watch) : children}
        {closing && <Closing topic={closing} />}
      </main>
      <Footer />
      {Watch && <Watch close={() => load(null)} />}
    </>
  );
}
