// The new-window entry point, run for real.
//
// `js/bred.mjs` has two initialisers: `init()` for the main window and
// `initNewWindow()` for a window opened with `Cmd.add('new window', ...)`.
// `init()` starts by calling `Timing.init()`; `initNewWindow()` did not, so its
// first `Timing.start()` -- reached through `Opt.load`, which js/opt.mjs always
// calls -- pushed onto that module's `undefined` `phases` array and threw out of
// the initialiser. A new window therefore never started.
//
// The second pin is the same shape: `init()` installs `globalThis.onerror` in
// its `Opt.load` callback and `initNewWindow()` did not, so an uncaught error in
// a second window went to DevTools and never to that window's message log. The
// two entry points install the same handlers, and a pin on `initNewWindow`
// alone is what catches the next one that only `init` gets.
//
// The third pin is that same divergence again: `init()` also installs
// `document.onvisibilitychange`, the handler that saves the frame sizes and the
// positions of the buffers when a window is hidden. It is per document, so the
// second window never saved its layout or its positions.
//
// The pin runs in a child process rather than in-process because `js/bred.mjs`
// registers modes, commands and options at import time: loading it into the
// suite's one process would leave that state behind for every other file. A
// child also tests the case a user actually gets, a cold start.

import { equal } from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

let tests, repoRoot, script, entry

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

  // A tron that answers \`profile.load\` and nothing else. \`Opt.load\` is a
  // \`Tron.cmd\`: it asks for a channel with \`cmd\` and reads the reply through
  // \`receive\`, so letting that reply through is what runs the initialiser's
  // deferred body. It used to be a no-op, which left the callback unrun and the
  // pin able to see only the synchronous half. Every other channel stays
  // unanswered, so the body stops when \`start0\` asks for the paths -- at the
  // handlers this pin is about.
  globalThis.tron = { cmd: name => (name == 'profile.load')
                                 ? Promise.resolve('/ch')
                                 : new Promise(() => {}),
                      send: () => {},
                      on: () => () => {},
                      receive: (ch, cb) => setTimeout(() => cb({ data: {} }), 0),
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
  // that threw before the fix. The marker also carries what the initialiser
  // installed, so one child answers all three pins below.
  setTimeout(() => console.log('ok:new window started onerror:' + typeof globalThis.onerror
                               + ' visibility:' + typeof globalThis.document.onvisibilitychange), 50)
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

  // One child serves both pins: it is a cold start, so a second spawn would
  // only pay the same import cost again.
  if (entry)
    return entry
  res = spawnSync(process.execPath, [ '--input-type=module', '-e', script ],
                  { cwd: repoRoot, encoding: 'utf8', timeout: 60000 })
  markers = (res.stdout || '').split('\n').filter(l => l.startsWith('ok:') || l.startsWith('threw:'))
  entry = { status: res.status,
            marker: markers.length ? markers[markers.length - 1] : '',
            out: (res.stdout || '').trim(),
            err: (res.stderr || '').trim() }
  return entry
}

test('initNewWindow', 'starts a new window without throwing',
     () => {
       let res

       res = runEntry()
       equal(res.status, 0, res.err)
       equal(res.marker.startsWith('ok:new window started'), true,
             'the initialiser returned instead of throwing: ' + res.out)
     })

// `init()` installs `globalThis.onerror` in its Opt.load callback, and that
// handler is what sends an uncaught renderer error to Mess.trace/Mess.yell.
// `initNewWindow()` is a separate entry point with its own document, so a
// window that starts through it was silent: the same throw that reaches the
// first window's Messages buffer went only to DevTools in the second.
test('initNewWindow', 'installs the renderer error handler',
     () => {
       let res

       res = runEntry()
       equal(res.status, 0, res.err)
       equal(res.marker.includes('onerror:function'), true,
             'a new window routes uncaught renderer errors to its message log: ' + res.out)
     })

// `init()` also installs `document.onvisibilitychange`, the handler that saves
// the frame sizes and the positions of the buffers when a window is hidden --
// the closest thing a renderer gets to a close. It is a per-document handler,
// and the second entry point did not install it, so a window opened with `new
// window` never saved its layout or its positions.
test('initNewWindow', 'installs the visibility handler that saves layout',
     () => {
       let res

       res = runEntry()
       equal(res.status, 0, res.err)
       equal(res.marker.endsWith('visibility:function'), true,
             'a new window saves its frame layout and buffer positions when hidden: ' + res.out)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
