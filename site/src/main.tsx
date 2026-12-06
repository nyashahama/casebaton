import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { App } from './App';
import type { PageId } from './routes';
import './styles/index.css';

declare global { interface Window { __casebaton?: boolean } }

const root = document.getElementById('root')!;
const page = (document.body.dataset.page ?? 'not-found') as PageId;
const app = <StrictMode><App page={page} slug={document.body.dataset.slug} /></StrictMode>;

window.__casebaton = true;
if (root.firstElementChild) hydrateRoot(root, app);
else createRoot(root).render(app);
