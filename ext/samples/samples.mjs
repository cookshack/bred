import * as Cmd from '../../js/cmd.mjs'
import * as Loc from '../../js/loc.mjs'
import * as Menu from '../../js/Menu.mjs'
import * as Pane from '../../js/Pane.mjs'
//import { d } from '../../js/mess.mjs'

export
function init
() {
  Cmd.add('samples', () => Pane.open(Loc.appDir().join('ext/samples/samples')))

  Menu.add('Help', sampleEntry)
}

// The `Cmd.remove` beside it takes the command back, and this takes the row
// back: `Ext.unload` calls `free()` and then `Cmd.removeOwned`, neither of
// which knows about a menu entry, so without this the Help menu kept a
// 'Language Samples' row naming a command that no longer existed. It stayed
// visible and `fill` disabled it, and removing then re-adding the extension
// appended a second copy. `ext/samples` is the only extension that adds a menu
// entry, so this is the whole of what that leak cost.
let sampleEntry

sampleEntry = { name: 'Language Samples',
                cmd: 'samples' }

export
function free
() {
  Cmd.remove('samples')
  Menu.remove('Help', sampleEntry)
}
