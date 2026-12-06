import { Page } from '../components/Layout';
import { TheatreLight } from '../components/Light';
import { Button } from '../components/ui';

export default function NotFound() {
  return (
    <Page final={false}>
      <section className="lost">
        <TheatreLight variant="off" />
        <div className="wrap lost-inner">
          <p className="num lost-code">404</p>
          <h1 className="h1">This slot is empty.</h1>
          <p className="lead">The page you were looking for has moved or never existed. Nobody needs to call anyone about it.</p>
          <div className="lost-actions">
            <Button href="/" variant="light" arrow>Back to home</Button>
            <Button href="/contact/" variant="glass">Contact us</Button>
          </div>
        </div>
      </section>
    </Page>
  );
}
