import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import Url from 'node:url'

// A module under js/ that nothing names is dead code. The rule is one sentence:
// **a js/*.mjs module must be named by something that loads it** -- a relative
// import from js/, ext/, bin/ or test/, a script tag in one of the entry HTML
// files, or package.json's `main`.
//
// It matters because the failure is silent in both directions: nothing warns
// that a module never runs, and a module whose own imports have rotted does not
// fail until something reaches it. `js/step.mjs` was a stale copy left behind
// when the step extension moved to `ext/step/` -- it still built a `<webview>`
// from `step.html` and `preload.js` in the app root, neither of which exists any
// more -- and `js/worker.mjs` imported '../lib/ace-linters/service-manager'
// without an extension, which is ERR_MODULE_NOT_FOUND if anything loads it. Both
// were dead and both were deleted; this keeps the next one from sitting there.
//
// The rule is deliberately narrow. A `'js/name.mjs'` string literal is not a
// loader: bin/core-measure.mjs lists thirteen modules to measure and the loop's
// tests name files as fixtures, so reading those as loaders would report a dead
// module as live -- the count is the last thing to trust.

let entryHtml

entryHtml = [ 'bred.html', 'bred-new-window.html' ]

function walk
(dir, out) {
  if (Fs.existsSync(dir) == 0)
    return
  Fs.readdirSync(dir).forEach(name => {
                                let p

                                p = Path.join(dir, name)
                                if (Fs.statSync(p).isDirectory()) {
                                  if ([ 'lib', 'node_modules', 'init' ].includes(name) || name.startsWith('.'))
                                    return
                                  walk(p, out)
                                  return
                                }
                                if (name.endsWith('.mjs') || name.endsWith('.js') || name.endsWith('.json'))
                                  out.push(p)
                              })
}

// Every js module, as a repository relative path.
function collect
(root) {
  let dir, modules

  dir = Path.join(root, 'js')
  if (Fs.existsSync(dir) == 0)
    return []
  modules = Fs.readdirSync(dir).filter(n => n.endsWith('.mjs')).sort()
  return modules.map(n => 'js/' + n)
}

// Every file the check reads looking for names. The tests are included because a
// module only a test imports still runs; bin/ because a tool may load one.
function sources
(root) {
  let out, dirs

  out = []
  dirs = [ 'js', 'ext', 'bin', 'test' ]
  dirs.forEach(d => walk(Path.join(root, d), out))
  entryHtml.forEach(h => {
                      let p

                      p = Path.join(root, h)
                      if (Fs.existsSync(p))
                        out.push(p)
                    })
  if (Fs.existsSync(Path.join(root, 'package.json')))
    out.push(Path.join(root, 'package.json'))
  return out
}

// One file's contribution: the modules it imports by a relative spec, the
// modules its <script src> names, and -- for package.json alone -- its `main`,
// which Electron loads.
function addNames
(root, named, file) {
  let known, text, rel

  function add
  (name) {
    if (known.has(name))
      named.add(name)
  }

  known = new Set(collect(root))

  try {
    text = Fs.readFileSync(file, 'utf8')
  }
  catch {
    return
  }
  rel = Path.relative(root, file).split(Path.sep).join('/')
  // from './x.mjs' / import('./x.mjs')
  {
    let m, re

    re = /(?:from\s+|import\s*\(\s*)["'](\.[^"']+)["']/g
    while ((m = re.exec(text)))
      add(Path.posix.normalize(Path.posix.join(Path.posix.dirname(rel), m[ 1 ])))
  }
  // An HTML script tag: <script src="./js/name.mjs">.
  {
    let m, re

    re = /src=["'](?:\.\/)?(js\/[^"']+\.mjs)["']/g
    while ((m = re.exec(text)))
      add(m[ 1 ])
  }
  // The app's entry point. This is the one place a bare path really is a loader.
  if (rel == 'package.json') {
    let pkg

    try {
      pkg = JSON.parse(text)
    }
    catch {
      return
    }
    if (typeof pkg.main == 'string')
      add(pkg.main)
  }
}

function names
(root, files) {
  let named

  named = new Set()
  files.forEach(f => addNames(root, named, f))
  return named
}

// The offending modules, each with the reason, or [] when the tree is clean.
function orphans
(root) {
  let named

  named = names(root, sources(root))
  return collect(root)
    .filter(f => named.has(f) == 0)
    .map(f => f + ': no import, script tag or `main` names it, so it never runs')
}

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function writeOne
(dir, name, text) {
  let p

  p = Path.join(dir, name)
  Fs.mkdirSync(Path.dirname(p), { recursive: true })
  Fs.writeFileSync(p, text)
}

function scratch
(files) {
  let dir

  dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-orphans-'))
  Object.keys(files).forEach(name => writeOne(dir, name, files[ name ]))
  return dir
}

function checkNames
(files) {
  let dir, errors

  dir = scratch(files)
  try {
    errors = orphans(dir)
  }
  finally {
    Fs.rmSync(dir, { recursive: true, force: true })
  }
  return errors
}

function found
(errors) {
  return errors.map(e => e.split(':')[ 0 ]).sort().join(' ')
}

// The rule: a module is live when something names it. Every way a caller can
// name one is checked, because missing a spelling reports a live module as dead
// -- the same mistake that made an earlier survey of the dispatch surface read
// 12 dead values instead of 0. The naming file lives outside js/ on purpose: a
// js/ file that names another js/ file is itself a module that needs naming.
test('check', 'an imported module is not an orphan',
     () => {
       equal(checkNames({ 'js/a.mjs': '',
                          'test/uses.mjs': "import * as A from '../js/a.mjs'" }).length, 0)
     })

test('check', 'a dynamic import names the module too',
     () => {
       equal(checkNames({ 'js/a.mjs': '',
                          'test/uses.mjs': "import('../js/a.mjs').then(m => m)" }).length, 0)
     })

test('check', 'a script tag names the module too',
     () => {
       equal(checkNames({ 'js/a.mjs': '',
                          'bred.html': '<script src="./js/a.mjs" type="module"></script>' }).length, 0)
     })

test('check', 'package.json main names the app entry point',
     () => {
       equal(checkNames({ 'js/main.mjs': '',
                          'package.json': '{ "main": "js/main.mjs" }' }).length, 0)
     })

// A relative import resolves against the importing file, not the repository
// root: ext/clock/clock.mjs naming ../../js/panel.mjs is a real importer of
// js/panel.mjs, and reading it as '../../js/panel.mjs' from the root is the
// mistake that hides a live module.
test('check', 'a relative import resolves against its own directory',
     () => {
       equal(checkNames({ 'js/panel.mjs': '',
                          'ext/clock/clock.mjs': "import * as P from '../../js/panel.mjs'" }).length, 0)
     })

// The rule's negative half: a bare path string is not a loader. The measure
// engine lists thirteen modules in an array and the loop's tests name files as
// fixtures; reading those as loaders would call a dead module live.
test('check', 'a bare path literal names nothing',
     () => {
       equal(found(checkNames({ 'js/a.mjs': '',
                                'bin/measure.mjs': "let modules = [ 'js/a.mjs' ]\n" })),
             'js/a.mjs')
     })

// And the real break: a module nothing names is dead. This is the shape of both
// rows that motivated the check.
test('check', 'an unnamed module is reported with its reason',
     () => {
       let errors

       errors = checkNames({ 'js/step.mjs': '',
                             'js/worker.mjs': '',
                             'test/uses.mjs': "import * as a from '../js/unrelated.mjs'" })
       equal(found(errors), 'js/step.mjs js/worker.mjs', errors.join('\n'))
       equal(errors[ 0 ].includes('never runs'), true, 'and says why: ' + errors[ 0 ])
     })

// An import of a path that does not resolve names nothing, so it cannot rescue
// the target: the module is still dead, and the point of the row is that its
// import rotted.
test('check', 'an unresolvable import names nothing',
     () => {
       equal(found(checkNames({ 'js/a.mjs': '',
                                'test/uses.mjs': "import * as A from '../js/missing'" })),
             'js/a.mjs')
     })

test('check', 'collect reads the js directory',
     () => {
       let dir, modules

       dir = scratch({ 'js/a.mjs': '', 'js/b.mjs': '', 'js/not-a-module.txt': '' })
       try {
         modules = collect(dir)
       }
       finally {
         Fs.rmSync(dir, { recursive: true, force: true })
       }
       equal(modules.join(' '), 'js/a.mjs js/b.mjs')
     })

// The tree gate. Before this change it reported js/step.mjs and js/worker.mjs,
// which is what the row named; with them gone it reports nothing, so a
// regression that adds a module nobody loads fails here rather than sitting in
// the tree until somebody reads it.
test('tree', 'every js module is named by something that loads it',
     () => {
       let root, errors

       root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
       errors = orphans(root)
       equal(errors.length, 0, errors.join('\n'))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
