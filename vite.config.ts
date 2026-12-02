import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom'],
          capacitor: [
            '@capacitor/core',
            '@capacitor/local-notifications',
            '@capacitor-community/bluetooth-le',
            '@capacitor/haptics',
          ],
        },
      },
    },
  },
})
