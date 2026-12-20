import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://nekonail.vn',
  output: 'static',
  trailingSlash: 'always',
  build: { format: 'directory' },
});
