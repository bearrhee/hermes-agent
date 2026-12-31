import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { noteAgentTouch, noteUserTouch } from '@/lib/preview-touch'
import { $browserPageIcons } from '@/store/browser-pages'
import { resetAllBindings, setBinding } from '@/store/keybinds'
import { $notifications, clearNotifications } from '@/store/notifications'

import type { PageKeyEvent } from '../../../../electron/preview-guest-keys'

import { usePreviewPageCommands } from './preview-page-commands'

const download = vi.hoisted(() => vi.fn())
vi.mock('@/lib/download', () => ({ downloadBlob: download }))

const desktopWindow = window as unknown as { hermesDesktop?: unknown }
const initial = desktopWindow.hermesDesktop
let sendKey!: (event: PageKeyEvent) => void
let sendIcon!: (event: { icon: null | string; webContentsId: number }) => void
let tab = 0

const chord = (code: string, key: string, held: Partial<PageKeyEvent> = {}): PageKeyEvent => ({
  altKey: false,
  code,
  ctrlKey: true,
  key,
  metaKey: false,
  shiftKey: false,
  webContentsId: 7,
  ...held
})

function mount() {
  const tabId = `browser:keys-${++tab}`

  const webview = Object.assign(window.document.createElement('div'), {
    getTitle: () => 'Trip: 1/2',
    getURL: () => 'https://a.example/trip',
    getWebContentsId: () => 7,
    printToPDF: vi.fn(async () => new Uint8Array([1]))
  })

  const run = { goBack: vi.fn(), goForward: vi.fn(), onClose: vi.fn(), reload: vi.fn(), reloadCached: vi.fn() }
  const { result } = renderHook(() => usePreviewPageCommands({ ...run, tabId, webviewRef: { current: webview } }))
  result.current.watch(webview)
  noteUserTouch(tabId)

  const print = (isPart: boolean) =>
    act(async () => {
      webview.dispatchEvent(Object.assign(new Event('ipc-message'), { args: [isPart], channel: 'preview-page-print' }))
    })

  return { ...run, print, tabId, webview }
}

beforeEach(() => {
  desktopWindow.hermesDesktop = {
    onPreviewPageIcon: (callback: typeof sendIcon) => ((sendIcon = callback), () => undefined),
    onPreviewPageKey: (callback: typeof sendKey) => ((sendKey = callback), () => undefined)
  }
})

afterEach(() => {
  cleanup()
  resetAllBindings()
  clearNotifications()
  download.mockClear()
  desktopWindow.hermesDesktop = initial
})

it('runs the browser key pressed in its own page, and never one the agent typed', () => {
  const page = mount()

  sendKey(chord('KeyR', 'r'))
  sendKey(chord('F5', 'F5', { ctrlKey: false }))
  expect(page.reloadCached).toHaveBeenCalledTimes(2)
  sendKey(chord('KeyR', 'R', { shiftKey: true }))
  expect(page.reload).toHaveBeenCalledOnce()
  sendKey(chord('ArrowLeft', 'ArrowLeft', { altKey: true, ctrlKey: false }))
  expect(page.goBack).toHaveBeenCalledOnce()

  sendKey(chord('KeyR', 'r', { webContentsId: 8 }))
  noteAgentTouch(page.tabId)
  sendKey(chord('KeyR', 'r'))
  expect(page.reloadCached).toHaveBeenCalledTimes(2)
})

it("follows the user's own shortcuts", () => {
  const page = mount()

  setBinding('view.closeTab', ['mod+q'])
  setBinding('view.toggleSidebar', ['mod+r'])
  sendKey(chord('KeyQ', 'q'))
  sendKey(chord('KeyR', 'r'))

  expect(page.onClose).toHaveBeenCalledOnce()
  expect(page.reloadCached).not.toHaveBeenCalled()
})

it('saves the page as a PDF for its Print button, once per press, and offers the browser for a part of it', async () => {
  const page = mount()

  await page.print(false)
  await page.print(false)
  expect(download).toHaveBeenCalledExactlyOnceWith(expect.any(Blob), 'Trip 1 2.pdf')

  page.webview.dispatchEvent(Object.assign(new Event('ipc-message'), { channel: 'preview-user-input' }))
  await page.print(true)
  expect(download).toHaveBeenCalledOnce()
  expect($notifications.get()[0].action?.label).toBe('Open in external browser')
})

it('does not print what the agent asked for', async () => {
  const page = mount()

  noteAgentTouch(page.tabId)
  await page.print(false)

  expect(page.webview.printToPDF).not.toHaveBeenCalled()
})

it("keeps the page's own icon for its tab", () => {
  const { tabId } = mount()

  sendIcon({ icon: 'data:image/png;base64,AA', webContentsId: 7 })
  expect($browserPageIcons.get()[tabId]).toBe('data:image/png;base64,AA')
  sendIcon({ icon: null, webContentsId: 7 })
  expect($browserPageIcons.get()[tabId]).toBeUndefined()
})
