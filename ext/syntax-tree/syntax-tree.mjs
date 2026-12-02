import * as Buf from '../../js/Buf.mjs'
import * as Cmd from '../../js/cmd.mjs'
import * as Ed from '../../js/ed.mjs'
import * as Pane from '../../js/Pane.mjs'
import { d } from '../../js/mess.mjs'

// The buffer a tree name belongs to, if one is open. It has to be the mode's
// *key*: `Mode.add` stores the capitalised display name (`Lezer tree`) in
// `mode.name`, so a test against the lowercase literal never matches and every
// open adds another buffer to the ring. Same rule as ascii, minesweeper and
// calendar.
export
function isTree
(b, name) {
  return ((b.mode.key == 'lezer tree') && (b.name == name)) ? 1 : 0
}

export
function make
(p, dir, name, cb) { // (view)
  Ed.make(p,
          { name,
            dir },
          cb)
}

export
function init
() {
  function tree
  () {
    let found, p, callerBuf, txt, name

    function fill
    (view) {
      d('fill')
      view.buf.clear()
      view.insert(txt + (txt.length ? '\n' : ''))
      view.buf.modified = 0
      view.buf.addMode('view')
      Cmd.run('buffer start')
      Ed.setIcon(view.buf, '.edMl-mod', 'blank')
    }

    p = Pane.current()
    callerBuf = p.buf
    txt = p.buf.syntaxTreeStr || ''
    name = callerBuf.file + '.leztree'
    found = Buf.find(b => isTree(b, name))
    if (found)
      p.setBuf(found, {}, view => fill(view))
    else
      make(p, callerBuf.dir, name, view => fill(view))
  }

  Cmd.add('syntax tree', () => tree())
}

export
function free
() {
  Cmd.remove('syntax tree')
}
