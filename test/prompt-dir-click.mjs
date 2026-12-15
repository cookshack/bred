import { equal } from 'node:assert/strict'
import * as Em from '../js/Em.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Prompt from '../js/prompt.mjs'
import { setupPanes, wait, waitFor } from './pane-helpers.mjs'

// The Open Directory prompt (Prompt.dir) lists only directories, and every row
// carries `data-run: select` with its own path. `select`'s dirsOnly branch
// ignored the click event and always opened the `.selected` (or first) row,
// while `selectFile` and `selectDir` honor `we.e.target`. Clicking the second
// directory therefore opened the first one.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function mockDirGet
() {
  let base, data

  base = globalThis.tron
  data = [ { name: 'alpha', stat: { mode: 0o040755, size: 1, mtimeMs: 1 }, hidden: 0, bak: 0 },
           { name: 'beta', stat: { mode: 0o040755, size: 1, mtimeMs: 2 }, hidden: 0, bak: 0 } ]
  globalThis.tron = { ...base,
                      cmd: async (name, args) => (name == 'dir.get' ? 'dir-get-ch' : base.cmd(name, args)),
                      receive: (ch, cb) => (ch == 'dir-get-ch' ? cb({ err: 0, data }) : base.receive(ch, cb)) }
}

function rows
(p) {
  return p.view.ele.querySelectorAll('.bred-open-under-f')
}

async function openDirPrompt
(seen) {
  let p

  setupPanes()
  mockDirGet()
  Prompt.dir({ create: () => {},
               open: path => seen.push(path) })
  await waitFor(() => Pane.current()?.buf?.name == 'Open', 2000)
  p = Pane.current()
  await waitFor(() => rows(p).length == 2, 2000)
  return p
}

test('click', 'a click on a Directory prompt row opens the row clicked, not the selected one',
     async () => {
       let rowsNow, p, seen, target

       seen = []
       p = await openDirPrompt(seen)
       rowsNow = [ ...rows(p) ]
       target = rowsNow.find(el => el.dataset.name == 'beta/')
       equal(target == undefined ? 1 : 0, 0, 'the second directory row was not listed')
       Em.handle({ mouse: 1,
                   name: 'click',
                   e: { button: 0, clientX: 1, clientY: 1, target },
                   buf: p.buf },
                 p.view)
       await wait(50)
       equal(seen.length, 1, 'the click did not open a directory')
       equal(seen[0], target.dataset.path, 'the click opened the selected row instead of the clicked row')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
