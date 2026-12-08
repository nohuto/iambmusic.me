import { rename, rmdir } from 'node:fs/promises';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://iambmusic.me',
  integrations: [
    sitemap({ filter: (page) => !page.endsWith('/404/') }),
    {
      name: 'nested-404',
      hooks: {
        'astro:build:done': async ({ dir }) => {
          await rename(
            new URL('en/404/index.html', dir),
            new URL('en/404.html', dir),
          );
          await rmdir(new URL('en/404/', dir));
        },
      },
    },
  ],
  trailingSlash: 'always',
  compressHTML: true,
  build: { inlineStylesheets: 'never' },
});
