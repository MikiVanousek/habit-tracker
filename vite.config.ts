import { defineConfig } from 'vite'
import preact from '@preact/preset-vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  // GitHub Pages serves the app from /<repo-name>/; the deploy workflow sets this.
  base: process.env.BASE_PATH ?? '/',
  define: {
    __BUILD__: JSON.stringify(process.env.BUILD_ID ?? 'dev'),
  },
  plugins: [
    preact(),
    VitePWA({
      registerType: 'prompt', // never reload under the user; show an "Update" button
      manifest: {
        name: 'Habit Tracker',
        short_name: 'Habits',
        display: 'standalone',
        background_color: '#f6f5f1',
        theme_color: '#f6f5f1',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      includeAssets: ['apple-touch-icon.png'],
    }),
  ],
})
