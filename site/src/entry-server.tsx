import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { App } from './App';
import type { PageId } from './routes';

export function render(page: string, slug?: string) {
  return renderToString(<StrictMode><App page={page as PageId} slug={slug} /></StrictMode>);
}
