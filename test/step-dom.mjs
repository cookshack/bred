import { equal } from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

import * as Cmd from '../js/cmd.mjs'
import * as Css from '../js/css.mjs'
import * as Em from '../js/Em.mjs'
import * as Frame from '../js/frame.mjs'
import * as Mess from '../js/mess.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Step from '../ext/step/step.mjs'
import { setupPanes, waitFor } from './pane-helpers.mjs'

// `Dom` means the whole document: ext/step/step.mjs registers it with
// `Buf.add('Dom', 'Dom', divW(), p.dir)` and no `vars`, and its `viewInit` is
// written for the `Dom Right` path, where `vars('dom').id` names the node to
// open on the way down. `Buf.vars(key)` answers a fresh `{}` for a key nobody
// set, so `id` is undefined and `id.split('.')` threw a TypeError out of
// View.make -- the command did not draw a tree, it threw. `Dom Right` reached
// the same throw when the click found no element, because `domRight(undefined)`
// leaves the id undefined too.
//
// The rule the test pins: a `viewInit` that reads a var has to render for the
// caller that does not set it, and the answer here is the whole tree with
// nothing expanded.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// The Dom view draws its rows from `document.documentElement`, so it needs the
// document the harness installed and nothing else.
function drawnRows
(p) {
  return p.buf.views[0]?.ele?.querySelectorAll('.dom-el')?.length || 0
}

test('dom', 'the Dom command draws the tree instead of throwing',
     async () => {
       let p, rows

       setupPanes()
       Step.init()

       Cmd.run('Dom')
       await waitFor(() => Pane.current()?.buf?.mode?.key == 'dom', 2000)

       p = Pane.current()
       rows = drawnRows(p)
       equal(rows > 0, true,
             'the Dom view drew ' + rows + ' rows')
     })

test('dom', 'a Dom buffer with no id var renders the whole tree collapsed',
     async () => {
       let p

       setupPanes()
       Step.init()

       Cmd.run('Dom')
       await waitFor(() => Pane.current()?.buf?.mode?.key == 'dom', 2000)

       p = Pane.current()
       // no id means nothing is expanded on the way down, so no row can be
       // marked active and no child list is open
       equal(p.buf.views[0].ele.querySelectorAll('.dom-active').length, 0,
             'an id-less Dom view expands no node')
     })

// The defect: `Enter` in a Dom buffer is bound to `expand`, which is the click
// handler that `data-run="expand"` calls on a row's `.dom-el-pm` cell. A
// keydown's target is the focused pane, which carries no `data-id`, so
// `expand()` tossed 'Missing id' out of `Em.handle` and the whole key did
// nothing but leave a yell and a backtrace in the user's Messages log.
//
// The rule the test pins: a key binding has to run a command that works from
// the keyboard, where the event names no clicked row. `Enter` over a row means
// that row, found the way every other div buffer finds it -- through the point.
test('dom', 'Enter expands the row under the point instead of throwing',
     async () => {
       let p, view, pm, before, threw, enter

       setupPanes()
       Step.init()

       Cmd.run('Dom')
       await waitFor(() => Pane.current()?.buf?.mode?.key == 'dom', 2000)

       p = Pane.current()
       view = p.view
       // the point sits over the first row's plus/minus cell, as it does over
       // the row a wheel or a click has carried the cursor to
       pm = view.ele.querySelector('.dom-el-pm')
       view.point.over = () => pm

       before = Mess.messages().length
       threw = 0
       // a keydown: `we.e` is the event, its target is the focused element
       enter = { mouse: 0,
                 e: { key: 'Enter',
                      target: view.ele,
                      preventDefault
                      () {
                      } },
                 buf: p.buf }
       try {
         Em.handle(enter,
                   view)
       }
       catch (err) {
         threw = 1
         equal(err.message, 'never: Enter threw ' + err.message)
       }

       equal(threw, 0, 'Enter in a Dom buffer threw')
       equal(Mess.messages().slice(before).filter(m => m.type == 'yell').length, 0,
             'Enter wrote a yell to the message log: ' +
             Mess.messages().slice(before).map(m => m.text).join(' | '))
       equal(Mess.messages().slice(before).filter(m => m.text == 'Backtrace:').length, 0,
             'Enter wrote a backtrace to the message log')
       equal(view.ele.querySelectorAll('.dom-el-ch').length > 0, true,
             'Enter expanded no node')
     })

// The Step buffer's webview names its preload script as a path under the app
// directory, and `Loc.appDir()` is the repository root: js/main.mjs passes
// `app.getAppPath()`, and the entry pages live there. A path under it that the
// tree does not have is a `file://` the webview cannot load, and the failure is
// silent in the browser's own way -- the preload script simply does not run, so
// the bridge it installs is absent and every `Tron.*` call in that page answers
// undefined.
//
// ext/step/step.mjs did exactly that: it built `preload.js` from the root, and
// `f41faafb` ("js/ preload") had moved that file to js/preload.js. js/main.mjs
// kept working because it builds the same path with `import.meta.dirname`,
// which is js/, so the move only stranded the copy in this extension.
//
// The rule is one sentence: **a path under `Loc.appDir()` that the code hands
// out as a file must name a file the tree has, or one git ignores** -- `lib/`
// and `TAGS.mjs` are provisioned by `make prep` and present only in a prepared
// checkout, so a rule that demanded them would fail on a bare clone and on the
// merge gate's base copy. The scan is the `Loc.appDir().join('<literal>')`
// spelling the tree uses for these paths; a path built at runtime is not this
// rule's to check.
//
// It runs in this file because the one offender is this extension's own
// `preload.js`, and the row that filed it owns this test.
let repoRoot

repoRoot = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')

function sourceFiles
(dir) {
  let out

  out = []
  if (Fs.existsSync(Path.join(repoRoot, dir)) == 0)
    return out
  walk(Path.join(repoRoot, dir), out)
  return out
}

function walk
(p, out) {
  Fs.readdirSync(p).forEach(name => {
                              let at, stat

                              at = Path.join(p, name)
                              stat = Fs.statSync(at)
                              if (stat.isDirectory()) {
                                // Vendored trees and build output are not this
                                // repository's source, and a node_modules path
                                // is provisioned the same way lib/ is.
                                // `init` is the user's own startup extension: its
                                // module is normally a symlink into a private
                                // checkout, absent here.
                                if ([ 'lib', 'node_modules', 'gen', 'dist', 'coverage', 'verify-land', 'out', 'init' ].includes(name)
                                      || name.startsWith('.'))
                                  return
                                walk(at, out)
                                return
                              }
                              if (name.endsWith('.mjs') || name.endsWith('.js'))
                                out.push(at)
                            })
}

// Comments blanked, strings kept: a commented-out call is not a call, and the
// path this rule reads is a string literal.
function uncommented
(text) {
  let chars, i, mode, quote

  chars = text.split('')
  i = 0
  mode = ''
  quote = ''
  while (i < text.length) {
    let at

    at = text[ i ]
    if (mode == 'line') {
      chars[ i ] = ' '
      if (at == '\n')
        mode = ''
    }
    else if (mode == 'block') {
      chars[ i ] = ' '
      if ((at == '*') && (text[ i + 1 ] == '/')) {
        chars[ i + 1 ] = ' '
        i += 1
        mode = ''
      }
    }
    else if (quote) {
      if (at == '\\')
        i += 1
      else if (at == quote)
        quote = ''
    }
    else if ((at == "'") || (at == '"') || (at == '`'))
      quote = at
    else if ((at == '/') && (text[ i + 1 ] == '/')) {
      chars[ i ] = ' '
      chars[ i + 1 ] = ' '
      i += 1
      mode = 'line'
    }
    else if ((at == '/') && (text[ i + 1 ] == '*')) {
      chars[ i ] = ' '
      chars[ i + 1 ] = ' '
      i += 1
      mode = 'block'
    }
    i += 1
  }
  return chars.join('')
}

// Every `Loc.appDir().join('<rel>')` in the tree's source, as { file, rel }.
function appDirPaths
() {
  let out

  out = []
  for (let file of [ ...sourceFiles('js'), ...sourceFiles('ext') ]) {
    let text, m, re

    text = uncommented(Fs.readFileSync(file, 'utf8'))
    re = /Loc\.appDir\(\s*\)\s*\.\s*join\(\s*'([^']+)'\s*\)/g
    while ((m = re.exec(text)))
      out.push({ file: Path.relative(repoRoot, file), rel: m[ 1 ] })
  }
  return out
}

// Whether the tree provides `rel`: the file is there, or git ignores it because
// `make prep` generates it (`lib/`, `TAGS.mjs`). `git check-ignore` is asked
// rather than a hand-kept list, so a new generated path is covered without this
// test being edited.
function provided
(rel) {
  let res

  if (Fs.existsSync(Path.join(repoRoot, rel)))
    return 1
  res = spawnSync('git', [ 'check-ignore', '-q', rel ], { cwd: repoRoot })
  return res.status == 0 ? 1 : 0
}

test('step', 'a webview preload path names a file the tree has',
     () => {
       let bad, paths

       paths = appDirPaths()
       // The scan has to see the tree, or "clean" means nothing. js/main.mjs's
       // own preload path is built with `import.meta.dirname` and is not this
       // rule's, but js/browse.mjs's webview path is, and it is live.
       equal(paths.some(p => p.rel == 'js/preload-web.js'), true,
             'the scan reads js/browse.mjs\'s webview preload')
       equal(paths.some(p => p.rel == 'ext/step/step.html'), true,
             'and this extension\'s own webview page')
       bad = paths.filter(p => provided(p.rel) == 0)
       equal(bad.length, 0,
             'these appDir paths name no file: ' +
             bad.map(p => p.rel + ' (' + p.file + ')').join(', '))
     })

// A planted path is caught and named, so the rule is shown to be able to fail
// rather than only ever passing on the tree.
test('step', 'a planted appDir path with no file is reported',
     () => {
       let paths

       paths = [ { file: 'ext/x/x.mjs', rel: 'no-such-file.js' } ]
       equal(paths.filter(p => provided(p.rel) == 0).length, 1,
             'a path the tree does not have is an offender')
     })

// A Dom row is one flat `.dom-el-line` of sibling cells: the plus/minus
// (`expand`), the tag name (`select`), the class text and the attributes. Only
// the tag name carried the selection command, so a click on the class or an
// attribute cell ran nothing and the row never opened its CSS rules. Every cell
// of a row is the same target, and `select` must find the row's pm cell from the
// row it was clicked in, not from `previousElementSibling` (which names the
// name cell only).
async function openDomWithProbe
() {
  let panes, p, tab, frames, probe

  panes = setupPanes()
  Step.init()
  probe = globalThis.document.createElement('div')
  probe.id = 'probe-row'
  probe.className = 'probe-class'
  probe.textContent = 'probe'
  globalThis.document.documentElement.appendChild(probe)

  Cmd.run('Dom')
  await waitFor(() => Pane.current()?.buf?.mode?.key == 'dom', 2000)
  p = Pane.current()
  // `select` opens the CSS Rules buffer in the far-right frame, which the
  // single-frame harness tab does not have.
  tab = panes.frame.tab
  frames = [ Frame.add(tab, { width: 25 }),
             Frame.add(tab, { width: 25 }),
             Frame.add(tab, { width: 25 }) ]
  tab.frameRight = frames[ 0 ]
  tab.framesRight = frames
  p.focus()
  return p
}

// `select` asks the step webview for matched styles; the harness has no
// webview, so let that request stay unanswered rather than toss on an empty
// reply.
function quietStepSend
(cb) {
  let saved

  saved = globalThis.tron.cmd
  globalThis.tron.cmd = (name, args) => (name == 'step.send')
    ? new Promise(() => {})
    : saved(name, args)
  try {
    cb()
  }
  finally {
    globalThis.tron.cmd = saved
  }
}

function clickCell
(cell, p) {
  Em.handle({ mouse: 1,
              name: 'click',
              e: { button: 0, clientX: 1, clientY: 1, target: cell },
              buf: p.buf },
            p.view)
}

test('dom', 'a click on a Dom row\'s class cell selects the row',
     async () => {
       let p, row, cell

       p = await openDomWithProbe()
       row = [ ...p.view.ele.querySelectorAll('.dom-el') ]
         .find(el => el.querySelector('.dom-el-css')?.innerText.trim() == 'probe-class')
       equal(row == undefined, false, 'the probe row was drawn')
       cell = row.querySelector('.dom-el-css')
       quietStepSend(() => clickCell(cell, p))
       equal(Css.has(row, 'dom-active'), true,
             'the clicked class cell selected its row')
     })

test('dom', 'a click on a Dom row\'s attribute value selects the row',
     async () => {
       let p, row, cell

       p = await openDomWithProbe()
       row = [ ...p.view.ele.querySelectorAll('.dom-el') ]
         .find(el => el.querySelector('.dom-el-css')?.innerText.trim() == 'probe-class')
       equal(row == undefined, false, 'the probe row was drawn')
       cell = row.querySelector('.dom-el-attr-val')
       equal(cell == undefined, false, 'the probe row drew an attribute value')
       quietStepSend(() => clickCell(cell, p))
       equal(Css.has(row, 'dom-active'), true,
             'the clicked attribute cell selected its row')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
