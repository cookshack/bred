// The new-window entry point, run for real.
//
// `js/bred.mjs` has two initialisers: `init()` for the main window and
// `initNewWindow()` for a window opened with `Cmd.add('new window', ...)`.
// `init()` starts by calling `Timing.init()`; `initNewWindow()` did not, so its
// first `Timing.start()` -- reached through `Opt.load`, which js/opt.mjs always
// calls -- pushed onto that module's `undefined` `phases` array and threw out of
// the initialiser. A new window therefore never started.
//
// The pin runs in a child process rather than in-process because `js/bred.mjs`
// registers modes, commands and options at import time: loading it into the
// suite's one process would leave that state behind for every other file. A
// child also tests the case a user actually gets, a cold start.

import { equal } from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

let tests, repoRoot, script

tests = {}

repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The child's whole program, kept here rather than in a fixture file so the item
// stays inside the two files it owns. It imports js/bred.mjs, installs the
// smallest set of globals the initialiser reaches for (a fake tron, a fake
// document, and the `bred._shared` slot js/bred.mjs creates in a real window),
// and calls exactly the entry point bred-new-window.html loads.
script = `
  import * as Bred from ${ JSON.stringify(join(repoRoot, 'js', 'bred.mjs')) }

  globalThis.document = { dispatchEvent: () => {},
                          addEventListener: () => {},
                          querySelector: () => 0,
                          adoptedStyleSheets: [],
                          documentElement: { style: {},
                                             classList: { add: () => {},
                                                          remove: () => {},
                                                          contains: () => 0 } } }
  globalThis.Element = class Element {}
  globalThis.HTMLDocument = class HTMLDocument {}
  globalThis.CustomEvent = class CustomEvent {}
  globalThis.window = globalThis
  globalThis.bred = { _shared: () => ({}) }

  // A tron that answers every call. Opt.load is a Tron.cmd that hands back a
  // payload, and \`globalThis.tron.cmd\` must be a promise of a channel.
  globalThis.tron = { cmd: () => Promise.resolve('/ch'),
                      cmd1: (name, args, cb) => setTimeout(() => cb(0, { data: {} }), 0),
                      send: () => {},
                      on: () => () => {},
                      receive: () => {},
                      acmd: async () => ({}) }

  try {
    Bred.initNewWindow()
  }
  catch (e) {
    console.log('threw:' + e.message)
    process.exit(0)
  }

  // Opt.load defers its callback, so the rest of the initialiser runs a tick
  // later; \`opt.load\` is the first Timing.start under it, which is the call
  // that threw before the fix.
  setTimeout(() => console.log('ok:new window started'), 50)
`

// Run the child and return its last marker line. The child also prints Timing's
// own "timing: <label>: <n>ms" line, so the marker is searched for rather than
// the whole output compared. Anything that escapes the initialiser is reported
// as `threw:<msg>`, because an exception thrown from inside the Opt.load
// callback would otherwise be an uncaught exception with a stack and nothing to
// assert on.
function runEntry
() {
  let res, markers

  res = spawnSync(process.execPath, [ '--input-type=module', '-e', script ],
                  { cwd: repoRoot, encoding: 'utf8', timeout: 60000 })
  markers = (res.stdout || '').split('\n').filter(l => l.startsWith('ok:') || l.startsWith('threw:'))
  return { status: res.status,
           marker: markers.length ? markers[markers.length - 1] : '',
           out: (res.stdout || '').trim(),
           err: (res.stderr || '').trim() }
}

test('initNewWindow', 'starts a new window without throwing',
     () => {
       let res

       res = runEntry()
       equal(res.status, 0, res.err)
       equal(res.marker.startsWith('ok:new window started'), true,
             'the initialiser returned instead of throwing: ' + res.out)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
