import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { restoreTheme, themeSettings } from './src/themePreferences.js';

export default defineConfig(({ mode }) => ({
  base: '/',
  plugins: [{
    name: 'calculator-theme',
    transformIndexHtml(html) {
      const script = `<script>(${restoreTheme})(${JSON.stringify(themeSettings)})</script>`;
      return html.replace('<!-- theme-before-paint -->', script);
    },
  }, {
    name: 'calculator-social-image',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const favicon = html.match(/<link rel="icon"[^>]* href="([^"]+)"/)?.[1];
        return favicon ? html.replaceAll('/images/favicon_v1.png', favicon) : html;
      },
    },
  }],
  build: {
    assetsDir: mode === 'cloudflare' ? 'assets/sxstx' : 'assets',
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        submitTargetTime: resolve(__dirname, 'submit-target-time.html'),
      },
    },
  },
}));
