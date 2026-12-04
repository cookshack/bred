import * as Win from './win.mjs'

export { make } from './menu.mjs'

export
function add
(parent, spec) {
  Win.current().menu.add(parent, spec)
}

// The other direction of `add`, and the one `Ext.unload` needs: an extension
// adds menu entries from its `init()`, and nothing took them back, so a removed
// extension left rows naming commands `Cmd.removeOwned` had just deleted.
// `fill` then disables each of them, so the row stayed in the menu as an item
// that can only say "not available"; removing and re-adding the extension
// appended another copy, so the same load put two identical rows in Help.
//
// Matched by `cmd` and by the label, because `MenuCommon.item` derives the
// command from the label when a spec names none -- that derived command is the
// identity the row dispatches with, and it is what the caller knows.
export
function remove
(parent, spec) {
  Win.current().menu.remove(parent, spec)
}
