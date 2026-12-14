// Fills each built HTML shell with its server-rendered page, so every
// route ships complete markup and the client only hydrates it.
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { routes } from '../src/routes.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const server = join(root, 'dist-ssr', 'entry-server.js');
const { render } = await import(pathToFileURL(server).href) as { render: (page: string, slug?: string) => Promise<string> };

for (const route of routes) {
  const file = join(root, 'dist', route.file);
  const shell = readFileSync(file, 'utf8');
  if (!shell.includes('<!--app-->')) throw new Error(`${route.file} has no <!--app--> marker`);
  const html = await render(route.page, route.slug);
  writeFileSync(file, shell.replace('<!--app-->', () => html));
}
rmSync(join(root, 'dist-ssr'), { recursive: true, force: true });
console.log(`prerendered ${routes.length} pages`);
