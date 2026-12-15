import { equal } from 'node:assert/strict'
import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Mess from '../js/mess.mjs'
import * as SearchBuffers from '../ext/search-buffers/search-buffers.mjs'
import * as SearchLines from '../ext/search-lines/search-lines.mjs'
import * as View from '../js/view.mjs'
import { fileBuf, setBuf, setupPanes, wait, waitFor } from './pane-helpers.mjs'

// A malformed regex typed at a prompt is bad input, not an exception out of
// Cmd.run: match lines, match buffers and the flush/keep lines regex commands
// all compiled the needle uncaught, so submitting '[' threw SyntaxError and
// reported nothing. Each must report the pattern and leave the buffer alone.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

function setText
(p, text) {
  let v

  v = View.current(p)
  v.ed.dispatch({ changes: { from: 0, to: v.ed.state.doc.length, insert: text },
                  selection: { anchor: 0 } })
}

async function submitNest
(pane, text) {
  let err, promptBuf, pv

  function onRejection
  (reason) {
    err = reason
  }

  await waitFor(() => pane.buf.vars('prompt')?.nest?.promptBuf, 2000)
  promptBuf = pane.buf.vars('prompt').nest.promptBuf
  await waitFor(() => pane.view.nestedViews?.find(nv => (nv.buf == promptBuf) && nv.ed), 2000)
  pv = pane.view.nestedViews.find(nv => (nv.buf == promptBuf) && nv.ed)
  pv.ed.dispatch({ changes: { from: 0, insert: text },
                   selection: { anchor: text.length } })

  process.once('unhandledRejection', onRejection)
  try {
    Cmd.run('submit', promptBuf)
    await wait(50)
  }
  catch (e) {
    err = e
  }
  finally {
    process.removeListener('unhandledRejection', onRejection)
  }
  return err
}

function reported
(before, pattern) {
  return Mess.messages()
    .slice(before)
    .filter(m => (m.type == 'say' || m.type == 'yell') && m.text.includes(pattern))
}

test('match lines', 'an invalid pattern is reported and leaves the buffer alone',
     async () => {
       let before, buf, err, notes, panes, text

       panes = setupPanes()
       buf = fileBuf('a.txt')
       await setBuf(panes.pB, buf)
       setText(panes.pB, 'keep one\nkeep two\n')
       text = buf.text()
       before = Mess.messages().length

       Cmd.run('match lines', buf)
       err = await submitNest(panes.pB, '[')
       notes = reported(before, '[')

       equal(err?.message, undefined, 'submitting an invalid pattern threw: ' + (err?.message || err))
       equal(buf.text(), text, 'the buffer text changed')
       equal(panes.pB.buf == buf, true, 'the pane left the buffer')
       equal(Buf.find(b => b.name == 'SL: ['), undefined, 'a result buffer was created')
       equal(notes.length > 0, true, 'the bad pattern was not reported')
     })

test('match buffers', 'an invalid pattern is reported and leaves the buffer alone',
     async () => {
       let before, buf, err, notes, panes, text

       panes = setupPanes()
       buf = fileBuf('a.txt')
       await setBuf(panes.pB, buf)
       setText(panes.pB, 'keep one\nkeep two\n')
       text = buf.text()
       before = Mess.messages().length

       Cmd.run('match buffers', buf)
       err = await submitNest(panes.pB, '[')
       notes = reported(before, '[')

       equal(err?.message, undefined, 'submitting an invalid pattern threw: ' + (err?.message || err))
       equal(buf.text(), text, 'the buffer text changed')
       equal(panes.pB.buf == buf, true, 'the pane left the buffer')
       equal(Buf.find(b => b.name == 'Search Buffers: ['), undefined,
             'a result buffer was created')
       equal(notes.length > 0, true, 'the bad pattern was not reported')
     })

for (let cmd of [ 'flush lines regex', 'keep lines regex' ])
  test(cmd, 'an invalid pattern is reported and leaves the buffer alone',
       async () => {
         let before, buf, err, notes, panes, text

         panes = setupPanes()
         buf = fileBuf('a.txt')
         await setBuf(panes.pB, buf)
         setText(panes.pB, 'keep one\nkeep two\n')
         text = buf.text()
         before = Mess.messages().length

         Cmd.run(cmd, buf)
         err = await submitNest(panes.pB, '[')
         notes = reported(before, '[')

         equal(err?.message, undefined, 'submitting an invalid pattern threw: ' + (err?.message || err))
         equal(buf.text(), text, 'the buffer text changed')
         equal(panes.pB.buf == buf, true, 'the pane left the buffer')
         equal(notes.length > 0, true, 'the bad pattern was not reported')
       })

function init
() {
  SearchLines.init()
  SearchBuffers.init()
}

function free
() {
  SearchLines.free()
  SearchBuffers.free()
}

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => {
                                                             globalThis.beforeEach(init)
                                                             globalThis.afterEach(free)
                                                             group[1].forEach(t => globalThis.it(t.name, t.cb))
                                                           }))
