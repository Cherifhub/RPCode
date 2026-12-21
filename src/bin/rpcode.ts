#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

function version(): string {
  const here = dirname(fileURLToPath(import.meta.url))
  const pkg = JSON.parse(readFileSync(resolve(here, '../../package.json'), 'utf8')) as { version: string }
  return pkg.version
}

if (process.argv.includes('--version')) {
  console.log(version())
} else {
  console.log('rpcode — Discord Rich Presence for coding agents')
}
