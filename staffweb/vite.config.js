import { defineConfig } from 'vite'

const target = process.env.CASEBATON_API_ORIGIN

export default defineConfig({
  server: target ? { proxy: { '/v1': { target } } } : {},
})
