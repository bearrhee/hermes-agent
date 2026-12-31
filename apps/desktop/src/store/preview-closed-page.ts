import { findGroup, findGroupOfPane } from '@/components/pane-shell/tree/model'
import { $layoutTree, moveTreePane } from '@/components/pane-shell/tree/store'

import { shownPageUrl } from './browser-pages'
import { pushClosedTab } from './closed-tabs'
import type { PreviewTab } from './preview'
import { PREVIEW_TILE_PREFIX } from './preview-explicit'

/** Puts a closed page back into the list, in front; false when it is there again. */
type ReopenPage = (tab: PreviewTab, index: number) => boolean

/** The Browser pages among `closing` join the closed-tab history (⌘⇧T), with the address each was
 *  showing and its place in the strip. Call before they close. */
export function rememberClosedPages(
  tabs: readonly PreviewTab[],
  closing: ReadonlySet<string>,
  reopen: ReopenPage
): void {
  const tree = $layoutTree.get()

  tabs.forEach((tab, index) => {
    const url = shownPageUrl(tab)

    if (!closing.has(tab.id) || tab.target.kind !== 'url' || !/^(?:file|https?):/i.test(url)) {
      return
    }

    const paneId = `${PREVIEW_TILE_PREFIX}:${tab.id}`
    const group = tree ? findGroupOfPane(tree, paneId) : null
    const before = group?.panes[group.panes.indexOf(paneId) + 1] ?? null

    pushClosedTab({
      kind: 'page',
      reopen: () => {
        if (!reopen({ ...tab, target: { ...tab.target, source: url, url } }, index)) {
          return false
        }

        const now = $layoutTree.get()

        if (group && now && findGroup(now, group.id)) {
          moveTreePane(paneId, { before, groupId: group.id, pos: 'center' })
        }

        return true
      },
      tabId: tab.id
    })
  })
}
