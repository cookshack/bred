import { equal } from 'node:assert/strict'

import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Mode from '../js/mode.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Vc from '../js/vc.mjs'
import { setupPanes, waitFor } from './pane-helpers.mjs'

// Picking a commit in the one-line log must show the commit without taking away
// the list it was picked from. The list is an index: the hash is clickable
// (`data-run: show`) and Enter/`=`/`e` run `show commit`, and both opened the
// patch in the current pane. The commit showed and the one-line buffer was gone
// from the tab -- no pane held its view -- so the list somebody was picking from
// disappeared. `o` already opened beside it (Pane.nextOrSplit); the selection
// does the same now.
//
// The pin asserts the observable: the log's view is still held by a pane and the
// git-show buffer is held by another. A fix that only keeps the buffer alive, or
// that leaves the commit behind the log, fails.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The pane a buffer is drawn in, or 0 when no pane holds one of its views.
function shownPane
(buf) {
  let i

  i = 0
  while (i < buf.views.length) {
    let p

    p = Pane.holdingView(buf.views[ i ])
    if (p)
      return p
    i += 1
  }
  return 0
}

function commitBuf
() {
  return Buf.find(b => (b.name.startsWith('SC: ') && b.name.includes('git-show')) ? 1 : 0)
}

tests = {}

test('one-line', 'selecting a commit keeps the one-line log in a pane',
     async () => {
       let item, itemPane, log, logPane, p

       if (Mode.get('vc log one-line') == undefined)
         Vc.init()
       setupPanes()
       p = Pane.current()
       Cmd.run('vc log one-line')
       await waitFor(() => (p.buf?.mode?.key == 'vc log one-line') && p.view?.ed)

       log = p.buf
       log.append('abc1234 the subject\ndef5678 another subject\n')
       p.view.bufStart()
       logPane = shownPane(log)
       equal(logPane ? 1 : 0, 1, 'the one-line log is in a pane before a commit is picked')

       Cmd.runMo('show commit', 'vc log one-line')
       await waitFor(() => (commitBuf() ? 1 : 0) && shownPane(commitBuf()))

       item = commitBuf()
       itemPane = shownPane(item)
       equal(shownPane(log) ? 1 : 0, 1, 'the one-line log keeps its pane')
       equal(itemPane ? 1 : 0, 1, 'the commit is drawn in a pane')
       equal(itemPane == logPane, false, 'the commit opens beside the log, not over it')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
