import { deepEqual, equal } from 'node:assert/strict'

import * as Loc from '../js/loc.mjs'
import * as Mess from '../js/mess.mjs'
import * as Style from '../js/style.mjs'

// The message log is what the user reads when something goes wrong, so loading
// a stylesheet at startup must add nothing to it. `d()` is not silent: it
// pushes a 'debug' message that js/about.mjs draws like any other. js/style.mjs's
// initCss1 wrote 'initCss1: <file>' before the import and '...: done' after it,
// so the 20 stylesheets js/bred.mjs loads put 40 debug lines in the log at
// every start (an extension's css adds two more). A load that fails is already
// reported through the `yell` callback, so the pair is instrument debris.
//
// The same shape as the lsp, view, ed, dir, shell, prompt, buf and wode logs
// (ch151-ch175).

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function wait
(ms) {
  return new Promise(r => setTimeout(r, ms))
}

// The STYLE debug messages added since `before`, as text.
function styleDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug' && String(m.file).endsWith('js/style.mjs'))
    .map(m => m.text)
}

tests = {}

test('log', 'loading a stylesheet writes no STYLE debug line',
     () => {
       let before, debris

       before = Mess.messages().length
       Style.initCss1('/tmp/style-log.css', () => {})
       debris = styleDebris(before)
       deepEqual(debris, [])
     })

test('log', 'the startup stylesheets write no STYLE debug line',
     async () => {
       let before, debris, saved

       saved = Loc.appDir()
       Loc.appDirSet('/tmp/style-log-app')
       before = Mess.messages().length
       Style.initCss(() => {})
       debris = styleDebris(before)
       Loc.appDirSet(saved)
       deepEqual(debris, [])
     })

// The failure path is the one thing the removed lines were near, so it must
// still report: a stylesheet that cannot be read is a `yell` naming it, which
// is what `initCss`'s caller passes.
test('log', 'a stylesheet that cannot be loaded is still reported',
     async () => {
       let deadline, yells

       yells = []
       Style.initCss1('/tmp/style-log.css', msg => yells.push(msg))
       deadline = Date.now() + 2000
       while ((yells.length == 0) && (Date.now() < deadline))
         await wait(10)
       equal(yells.length, 1, 'the failure is reported once')
       equal(yells[0].includes('Failed to load /tmp/style-log.css'), true, yells[0])
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
