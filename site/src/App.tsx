import type { PageId } from './routes';
import Home from './pages/Home';
import Product from './pages/Product';
import Security from './pages/Security';
import Pilot from './pages/Pilot';
import { NoteIndex, NotePage } from './pages/Notes';
import Contact from './pages/Contact';
import { Privacy, Terms } from './pages/Legal';
import NotFound from './pages/NotFound';

export function App({ page, slug }: { page: PageId; slug?: string }) {
  switch (page) {
    case 'home': return <Home />;
    case 'product': return <Product />;
    case 'security': return <Security />;
    case 'pilot': return <Pilot />;
    case 'notes': return <NoteIndex />;
    case 'note': return <NotePage slug={slug ?? ''} />;
    case 'contact': return <Contact />;
    case 'privacy': return <Privacy />;
    case 'terms': return <Terms />;
    default: return <NotFound />;
  }
}
