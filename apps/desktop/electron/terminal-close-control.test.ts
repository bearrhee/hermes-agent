import { fork } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

// Throwaway proof, never merged: does closing a console whose cursor question was never answered crash the process,
// as the comment in terminal-ipc.ts says? The stress test means something only if this can show a crash.
const ptyPath = createRequire(import.meta.url).resolve('node-pty')

const script = (answer: boolean) => `
const pty = require(${JSON.stringify(ptyPath)})
const wait = ms => new Promise(r => setTimeout(r, ms))
void (async () => {
  let closed = 0
  for (const delay of [0, 1, 3, 8, 15, 30, 60, 120, 250, 600]) {
    for (let n = 0; n < 6; n += 1) {
      const p = pty.spawn(process.env.COMSPEC || 'cmd.exe', [], { cols: 80, rows: 24, conptyInheritCursor: true })
      p.onData(() => {})
      await wait(delay)
      if (${answer}) p.write('\\x1b[1;1R')
      p.kill()
      closed += 1
      process.send({ closed, delay })
    }
  }
  await wait(3000)
  process.send({ closed, done: true })
  process.exit(0)
})()
`

function run(answer: boolean) {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'conpty-')), 'run.cjs')
  writeFileSync(file, script(answer))

  return new Promise<string>(resolve => {
    let last: { closed?: number; delay?: number; done?: boolean } = {}
    const child = fork(file, [], { silent: true })
    let err = ''
    child.stderr?.on('data', data => (err += String(data)))
    child.on('message', message => (last = message as typeof last))

    const timer = setTimeout(() => {
      child.kill()
      resolve(`HUNG after ${JSON.stringify(last)}`)
    }, 90_000)

    child.on('exit', (code, signal) => {
      clearTimeout(timer)
      resolve(last.done ? `finished ${last.closed}` : `DIED code=${code} signal=${signal} ${JSON.stringify(last)} ${err.slice(0, 300)}`)
    })
  })
}

describe.runIf(process.platform === 'win32')('control: a console closed with its cursor question open', () => {
  it('unanswered', async () => {
    console.log(`PROOF control unanswered: ${await run(false)}`)
  }, 120_000)

  it('answered in the same tick', async () => {
    const result = await run(true)
    console.log(`PROOF control answered: ${result}`)
    expect(result).toBe('finished 60')
  }, 120_000)
})
