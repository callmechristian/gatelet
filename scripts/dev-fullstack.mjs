import net from 'node:net'
import { spawn, spawnSync } from 'node:child_process'

const isWindows = process.platform === 'win32'
const host = '127.0.0.1'
const vitePort = 5173
const pagesPort = 8788
const startupTimeoutMs = 30000

const children = new Map()
let shuttingDown = false

function spawnScript(name, scriptName) {
  const child = spawn(
    isWindows ? 'cmd.exe' : 'npm',
    isWindows ? ['/d', '/s', '/c', `npm run ${scriptName}`] : ['run', scriptName],
    {
    stdio: 'inherit',
    env: process.env,
    },
  )

  children.set(name, child)

  child.on('exit', (code, signal) => {
    if (shuttingDown) {
      return
    }

    const exitCode = code ?? (signal ? 1 : 0)
    shutdown(exitCode)
  })

  child.on('error', () => {
    if (shuttingDown) {
      return
    }

    shutdown(1)
  })

  return child
}

function shutdown(exitCode) {
  if (shuttingDown) {
    return
  }

  shuttingDown = true

  for (const child of children.values()) {
    terminateChild(child)
  }

  setTimeout(() => {
    process.exit(exitCode)
  }, 50).unref()
}

function terminateChild(child) {
  if (!child.pid) {
    return
  }

  if (isWindows) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], {
      stdio: 'ignore',
    })
    return
  }

  if (!child.killed) {
    child.kill('SIGTERM')
  }
}

function waitForPort(port, timeoutMs) {
  const startedAt = Date.now()

  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = net.connect({ host, port })

      socket.once('connect', () => {
        socket.destroy()
        resolve()
      })

      socket.once('error', () => {
        socket.destroy()

        if (Date.now() - startedAt >= timeoutMs) {
          reject(new Error(`Timed out waiting for ${host}:${port}.`))
          return
        }

        setTimeout(attempt, 250)
      })
    }

    attempt()
  })
}

process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(0))

async function main() {
  spawnScript('vite', 'dev:client')
  await waitForPort(vitePort, startupTimeoutMs)
  spawnScript('pages', 'dev:pages')

  console.log(
    `Full stack ready on http://${host}:${vitePort} (API proxy -> http://${host}:${pagesPort})`,
  )
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Full-stack dev startup failed.')
  shutdown(1)
})