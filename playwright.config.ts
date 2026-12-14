import {defineConfig,devices} from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  testMatch: '*.pw.ts',
  fullyParallel: true,
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173/intelligent-route-optimizer/',
    env: {VITE_TOMTOM_API_KEY:'',VITE_GOOGLE_MAPS_API_KEY:'',VITE_OPENWEATHER_API_KEY:''},
    reuseExistingServer: !process.env.CI
  },
  use: {baseURL: 'http://127.0.0.1:4173/intelligent-route-optimizer/'},
  projects: [
    {name:'mobile-chromium',use:{...devices['iPhone 13'],browserName:'chromium',launchOptions:{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}}},
    {name:'mobile-webkit',use:{...devices['iPhone 13'],browserName:'webkit'}}
  ]
})
