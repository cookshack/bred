import * as Em from './Em.mjs'
import * as Cmd from './cmd.mjs'
import * as Mode from './mode.mjs'
import * as Mess from './mess.mjs'
import * as View from './view.mjs'
import * as U from './common-util.mjs'
//import { d } from './mess.mjs'

export
function init
() {
  let mode

  mode = Mode.add('View', { minor: 1 })

  Em.on('n', 'next line', mode)
  Em.on('p', 'previous line', mode)
  Em.on('q', 'bury', mode)
  Em.on('Backspace', 'scroll up', mode)
  Em.on(' ', 'scroll down', mode)
  Em.on('ArrowUp', 'previous line', mode)
  Em.on('ArrowDown', 'next line', mode)
  // `forward`/`backward`, the names a div buffer registers (js/bred.mjs's
  // `initDivMode`), not `forward character`/`backward character`: those two are
  // ext/hex's, added on Hex's own mode, so no div buffer can reach them. View
  // mode is asked before the major mode, so the wrong names did not merely fail
  // -- they shadowed Div's correct arrows and left both keys warning that the
  // command was missing.
  Em.on('ArrowRight', 'forward', mode)
  Em.on('ArrowLeft', 'backward', mode)
  Em.on('PageUp', 'scroll up', mode)
  Em.on('PageDown', 'scroll down', mode)
  Em.on('Home', 'buffer start', mode)
  Em.on('End', 'buffer end', mode)

  Cmd.add('view mode', () => {
                         let view

                         view = View.current()
                         view?.buf.addMode(mode)
                       })

  Cmd.add('self insert', () => Mess.say(U.shrug), mode)
}
