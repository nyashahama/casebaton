import { h } from 'preact';
import { Link } from './ui.jsx';

export function Missing() {
  return (
    <section class="wrap missing-page">
      <span class="kicker">404</span>
      <h1>That page has moved.</h1>
      <p>Try the theatre list or open the workspace.</p>
      <div class="cta-pair">
        <Link cls="go primary" href="/">
          Back to the list
        </Link>
        <Link href="/product/">See the workspace</Link>
      </div>
    </section>
  );
}
