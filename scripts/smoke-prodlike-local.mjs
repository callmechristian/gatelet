import net from 'node:net'
import { spawn, spawnSync } from 'node:child_process'

const isWindows = process.platform === 'win32'
const host = '127.0.0.1'
const pagesPort = 8788
const startupTimeoutMs = 30000

const children = new Map()
let shuttingDown = false

function createRunCommand(scriptName) {
  return isWindows
    ? {
        command: 'cmd.exe',
        args: ['/d', '/s', '/c', `npm run ${scriptName}`],
      }
    : {
        command: 'npm',
        args: ['run', scriptName],
      }
}

function runScript(scriptName, env = process.env) {
  const { command, args } = createRunCommand(scriptName)

  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: 'inherit',
      env,
    })

    child.on('exit', (code, signal) => {
      if (code === 0) {
        resolve()
        return
      }

      reject(new Error(`${scriptName} exited with code ${String(code ?? (signal ? 1 : 0))}.`))
    })

    child.on('error', (error) => reject(error))
  })
}

function spawnPersistentScript(name, scriptName, env = process.env) {
  const { command, args } = createRunCommand(scriptName)
  const child = spawn(command, args, {
    stdio: 'inherit',
    env,
  })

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
  const smokeEnv = {
    ...process.env,
    GATELET_SMOKE_BASE_URL: process.env.GATELET_SMOKE_BASE_URL?.trim() || `http://${host}:${pagesPort}`,
  }

  console.log('Applying local migrations...')
  await runScript('db:migrate:local', smokeEnv)

  console.log('Resetting local smoke data...')
  await runScript('smoke:prodlike:reset-local', smokeEnv)

  console.log(`Starting built preview on http://${host}:${pagesPort}...`)
  spawnPersistentScript('preview', 'preview:cf', smokeEnv)
  await waitForPort(pagesPort, startupTimeoutMs)

  console.log('Running smoke suite...')
  await runScript('smoke:prodlike', smokeEnv)

  console.log('One-command smoke run passed.')
  shutdown(0)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'One-command smoke run failed.')
  shutdown(1)
})