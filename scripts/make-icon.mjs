// Renders build/icon.svg to build/icon.png (1024×1024). electron-builder turns that PNG into
// the macOS .icns and Windows .ico. Needs Playwright with Chromium: run `npm run icon`.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const svg = readFileSync(fileURLToPath(new URL('../build/icon.svg', import.meta.url)), 'utf8')
const out = fileURLToPath(new URL('../build/icon.png', import.meta.url))

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1024, height: 1024 }, deviceScaleFactor: 1 })
await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`)
await page.locator('svg').screenshot({ path: out, omitBackground: true })
await browser.close()
console.log('wrote', out)

// DMG window background, at 1x and 2x for Retina screens.
{
  const bg = readFileSync(fileURLToPath(new URL('../build/dmg-background.svg', import.meta.url)), 'utf8')
  const b = await chromium.launch()
  for (const scale of [1, 2]) {
    const p = await b.newPage({ viewport: { width: 660, height: 420 }, deviceScaleFactor: scale })
    await p.setContent(`<html><body style="margin:0">${bg}</body></html>`)
    const file = fileURLToPath(new URL(`../build/dmg-background${scale === 2 ? '@2x' : ''}.png`, import.meta.url))
    await p.locator('svg').screenshot({ path: file })
    console.log('wrote', file)
  }
  await b.close()
}
