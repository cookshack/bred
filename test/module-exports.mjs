import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'

// A module's exports are its surface, and a surface nothing outside can reach is
// dead code that reads as a live feature.
//
// This is the same rule test/{buf,frame,menu,opt,panel,subagent,tab}-exports.mjs
// already pin for their own modules -- **every export of the module must be
// named by a `<alias>.<name>` use outside it** -- applied to the two files that
// had no such test, js/vc.mjs and js/ed.mjs. Both are large and both write
// `export` on helpers they only ever call from their own `init`.
//
// js/about.mjs (ch347) was the next one the same rule found: `initDescribeKey`
// and `initDescribeCmd` build the C-h k and C-h c pages and are called only from
// `init` (about.mjs's `initLangs`, `initDescribeWord` and `init` are the names
// the tree does reach). Two of its four exports said "reach in" and nothing did,
// so both lost the word; the module is in `modules` below so the next one is
// caught rather than measured by hand.
//
// js/dir-ops.mjs (ch348) declared three the same way: `edit` and
// `editIfSupported` open the file under the cursor (or hand it to the desktop)
// and `touch` stamps it, and each is registered with `Cmd.add` from the module's
// own `init`, which is the only caller. The tree reaches six other names on the
// module -- `init` from js/dir.mjs, and `chmod`, `copy`, `rename`, `del` and
// `link` from both js/dir.mjs and the pane tests -- so these three were the only
// ones whose `export` said "reach in" while nothing did.
//
// js/Em.mjs, js/cut.mjs and js/mode.mjs (ch350) had one each, and are the same
// shape once more. `Em.reset` is called twice inside js/Em.mjs -- from `init`,
// which starts from an empty map, and from `handle`, where a run command that
// answered the event clears the pending sequence -- and no `Em.reset` exists in
// js/, ext/, bin/ or test/. `Cut.shared` is how every function in js/cut.mjs
// reaches the ring (`shared().ring`), through `Win.shared().cut`, and no
// `Cut.shared` exists anywhere; the module's other four names (`init` from
// js/bred.mjs, and `add`, `nth`, `roll` from the editor, the tree and the cuts
// test) are all reachable. `Mode.checkKey` refuses a key that is not a non-empty
// string and is called once, from `Mode.add`, where the caller can still see
// what it passed; no `Mode.checkKey` exists, while the module's other nine names
// are read off `Mode`.
//
// They are the three the scan proposed that also survive a bare-word check
// outside their module, which is why the list holds them and not, say,
// `WodeView.voffFocus`: that one is live through js/wode-view.mjs's own `init`,
// which the wode test pins.
//
// js/ext.mjs (ch360) declared one the same way -- `unload` -- and this file's
// own header had said it was "live as `Ext.unload` in the extension tests",
// which was the thing to check rather than assume. It was not: the extension
// tests name `Ext.load`, `Ext.init`, `Ext.get` and `Ext.remove` the mode, and a
// grep for `Ext.unload` found only comments. Both callers are the module's own
// (`onFail`, undoing a failed `init`, and the 'remove extension' command), so it
// lost the word and joined the list. That is why js/ext.mjs is in `modules`
// below: a header sentence is not a reader.
//
// js/shell.mjs (ch342) declared seven the same way: `divW` and `nextCh` are
// called from `shell1` and `runToString`, `rerun` from the two "Rerun command?"
// confirms, `initJs` and `initShell` from `init`, and `reErr`/`reFile` from
// `initCompile` -- all inside the module, and no `Shell.<name>` anywhere in the
// tree reads one. Seven of its fourteen exports said "reach in" and nothing did.
// `initJs`/`initShell` are also why a module's own `init` is not evidence: `init`
// calls them, and `init` is reached from js/bred.mjs, so a reader that followed
// calls instead of names would call them live.

// js/vc.mjs declared four: `initStash`, `initHub`, `initCommit` and `initEqual`
// are each called from `Vc.init`'s own body and from nowhere in the tree -- no
// `Vc.initStash`, no `Vc[ 'initStash' ]`. They are pieces of `init`, not part of
// Vc's surface, and the `export` says a caller may reach in and run one on its
// own, which no caller does.
//
// js/ed.mjs declared two: `emRevert` is read by `Prompt.demand` and assigned by
// `Ed.init`, both inside ed.mjs, and `addCTags` is called by `initCTags` in the
// same file. `viewReopen`, by contrast, is exported on purpose: `js/browse.mjs`
// and `js/wode.mjs` name it through their own `viewReopen` functions, and
// `js/mode.mjs` reads it off a mode.
//
// js/bred.mjs (ch346) declared four: `initTest` and `initRecent` are called from
// `start2`, `initShared` from `init` and `initNewWindow`, and `perf` from the
// 'show performance' command's own body -- all inside the module, and no
// `Bred.<name>` in the tree reads one. `perf` is also the shape that makes the
// call-following reader wrong a third way: it is put on `window.bred` for the
// init.js wrapper, but that assignment is `window.bred.perf = perf`, which is
// the property, not the export.

// js/man-char.mjs and js/opt-util.mjs (mh11) declared one each. `charByNumber`
// is the code-point half of the char table: `charNumber`, `charOfBracket` and
// `charDecimal` call it from inside man-char.mjs, and js/man-parse.mjs reaches
// the table only through `charOf`, `charOfBracket` and `charNumber`, so no
// `Char.charByNumber` exists; the fix drops the word and leaves the function and
// its callers as they were. `d` was not a function anyone could call: its whole
// body was `d = console.log` inside `if (0)`, an instrument left behind when the
// opt helpers were split out of js/opt.mjs, and no `OptUtil.d` was ever written.
// With the `export` gone the linter sees that too -- `'d' is assigned a value but
// never used` -- so the fix deletes it rather than quietly unexporting it. Both
// modules are imported only as `import * as`, so neither name was reachable
// through a named import either.
//
// js/theme-solarized.js (ch352) is the one this rule could not see, and that is
// the finding: the population was named by suffix -- `name.endsWith('.mjs')` --
// and this module is `.js`. It is an ES module all the same (`export let
// sharedClrs, filters`, and `export function toHex`/`init`), imported as
// `import * as Theme` by the two solarized themes, and its `toX` is a helper the
// module's own `toHex` calls twice and nothing outside names: `git grep -n 'toX'`
// finds the definition, the two calls beside it, and a parameter of that name in
// test/frame.mjs. Four of its five names are live, so this is not a dead module,
// just a dead export the rule's own suffix filter hid. The walk now takes `.js`
// as well, and the unit below plants that the population can see one.

// The population is js/, ext/, bin/ *and* test/. That is deliberately looser
// than the rule ch331 gave test/buf-exports.mjs, ch333 gave test/opt-exports.mjs
// and ch335 gave test/subagent-exports.mjs, which drop test/ so that a test
// naming an export cannot excuse that export from ever having a caller. It has
// to be, for these two modules: `Vc.ensureMainUpToDate` is a real testing seam,
// unit-tested with a fake repo in test/vc-main-up-to-date.mjs because the end to
// end path needs git and a pull, and it is the same shape as
// js/scrollbar.mjs's `thumbFor` and js/prompt-file.mjs's `completionText` --
// pure logic exported so a test can drive it. Dropping test/ would make this
// file demand that seam be deleted, which is not the defect it is looking for.
//
// What it still catches is the case those six have: a name that is written as
// an export and then named *nowhere at all* outside its own file -- not in the
// app, and not in any test. That is a surface with no reader on either side.
//
// The test reads the tree's source rather than importing the modules. js/ed.mjs
// imports a CodeMirror backend and js/vc.mjs drives git through Tron, so
// importing either reaches the app; and the comparison is the one the importer
// makes anyway, because the only spellings the tree uses are `import * as Ed`
// and `import * as Vc`, with a literal member name after the dot.

// bin/loop-subagent.mjs (th49) is the rig's own spawner and the first `bin/`
// module in this list. The walk has always included bin/, but the list is hand
// written, so the loop's tooling had never been through the rule. Five of its
// eight exports were named only by the file itself: `childPrefix` by the two
// `session.prompt` calls that concatenate it, `authHeaders` by `client`,
// `parent` by `start` and `spawn`, `modelRef` by `spec`, and `watch` by `spawn`.
// All five are real functions the module needs, so the fix is the `export` word
// and the functions stay -- the shape ch342-ch353 fixed in js/, one directory
// over. The three that remain are the surface the rig really calls: `spawn` from
// bin/loop-prompt.mjs, bin/loop-child.mjs and test/loop-subagent.mjs, `start`
// from bin/loop-run.mjs, and `client` from bin/loop-prompt.mjs.
//
// bin/loop-stamp.mjs and bin/oc-conformance.mjs (th51) are the next two the same
// rule found, and they lose seven names between them. `stampFile` and `headFile`
// are the two paths `state` reads and `state` is their only caller, so no
// `Stamp.stampFile` exists. `valid` refuses a record that is not an object,
// `empty` is the zero record `classify` starts from, `merge` folds one file's
// counts into the run's, and `makeTranslator` is the default translator `cli`
// hands to `classify` -- the conformance test builds its own translator, which
// is why the module's own default has no reader; `cli` in turn is the tool's
// entry, called by the `import.meta.url` guard at the foot of the file and
// named by nothing outside it. All seven are real functions the module needs,
// so the fix is the `export` word and the functions stay: the shape
// ch342-ch353 fixed in js/ and th49 fixed one directory over.

let root, modules, tests

tests = {}

root = Path.resolve(Path.dirname(new URL(import.meta.url).pathname), '..')

// The modules this file pins, with the alias the tree imports each under.
modules = [ { file: Path.join('js', 'vc.mjs'), alias: 'Vc' },
            { file: Path.join('js', 'ed.mjs'), alias: 'Ed' },
            { file: Path.join('js', 'shell.mjs'), alias: 'Shell' },
            { file: Path.join('js', 'about.mjs'), alias: 'About' },
            { file: Path.join('js', 'bred.mjs'), alias: 'Bred' },
            { file: Path.join('js', 'dir-ops.mjs'), alias: 'DirOps' },
            { file: Path.join('js', 'man-char.mjs'), alias: 'Char' },
            { file: Path.join('js', 'opt-util.mjs'), alias: 'OptUtil' },
            { file: Path.join('js', 'Em.mjs'), alias: 'Em' },
            { file: Path.join('js', 'scroll.mjs'), alias: 'Scroll' },
            { file: Path.join('js', 'cut.mjs'), alias: 'Cut' },
            { file: Path.join('js', 'mode.mjs'), alias: 'Mode' },
            { file: Path.join('js', 'ext.mjs'), alias: 'Ext' },
            // ch352: a `.js` ES module, not `.mjs`. The walk named this rule's
            // population by suffix, so every `.js` module was outside it -- and
            // `toX` here was exported with no caller for exactly that reason,
            // invisible to a rule that had been reporting the `.mjs` modules
            // clean since ch342.
            { file: Path.join('js', 'theme-solarized.js'), alias: 'Theme' },
            // th49: the rig's own spawner, and the first `bin/` module in this
            // list. The walk has always included bin/, but the list is hand
            // written, so the loop's tooling sat outside the rule.
            { file: Path.join('bin', 'loop-subagent.mjs'), alias: 'Child' },
            // th51: the rig's stamp and the conformance tool, the two `bin/`
            // modules this rule had still left outside its hand-written list.
            { file: Path.join('bin', 'loop-stamp.mjs'), alias: 'Stamp' },
            { file: Path.join('bin', 'oc-conformance.mjs'), alias: 'Conf' } ]

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The code the app runs, plus test/. test/ is in here for the reason the header
// gives: a testing seam exported on purpose is read by its unit test, and this
// rule is about an export read by nobody anywhere.
function files
() {
  let out

  out = []
  ;[ 'js', 'ext', 'bin', 'test' ].forEach(dir => walk(Path.join(root, dir), out))
  return out.map(f => Path.relative(root, f)).sort()
}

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
                                // A `.js` file is an ES module here too:
                                // js/theme-solarized.js writes `export let ...`,
                                // and the suffix was how this rule named its
                                // population. Taking only `.mjs` left that whole
                                // module unread.
                                if (name.endsWith('.mjs') || name.endsWith('.js'))
                                  out.push(p)
                              })
}

// Comments are masked so a commented-out use is not read as a live one.
// Offsets are preserved, so nothing shifts.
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

// The names a module exports, from both spellings the tree uses: a declaration
// under an `export` line, and an `export { a, b as c }` list. The second is not
// decoration -- js/ed.mjs re-exports its whole backend surface that way, and a
// reader that only knew the first form enumerated none of it, so this rule
// answered "clean" for a module that had three dead names in the block it could
// not see. test/menu-exports.mjs and test/opt-exports.mjs already read both,
// which is why Menu and Opt looked clean under the same rule.
function exportsOf
(text) {
  let out, m, re

  out = []
  text = uncommented(text)
  re = /export\s*\n(async\s+)?(function|let|const|var|class)\s+([A-Za-z_$][\w$]*)/g
  while ((m = re.exec(text)))
    out.push(m[ 3 ])
  re = /export\s*\{([^}]*)\}/g
  while ((m = re.exec(text)))
    m[ 1 ].split(',').forEach(part => {
                                let bits

                                bits = part.trim().split(/\s+as\s+/)
                                if (bits[ 0 ].trim().length)
                                  out.push(bits[ bits.length - 1 ].trim())
                              })
  return out.filter(n => /^[A-Za-z_$][\w$]*$/.test(n))
}

// Every `<alias>.<name>` use in the tree the app runs, except inside the module
// itself. The alias is the one the tree imports the module under, so a member
// reached through a second name (`Bred` for ed.mjs, say) would be missed; the
// tree has exactly one alias for each of these two today, and this list is where
// a second would have to be added.
//
// The walk and the uncommented text of every file are cached, because this runs
// once per module -- thirteen of them -- and reading 176 files sixteen times is
// what pushed the case past mocha's 2s default when bin/loop-subagent.mjs joined
// the list (th49). The tree is not written during a test run, so a cache for the
// life of the process is sound; `corpus()` is the whole of it.
let corpusCache

function corpus
() {
  if (corpusCache == undefined) {
    corpusCache = new Map()
    files().forEach(file => {
                      corpusCache.set(file,
                                      uncommented(Fs.readFileSync(Path.join(root, file), 'utf8')))
                    })
  }
  return corpusCache
}

function uses
(alias, self) {
  let out

  out = new Set()
  corpus().forEach((text, file) => {
                     if (file == self)
                       return
                     for (let m of text.matchAll(new RegExp('\\b' + alias + '\\.([A-Za-z_$][\\w$]*)', 'g')))
                       out.add(m[ 1 ])
                   })
  return out
}

// The exports nothing outside the module names.
function unused
(spec) {
  let used

  used = uses(spec.alias, spec.file)
  return exportsOf(Fs.readFileSync(Path.join(root, spec.file), 'utf8'))
    .filter(name => used.has(name) == 0)
    .sort()
}

// The scan has to see both sides, or "clean" means nothing: `init` is reached
// from js/bred.mjs, and `ensureMainUpToDate` from its unit test, and the reader
// must not mistake an export for used just because it is written in the module.
function scanSeesTheTree
() {
  let used

  used = uses('Vc', Path.join('js', 'vc.mjs'))
  equal(exportsOf('export\nfunction init\n() {}\nexport\nlet name\n').includes('init'), true, 'an export is read')
  equal(used.has('init'), true, 'the callers are read')
  equal(used.has('ensureMainUpToDate'), true, 'the seam its unit test names is read')
}

test('module exports', 'the scan reads exports and their uses', scanSeesTheTree)

function eachModuleIsUsed
() {
  modules.forEach(spec => {
                    let bad

                    bad = unused(spec)
                    equal(bad.length, 0,
                          'every export of ' + spec.file + ' is named by a `' + spec.alias + '.<name>` use ' +
                          'outside it; these are dead, so nothing can run them: ' + bad.join(', '))
                  })
}

test('module exports', 'every export of the modules above has a caller', eachModuleIsUsed)

// A planted copy of the defect is caught and named, so this rule is shown to be
// able to fail rather than only ever passing.
function plantedIsCaught
() {
  let bad, names

  names = exportsOf('export\nfunction initStash\n() {}\nexport\nfunction initHub\n() {}\nexport\nfunction init\n() {}')
  bad = names.filter(name => [ 'init' ].includes(name) == 0)
  equal(bad.length, 2, 'the exports nothing names are caught')
  equal(bad.join(','), 'initStash,initHub', 'the exports this rule was written for')
}

test('module exports', 'a planted unused export is caught', plantedIsCaught)

// The second spelling, planted and named: a block export is a name the module
// offers, and a reader that skips the block reports a module clean while it
// offers names nobody can reach. This is the shape js/ed.mjs had.
function plantedBlockIsCaught
() {
  let bad, names

  names = exportsOf('function local\n() {}\nexport { local as offered, other }\nexport { init }')
  bad = names.filter(name => [ 'init' ].includes(name) == 0)
  equal(names.includes('offered'), true, 'a renamed block entry is read under its exported name')
  equal(bad.length, 2, 'the block entries nothing names are caught')
  equal(bad.sort().join(','), 'offered,other', 'the names the block exports')
}

test('module exports', 'a planted block export is caught', plantedBlockIsCaught)

// The population is named by suffix, and `.mjs` is not the only ES module
// suffix in the tree. A walk that took only `.mjs` left js/theme-solarized.js
// -- and the dead `toX` in it -- outside the rule entirely, so this pins that
// the population can see one.
function populationIncludesJs
() {
  let names

  names = files()
  equal(names.includes(Path.join('js', 'theme-solarized.js')), true,
        'a .js ES module is in the population the rule reads')
  equal(names.includes(Path.join('js', 'vc.mjs')), true, 'so is an .mjs one')
}

test('module exports', 'the population reads .js modules, not only .mjs', populationIncludesJs)

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
