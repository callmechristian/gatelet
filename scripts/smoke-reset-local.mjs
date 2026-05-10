import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'

const cleanupSql = [
  "DELETE FROM access_events WHERE user_agent LIKE 'gatelet-smoke-runner/%';",
  "DELETE FROM gate_links WHERE gate_id IN (SELECT id FROM gates WHERE slug LIKE 'smoke-%');",
  "DELETE FROM access_events WHERE gate_id IN (SELECT id FROM gates WHERE slug LIKE 'smoke-%');",
  "DELETE FROM gates WHERE slug LIKE 'smoke-%';",
].join(' ')

function runCleanup() {
  return new Promise(async (resolve, reject) => {
    let tempDir

    try {
      tempDir = await mkdtemp(join(tmpdir(), 'gatelet-smoke-'))
      const sqlFilePath = join(tempDir, 'cleanup.sql')
      await writeFile(sqlFilePath, `${cleanupSql}\n`, 'utf8')
      const command = `npx wrangler d1 execute gatelet --local -c wrangler.jsonc --file "${sqlFilePath}"`

      const child = spawn(
        command,
        [],
        {
          shell: true,
          stdio: 'inherit',
          env: process.env,
        },
      )

      child.on('exit', async (code) => {
        await rm(tempDir, { recursive: true, force: true })

        if (code === 0) {
          resolve()
          return
        }

        reject(new Error(`Local smoke cleanup failed with exit code ${String(code ?? 1)}.`))
      })

      child.on('error', async (error) => {
        await rm(tempDir, { recursive: true, force: true })
        reject(error)
      })
    } catch (error) {
      if (tempDir) {
        await rm(tempDir, { recursive: true, force: true })
      }

      reject(error)
    }
  })
}

runCleanup().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Local smoke cleanup failed.')
  process.exit(1)
})