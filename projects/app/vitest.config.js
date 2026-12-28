import vue from '@vitejs/plugin-vue'
import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [vue()],
  test: {
    globals: true,
    environment: 'jsdom',
    // Vitest 4 no longer leaves these out by default
    exclude: [...configDefaults.exclude, '**/cypress/**', '**/.{nuxt,output}/**'],
  },
})
