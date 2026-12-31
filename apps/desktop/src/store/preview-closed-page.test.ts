import { beforeEach, expect, it } from 'vitest'

import { noteBrowserPage } from './browser-pages'
import { $rightRailActiveTabId } from './layout'
import { $previewTabs, closeRightRail, closeRightRailTab, openUrlInNewBrowserTab } from './preview'
import { $selectedStoredSessionId } from './session'
import { reopenLastClosedTile } from './session-states'

const urls = () => $previewTabs.get().map(tab => tab.target.url)

beforeEach(() => {
  $selectedStoredSessionId.set('chat-a')
  closeRightRail()
})

it('reopens closed pages, last one first, at the address they showed and in their place', () => {
  for (const name of ['one', 'two', 'three']) {
    openUrlInNewBrowserTab(`https://${name}.example/`, name)
  }

  const [, two, three] = $previewTabs.get()
  noteBrowserPage(two.id, { title: 'Two', url: 'https://two.example/deep' })
  closeRightRailTab(two.id)
  closeRightRailTab(three.id)
  expect(urls()).toEqual(['https://one.example/'])

  reopenLastClosedTile()
  expect(urls()).toEqual(['https://one.example/', 'https://three.example/'])

  reopenLastClosedTile()
  expect(urls()).toEqual(['https://one.example/', 'https://two.example/deep', 'https://three.example/'])
  expect($rightRailActiveTabId.get()).toBe(two.id)
})

it('brings a page back into the chat on screen', () => {
  openUrlInNewBrowserTab('https://one.example/', 'one')
  closeRightRailTab($previewTabs.get()[0].id)
  $selectedStoredSessionId.set('chat-b')

  reopenLastClosedTile()

  expect($previewTabs.get()).toMatchObject([{ sessionId: 'chat-b', target: { url: 'https://one.example/' } }])
})
