import { EventEmitter } from 'node:events'

import { expect, it, vi } from 'vitest'

import { watchPreviewPageIcon } from './preview-page-icon'

const image = (bytes: number, type = 'image/png') => new Response(new Uint8Array(bytes), { headers: { 'content-type': type } })

function guestAt(answers: Record<string, Response>) {
  const send = vi.fn()

  const guest = Object.assign(new EventEmitter(), {
    getURL: () => 'https://a.example/',
    hostWebContents: { send },
    id: 7,
    isDestroyed: () => false,
    mainFrame: { origin: 'https://a.example' },
    session: { fetch: vi.fn(async (url: string) => answers[url]) }
  })

  watchPreviewPageIcon(guest as never)

  return { guest, icons: () => send.mock.calls.map(([, { icon }]) => icon as null | string) }
}

it('hands over the bytes of the icon the page names, asked for in its own session', async () => {
  const { guest, icons } = guestAt({
    'https://a.example/big.png': image(300 * 1024),
    'https://a.example/page.html': image(4, 'text/html'),
    'https://a.example/small.png': image(3)
  })

  guest.emit('page-favicon-updated', {}, [
    'https://a.example/big.png',
    'https://a.example/page.html',
    'https://a.example/small.png'
  ])

  await vi.waitFor(() => expect(icons()).toEqual(['data:image/png;base64,AAAA']))
})

it('asks for nothing but web addresses', async () => {
  const { guest, icons } = guestAt({})

  guest.emit('page-favicon-updated', {}, ['file:///etc/passwd', 'chrome://favicon/'])

  await vi.waitFor(() => expect(icons()).toEqual([null]))
  expect(guest.session.fetch).not.toHaveBeenCalled()
})
