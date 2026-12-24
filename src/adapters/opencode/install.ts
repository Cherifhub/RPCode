import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { InstallContext, InstallResult } from '../types.js'

const PLUGIN_FILES = ['index.ts', 'socket-client.mjs'] as const

function pluginSourceDir(): string {
  const packaged = fileURLToPath(new URL('./plugin/', import.meta.url))
  if (existsSync(join(packaged, 'index.ts'))) return packaged
  return fileURLToPath(new URL('../../../src/adapters/opencode/plugin/', import.meta.url))
}

export function pluginTargetDir(ctx: InstallContext): string {
  return join(ctx.configDir, 'opencode', 'plugins', 'agent-presence')
}

async function writeIfChanged(path: string, bytes: Buffer): Promise<void> {
  try {
    const existing = await readFile(path)
    if (existing.equals(bytes)) return
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }

  const tmp = `${path}.agent-presence-tmp-${process.pid}-${Date.now()}`
  try {
    await writeFile(tmp, bytes)
    await rename(tmp, path)
  } catch (error) {
    try {
      await unlink(tmp)
    } catch {}
    throw error
  }
}

export async function installOpencode(ctx: InstallContext): Promise<InstallResult> {
  const configPath = pluginTargetDir(ctx)
  if (ctx.dryRun) {
    return { configPath, backupPath: null, notes: [] }
  }

  const source = pluginSourceDir()
  const contents: Array<{ file: string; bytes: Buffer }> = []
  for (const file of PLUGIN_FILES) {
    contents.push({ file, bytes: await readFile(join(source, file)) })
  }

  await mkdir(configPath, { recursive: true })
  for (const { file, bytes } of contents) {
    await writeIfChanged(join(configPath, file), bytes)
  }

  return { configPath, backupPath: null, notes: [] }
}

export async function uninstallOpencode(ctx: InstallContext): Promise<void> {
  if (ctx.dryRun) return
  await rm(pluginTargetDir(ctx), { recursive: true, force: true })
}
