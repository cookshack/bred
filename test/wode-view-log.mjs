import { equal } from 'node:assert/strict'

import * as Mess from '../js/mess.mjs'
import * as Pane from '../js/Pane.mjs'
import { fileBuf, setBuf, setupPanes, wait } from './pane-helpers.mjs'

// The message log is what the user reads when something goes wrong, so opening a
// file must add nothing to it. js/wode-view.mjs imported `d` straight from
// mess.mjs, so its debug calls were live rather than behind the local `d = () =>
// {}` stub the other modules use: opening one file left `WODE get file`,
// `WODE got file`, `WODE new mtime <ms>`, `mode offered: <mode>` and
// `chose mode 2: <mode>`, and splitting the pane left `WODE ==============
// viewCopy` on top of the same five. Five lines of debris for one `C-x C-f`,
// before the user has typed a key -- the same shape as the prompt, dir, shell
// and ed logs (ch154-ch160).

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// The debug messages js/wode-view.mjs added since `before`, as text, so a
// failure names the line rather than only its count.
function wodeDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug' && String(m.file).endsWith('js/wode-view.mjs'))
    .map(m => m.text)
}

async function openFile
() {
  let before, panes

  panes = setupPanes()
  before = Mess.messages().length
  await setBuf(panes.pB, fileBuf('a.txt'))
  await wait(200)
  return { before, panes }
}

test('log', 'opening a file writes no WODE debug lines',
     async () => {
       let before, debris, panes

       ({ before, panes } = await openFile())
       debris = wodeDebris(before)
       equal(panes.pB.buf.text(), 'the file content\n', 'the file was not opened')
       equal(debris.length, 0, 'opening a file wrote: ' + debris.join(' | '))
     })

test('log', 'splitting the pane writes no WODE debug lines',
     async () => {
       let before, debris, panes

       ({ before, panes } = await openFile())
       before = Mess.messages().length
       Pane.split()
       await wait(200)
       debris = wodeDebris(before)
       equal(panes.frame.panes.length, 3, 'the pane did not split')
       equal(debris.length, 0, 'splitting the pane wrote: ' + debris.join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
