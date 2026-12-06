#!/usr/bin/env node
/**
 * Lists the open-source code that ships inside EnerSync, checks that every one of its licenses
 * allows a closed-source, paid app, and writes THIRD_PARTY_NOTICES.txt.
 *
 *   npm run licenses              write THIRD_PARTY_NOTICES.txt
 *   npm run licenses -- --check   fail if it is out of date, or a shipped license isn't allowed
 *
 * "Ships" means: Electron, every package the app's source imports (they are bundled into the
 * app), and those packages' own dependencies. Build tools never reach users, so they don't
 * count; the check still fails if a copyleft license shows up among runtime dependencies.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(root, 'THIRD_PARTY_NOTICES.txt')

/** Licenses that allow shipping in a paid, closed-source app with attribution. */
const ALLOWED = new Set(['MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', '0BSD', 'OFL-1.1', 'Zlib', 'CC0-1.0', 'Unlicense', 'BlueOak-1.0.0'])
const COPYLEFT = /\b(A?GPL|LGPL|MPL|EPL|CDDL|SSPL|EUPL|CC-BY-SA|OSL)\b/i

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))

function sourceFiles(dir) {
  const out = []
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) out.push(...sourceFiles(full))
    else if (/\.(tsx?|css)$/.test(e.name)) out.push(full)
  }
  return out
}

/** Package names imported by the app's source. */
function importedPackages() {
  const names = new Set()
  const re = /(?:from\s*|import\s*\(?\s*|@import\s+(?:url\()?)['"]([^'"]+)['"]/g
  for (const file of sourceFiles(path.join(root, 'src'))) {
    for (const m of fs.readFileSync(file, 'utf8').matchAll(re)) {
      const spec = m[1].split('?')[0]
      if (/^(\.|\/|node:)/.test(spec) || spec === 'electron') continue
      const parts = spec.split('/')
      names.add(spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0])
    }
  }
  return names
}

function packageDir(name, from = root) {
  for (let dir = from; ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules', name)
    if (fs.existsSync(path.join(candidate, 'package.json'))) return candidate
    if (dir === path.dirname(dir)) throw new Error(`Package ${name} is not installed. Run npm ci first.`)
  }
}

function licenseOf(pkg) {
  const l = pkg.license ?? pkg.licenses
  if (typeof l === 'string') return l
  if (Array.isArray(l)) return l.map((x) => x.type ?? x).join(' OR ')
  return l?.type ?? 'UNKNOWN'
}

function licenseText(dir) {
  const file = fs.readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(f))
  return file ? fs.readFileSync(path.join(dir, file), 'utf8').trim() : null
}

function urlOf(pkg) {
  const repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url
  const url = pkg.homepage || repo || `https://www.npmjs.com/package/${pkg.name}`
  return url.replace(/^git\+/, '').replace(/\.git$/, '').replace(/^git:\/\//, 'https://')
}

/** A license expression is allowed if every option in it, or one side of each OR, is. */
function allowed(expr) {
  return expr
    .replace(/[()]/g, '')
    .split(/\s+AND\s+/)
    .every((part) => part.split(/\s+OR\s+/).some((l) => ALLOWED.has(l.trim())))
}

function collect() {
  const found = new Map()
  const visit = (name, from, withDependencies = true) => {
    const dir = packageDir(name, from)
    const pkg = readJson(path.join(dir, 'package.json'))
    const key = `${pkg.name}@${pkg.version}`
    if (found.has(key)) return
    found.set(key, { name: pkg.name, version: pkg.version, license: licenseOf(pkg), url: urlOf(pkg), text: licenseText(dir) })
    if (withDependencies) for (const dep of Object.keys(pkg.dependencies ?? {})) visit(dep, dir)
  }
  // The Electron runtime ships; the npm package's dependencies only download it at install time.
  visit('electron', root, false)
  for (const name of importedPackages()) visit(name, root)
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name))
}

function render(list) {
  const lines = [
    'EnerSync third-party notices',
    '',
    'EnerSync includes the open-source software listed below. Each is used under its own license,',
    'reproduced in full after the list. EnerSync itself is not open source: see LICENSE.txt.',
    '',
    'Electron also contains Chromium, Node.js and the libraries they use. Their notices are in',
    'LICENSES.chromium.html, which is installed with EnerSync.',
    '',
    '',
    ...list.map((p) => `${`${p.name} ${p.version}`.padEnd(44)} ${p.license.padEnd(14)} ${p.url}`)
  ]
  for (const p of list) {
    lines.push('', '', '='.repeat(96), `${p.name} ${p.version} (${p.license})`, p.url, '='.repeat(96), '', p.text)
  }
  return lines.join('\n') + '\n'
}

const check = process.argv.includes('--check')
const list = collect()
const problems = []
for (const p of list) {
  if (!allowed(p.license)) problems.push(`${p.name}@${p.version} ships with the app but is licensed ${p.license}`)
  if (!p.text) problems.push(`${p.name}@${p.version} has no license file to reproduce`)
}
// Runtime dependencies (package.json "dependencies") must never be copyleft either.
const lock = readJson(path.join(root, 'package-lock.json'))
for (const [where, info] of Object.entries(lock.packages ?? {})) {
  if (!where || info.dev || info.devOptional) continue
  if (COPYLEFT.test(info.license ?? '')) problems.push(`${where.replace(/^node_modules\//, '')} is a runtime dependency licensed ${info.license}`)
}

const text = render(list)
if (check) {
  const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n') : ''
  if (current !== text) problems.push('THIRD_PARTY_NOTICES.txt is out of date: run `npm run licenses` and commit it')
} else {
  fs.writeFileSync(OUT, text)
}

for (const p of list) console.log(`${p.license.padEnd(10)} ${p.name}@${p.version}`)
if (problems.length) {
  console.error('\n' + problems.map((p) => `✗ ${p}`).join('\n'))
  process.exit(1)
}
console.log(`\n✓ ${list.length} shipped packages, all with licenses that allow selling EnerSync${check ? '' : `. Wrote ${path.relative(root, OUT)}`}`)
