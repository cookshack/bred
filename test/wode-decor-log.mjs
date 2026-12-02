import { equal } from 'node:assert/strict'
import * as Mess from '../js/mess.mjs'
import * as Shell from '../js/shell.mjs'
import { setupPanes, wait, waitFor } from './pane-helpers.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function run
(sc, spec) {
  spec = { end: 1, ...spec }
  return new Promise(res => Shell.shell1(sc, spec, buf => res(buf)))
}

async function emit
(panes, ch, data) {
  panes.shellChans[ch](data)
  await wait(20)
}

// What the decorator wrote to the user's Messages log, as text.
function decorDebris
(before) {
  return Mess.messages()
    .slice(before)
    .map(m => m.text)
    .filter(t => /^decorate:/.test(t))
}

tests = {}

test('log', 'a $ line in shell output writes no decorate debug lines',
     async () => {
       let before, buf, ch, debris, panes

       panes = setupPanes()
       buf = await run('echo hi', { echo: 1 })
       ch = buf.vars('Shell').ch
       await waitFor(() => buf.views[0]?.ed)

       before = Mess.messages().length
       // The echoed command is line one; output lines can start with $ too,
       // which js/shell.mjs's refCmdLine declines by returning 0.
       await emit(panes, ch, { stdout: '$ not a command\n' })
       await waitFor(() => buf.views[0].ed.state.doc.lines == 3)

       debris = decorDebris(before)
       equal(debris.length, 0, 'shell output wrote: ' + debris.join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
