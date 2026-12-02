import { equal } from 'node:assert/strict'

import * as Cmd from '../js/cmd.mjs'
import * as View from '../js/view.mjs'
import * as CMComm from '../lib/@codemirror/commands.js'
import { fileBuf, setBuf, setupPanes, wait, waitFor } from './pane-helpers.mjs'

// `buf.modified` is what the save and close prompts read, so it means "the
// document differs from the text the file was last read or written with".
// js/wode.mjs's undo and redo inferred it from the undo history instead: while
// history remained the flag was left alone, and when it ran out the flag was
// cleared on the belief that the document must be back where it started. Both
// are wrong. Undoing the edit that was just saved puts text on the screen that
// the file does not hold, and the buffer said unmodified, so closing it dropped
// the undo without a warning; redoing that edit, or undoing an unsaved one,
// restores the text the file holds, and the buffer stayed modified, so a save
// was demanded for text that was already there.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// A file buffer holding `the file content\n` (what the fake file.get answers),
// read from disk and therefore unmodified.
async function withBuffer
(cb) {
  let f, panes, v

  panes = setupPanes()
  f = fileBuf('a.txt')
  await setBuf(panes.pB, f)
  v = View.current(panes.pB)
  await waitFor(() => f.text() == 'the file content\n', 3000)
  await wait(20)
  equal(f.modified, 0, 'a buffer just read from a file is modified')
  await cb(panes, f, v)
}

function insert
(v, text) {
  // Isolated, or two inserts a few milliseconds apart join one undo group and
  // the first undo takes both -- which is the history's ordinary behaviour, not
  // the flag's.
  v.ed.dispatch({ changes: { from: 0, insert: text },
                  annotations: CMComm.isolateHistory.of('full') })
}

// The mode's own save, which is the write a background or displayed view uses;
// Cmd.run('save') stats the file first and the fake has no stat.
function saved
(f) {
  return new Promise(res => f.mode.save(f, res))
}

tests = {}

test('modified', 'undoing the edit that was just saved marks the buffer modified',
     async () => {
       await withBuffer(async (panes, f, v) => {
                          insert(v, 'saved ')
                          await wait(20)
                          equal(f.modified, 1, 'typing did not mark the buffer modified')
                          await saved(f)
                          await wait(20)
                          equal(f.modified, 0, 'a successful save did not clear the flag')

                          Cmd.run('undo', panes.pB.buf)
                          await wait(20)
                          equal(f.text(), 'the file content\n', 'undo did not restore the text before the save')
                          equal(f.modified,
                                1,
                                'undoing a saved edit left the buffer marked unmodified, so the undo can be closed away')
                        })
     })

test('modified', 'undoing an unsaved edit back to the saved text clears the flag',
     async () => {
       await withBuffer(async (panes, f, v) => {
                          insert(v, 'saved ')
                          await wait(20)
                          await saved(f)
                          await wait(20)
                          insert(v, 'unsaved ')
                          await wait(20)
                          equal(f.modified, 1, 'an unsaved edit did not mark the buffer modified')

                          Cmd.run('undo', panes.pB.buf)
                          await wait(20)
                          equal(f.text(), 'saved the file content\n', 'undo did not restore the saved text')
                          equal(f.modified,
                                0,
                                'undo back to the saved text left the buffer marked modified')
                        })
     })

test('modified', 'redoing back to the saved text clears the flag',
     async () => {
       await withBuffer(async (panes, f, v) => {
                          insert(v, 'saved ')
                          await wait(20)
                          await saved(f)
                          await wait(20)

                          Cmd.run('undo', panes.pB.buf)
                          await wait(20)
                          equal(f.modified, 1, 'the undo of a saved edit is not marked modified')

                          Cmd.run('redo', panes.pB.buf)
                          await wait(20)
                          equal(f.text(), 'saved the file content\n', 'redo did not restore the saved text')
                          equal(f.modified,
                                0,
                                'redo back to the saved text left the buffer marked modified')
                        })
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
