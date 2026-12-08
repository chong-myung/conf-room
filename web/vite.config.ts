import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // /api 요청은 에이전트 서버(3001)로 넘긴다.
  server: { proxy: { '/api': 'http://localhost:3001' } },
})
