import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({ plugins: [react()], server: { proxy: { '/api': 'http://localhost:4600', '/media': 'http://localhost:4600', '/oauth': 'http://localhost:4600' } } });
