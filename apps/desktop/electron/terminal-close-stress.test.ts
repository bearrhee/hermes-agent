import nodePty from 'node-pty'
import { describe, expect, it, vi } from 'vitest'

// Throwaway proof, never merged: a tab closed at any moment of its shell's start must not take the process down.
const handles = vi.hoisted(() => ({ map: new Map<string, (...args: unknown[]) => unknown>() }))

vi.mock('electron', () => ({
  app: { getPath: () => process.cwd(), getVersion: () => '0.0.0-test' },
  ipcMain: {
    handle: (channel: string, listener: (...args: unknown[]) => unknown) => {
      handles.map.set(channel, listener)
    }
  }
}))

import { registerTerminalIpc } from './terminal-ipc'

const invoke = (channel: string, ...args: unknown[]) => handles.map.get(`hermes:terminal:${channel}`)?.(...args)
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

const isRunning = (pid: number) => {
  try {
    process.kill(pid, 0)

    return true
  } catch {
    return false
  }
}

const DELAYS = [0, 1, 3, 8, 15, 30, 60, 120, 250, 600]
const ROUNDS = 12

describe.runIf(process.platform === 'win32')('closing a terminal that is still starting', () => {
  const spawned = vi.spyOn(nodePty, 'spawn')

  const setup = () => {
    vi.stubEnv('HERMES_DESKTOP_SHELL', process.env.COMSPEC || 'cmd.exe')

    return registerTerminalIpc({
      activeSshTerminalTarget: () => null,
      ensureBackend: async () => undefined,
      ensureGatewayBackend: async () => undefined,
      findOnPath: () => null,
      gatewayTarget: () => 'local',
      getSshConnectionState: () => undefined,
      isWindows: true,
      rememberLog: () => {},
      sshBinary: () => 'ssh'
    }) as unknown
  }

  // `answer`: how the tab replies to the console's cursor question before it closes.
  async function round(delay: number, answer: 'never' | 'same tick as close' | 'when asked') {
    let id = ''

    const sender = {
      id: 7,
      isDestroyed: () => false,
      once: () => {},
      send: (channel: string, payload: string) => {
        if (channel.endsWith(':data') && answer === 'when asked' && payload.includes('\x1b[6n')) {
          void invoke('write', {}, id, '\x1b[3;1R')
        }
      }
    }

    id = ((await invoke('start', { sender }, { cols: 80, rows: 24 })) as { id: string }).id
    const pid = spawned.mock.results.at(-1)?.value.pid as number

    if (answer !== 'never') {
      invoke('attach', { sender }, id)
    }

    await wait(delay)

    if (answer === 'same tick as close') {
      void invoke('write', {}, id, '\x1b[3;1R')
    }

    const began = performance.now()
    invoke('dispose', {}, id)

    return { closing: performance.now() - began, pid }
  }

  it.each(['never', 'when asked', 'same tick as close'] as const)(
    'survives, whatever the moment (tab answers: %s)',
    async answer => {
      setup()
      const pids: number[] = []
      let slowest = 0

      for (const delay of DELAYS) {
        for (let n = 0; n < ROUNDS; n += 1) {
          const { closing, pid } = await round(delay, answer)
          slowest = Math.max(slowest, closing)
          pids.push(pid)
        }
      }

      console.log(`PROOF ${answer}: ${pids.length} terminals closed, slowest close ${slowest.toFixed(0)} ms`)
      await vi.waitFor(() => expect(pids.filter(isRunning)).toEqual([]), { interval: 250, timeout: 20_000 })
      expect(slowest).toBeLessThan(2_000)
    },
    240_000
  )

  it('survives eight tabs starting and closing at once, as on quit', async () => {
    setup()

    for (const delay of DELAYS) {
      await Promise.all(Array.from({ length: 8 }, () => round(delay, 'never')))
    }

    await wait(3_000)
    console.log('PROOF quit: 80 terminals closed eight at a time')
  }, 120_000)
})
