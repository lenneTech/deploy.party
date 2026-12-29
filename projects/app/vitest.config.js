import vue from '@vitejs/plugin-vue'
import { fileURLToPath } from 'node:url'
import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [vue()],
  resolve: { alias: { '~': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    globals: true,
    environment: 'jsdom',
    // Vitest 4 no longer leaves these out by default
    exclude: [...configDefaults.exclude, '**/cypress/**', '**/.{nuxt,output}/**'],
  },
})
