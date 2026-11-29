import * as Cmd from '../../js/cmd.mjs'
import * as Loc from '../../js/loc.mjs'
import * as Menu from '../../js/Menu.mjs'
import * as Pane from '../../js/Pane.mjs'
//import { d } from '../../js/mess.mjs'

export
function init
() {
  Cmd.add('samples', () => Pane.open(Loc.appDir().join('ext/samples/samples')))

  Menu.add('Help', { name: 'Language Samples',
                     cmd: 'samples' })
}

export
function free
() {
  Cmd.remove('samples')
}
