import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

// An `import * as X` whose every use sits inside an `if (0)` block is a dead
// import, and the block is dead code the zero only marks.
//
// Nothing else in the tree reports it. `npm run check`'s no-unused-vars sees a
// reference -- the one inside the block -- so the import reads as used, and
// the block reads as a decision ("this branch is off for now") that somebody
// may switch back on. Two were live: js/vc.mjs imported `Browse` for a single
// `else if (0) Browse.browse(url)` arm that can never run, because the `if
// (url)` above answers every truthy url and the arm is reached only when url is
// falsy; and ext/core/core.mjs imported `Css` for an `if (0) { ... }` that was
// the whole alternate body of `formatLineNumber`. Both are leftovers of a
// rewrite that only reindented them (464ac4ca), and both keep a module loaded,
// and its whole import graph with it, for a line that never executes.
//
// The rule is one sentence: **an alias introduced by `import * as` is used
// only where the code runs, or the import goes.** The judgement it deliberately
// does not make is *why* a branch is off -- a constant condition other than
// `0`, a feature flag, a `while (1)` guard -- because those are decisions with
// a reason and this rule is only about a branch that cannot ever run.
//
// ch356 found the same shape one level over, and it is the sharper half: a
// **function** declared in a module whose every reference sits in a dead range
// has no caller at all, and the disabled branch is the only thing that stops
// the linter from saying so. Two were live. `ext/core/lang.mjs` defined
// `autocompleteTags` and reached it only through `0 && (autocomplete =
// autocompleteTags)`, the shorthand that disables an assignment without a block
// -- so the ctags completion the module once offered was not merely off, its
// body was unreachable and unread. `js/wode-view.mjs` defined
// `ensureCursorVisible` and called it only under `if (0)`, and that one is
// worse than unused: its body is CodeMirror 5 (`ed.getCursorPosition`,
// `ed.renderer.lineHeight`, `ed.setPosition`) left over from the wode split,
// while the module now builds a CodeMirror 6 `EditorView` -- flipping the zero
// would throw, not scroll.
//
// So the dead ranges cover both spellings, and the same scan answers both
// questions: which namespace imports are left, and which functions are. A
// function with **no** reference anywhere is not this rule's answer -- that is
// what the linter already reports -- and a function named in another file is
// that module's surface, which test/module-exports.mjs owns.
//
// It reads the tree's source rather than importing the modules: js/vc.mjs pulls
// in the whole app, and the answer is about the text anyway, which is the same
// comparison the importer makes.

let root, tests

tests = {}

root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// Comments out, offsets and newlines kept, and strings blanked unless
// `keepStrings`. Two readings of one text are needed and they must agree on
// every offset:
//
// - the imports are read with strings intact, because a specifier is a string
//   (`from './browse.mjs'`) and blanking it leaves nothing to report;
// - the uses are read with strings blanked, because a string is not code: an
//   `if (0)` inside a quoted message is not a branch, and a namespace name
//   inside one is not a use.
function scan
(text, keepStrings) {
  let out, i, stack

  out = ''
  i = 0
  // 'code', 'str' with a quote, 'template' for literal text, 'expr' inside a
  // `${`, which tracks its own braces so the `${` it belongs to is the one it
  // closes. Same scanner as bin/check-namespaces.mjs's `stripStrings`, plus
  // comment removal, because both questions are asked of the same text.
  stack = [ { kind: 'code' } ]
  while (i < text.length) {
    let top, ch, next

    top = stack[ stack.length - 1 ]
    ch = text[ i ]
    next = text[ i + 1 ]
    if ((top.kind == 'str') || (top.kind == 'template')) {
      if (ch == '\\') {
        out += keepStrings ? text.slice(i, i + 2) : '  '
        i += 2
        continue
      }
      if (((top.kind == 'str') && (ch == top.quote)) || ((top.kind == 'template') && (ch == '`'))) {
        stack.pop()
        out += ch
        i += 1
        continue
      }
      if ((top.kind == 'template') && (ch == '$') && (next == '{')) {
        stack.push({ kind: 'expr', depth: 0 })
        out += '${'
        i += 2
        continue
      }
      out += keepStrings ? ch : ('\n'.includes(ch) ? ch : ' ')
      i += 1
      continue
    }
    if (top.kind == 'expr') {
      if (ch == '{') {
        top.depth += 1
        out += ch
        i += 1
        continue
      }
      if (ch == '}') {
        if (top.depth == 0) {
          stack.pop()
          out += ch
          i += 1
          continue
        }
        top.depth -= 1
        out += ch
        i += 1
        continue
      }
    }
    if ((ch == "'") || (ch == '"')) {
      stack.push({ kind: 'str', quote: ch })
      out += ch
      i += 1
      continue
    }
    if (ch == '`') {
      stack.push({ kind: 'template' })
      out += ch
      i += 1
      continue
    }
    if ((ch == '/') && (next == '/')) {
      while ((i < text.length) && (text[ i ] == '\n') == 0) {
        out += ' '
        i += 1
      }
      continue
    }
    if ((ch == '/') && (next == '*')) {
      out += '  '
      i += 2
      while ((i < text.length) && (((text[ i ] == '*') && (text[ i + 1 ] == '/')) == 0)) {
        out += (text[ i ] == '\n') ? '\n' : ' '
        i += 1
      }
      out += '  '
      i += 2
      continue
    }
    out += ch
    i += 1
  }
  return out
}

// The ranges of `if (0) { ... }`, `else if (0) <one statement>`, and the
// `0 && <expression>` shorthand, as `[ start, end )` offsets into the stripped
// text. A braced body runs to its matching brace; a braceless one is the rest
// of the line, which is how this tree writes the arm that prompted the rule
// (`else if (0)` newline `Browse.browse(url)`) and how ext/core/lang.mjs writes
// its `0 && (autocomplete = autocompleteTags)`.
function deadRanges
(text) {
  let out, m, re

  out = []
  re = /(?:else\s+)?if\s*\(\s*0\s*\)\s*\{/g
  while ((m = re.exec(text))) {
    let depth, j

    j = text.indexOf('{', m.index)
    depth = 0
    while (j < text.length) {
      if (text[ j ] == '{')
        depth += 1
      else if (text[ j ] == '}') {
        depth -= 1
        if (depth == 0)
          break
      }
      j += 1
    }
    out.push([ m.index, j ])
  }
  re = /(?:else\s+)?if\s*\(\s*0\s*\)[ \t]*\n[ \t]*([^\n]*)/g
  while ((m = re.exec(text)))
    out.push([ m.index, m.index + m[ 0 ].length ])
  // `0 && ...` disables a call or an assignment with no block at all. The zero
  // must not be the tail of a longer number or a member name, or `10 && x` and
  // `a.0` would read as dead.
  re = /(?<![A-Za-z0-9_$.])0\s*&&\s*/g
  while ((m = re.exec(text))) {
    let i

    i = m.index + m[ 0 ].length
    while ((i < text.length) && (text[ i ] == '\n' ? 0 : 1))
      i += 1
    out.push([ m.index, i ])
  }
  return out
}

// The namespace imports of one file whose every use lands in a dead range.
export
function deadImports
(text) {
  let stripped, withStrings, ranges, out, m, re

  // The import scan keeps its strings (the specifier is one); the use scan and
  // the dead ranges blank them. Both preserve every offset, so a use found in
  // one is judged against ranges found in the other.
  withStrings = scan(text, 1)
  stripped = scan(text, 0)
  ranges = deadRanges(stripped)
  out = []
  if (ranges.length == 0)
    return out

  re = /import\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s+['"]([^'"]+)['"]/g
  while ((m = re.exec(withStrings))) {
    let alias, uses, i

    alias = m[ 1 ]
    uses = []
    i = m.index + m[ 0 ].length
    // Every use after the import: the alias as a whole word, not a member of
    // something else and not part of a longer name.
    while (i < stripped.length) {
      let use

      use = stripped.indexOf(alias, i)
      if (use < 0)
        break
      i = use + alias.length
      if (wordBefore(stripped, use) == 0 && wordAfter(stripped, use + alias.length) == 0)
        uses.push(use)
    }
    // One use outside a dead range is enough to keep the import: it may be
    // dead too, but that is a question this rule does not answer.
    if ((uses.length > 0) && (uses.every(u => ranges.some(r => (r[ 0 ] <= u) && (u < r[ 1 ]))) == 1))
      out.push({ alias,
                 spec: m[ 2 ],
                 line: stripped.slice(0, uses[ 0 ]).split('\n').length })
  }
  return out
}

function isWordChar
(ch) {
  return /[A-Za-z0-9_$]/.test(ch)
}

function wordBefore
(text, i) {
  return (i > 0) && isWordChar(text[ i - 1 ]) ? 1 : 0
}

function wordAfter
(text, i) {
  return (i < text.length) && isWordChar(text[ i ]) ? 1 : 0
}

// Every mention of `name` in `text` at an offset where it is a whole word, so
// `tags` is not read inside `autocompleteTags` and a prefix is not a use.
function mentions
(text, name) {
  let out, at

  out = []
  at = 0
  while (at < text.length) {
    let i

    i = text.indexOf(name, at)
    if (i < 0)
      break
    at = i + name.length
    if ((wordBefore(text, i) == 0) && (wordAfter(text, i + name.length) == 0))
      out.push(i)
  }
  return out
}

// The functions declared in one file whose every reference -- in any file of
// the surface -- lands in a dead range of its own module.
//
// It reads the same `deadRanges` the import half does, because it is the same
// defect: a name that reads as used while the only use cannot run. What it
// deliberately does not report is a function with no reference anywhere -- the
// linter already names that -- and a function named in another file, which is
// that module's surface and test/module-exports.mjs's question.
//
// `texts` is the whole surface as `Map(path -> stripped text)`, so a call from
// another module counts as live. It answers `{ file, name, line }` for each
// dead one, `line` being where the disabled use is.
export
function deadFunctions
(texts) {
  let out

  out = []
  texts.forEach((text, file) => {
                  let ranges, names, m, re

                  ranges = deadRanges(text)
                  if (ranges.length == 0)
                    return
                  names = new Set()
                  re = /function\s+([A-Za-z_$][\w$]*)\s*\(/g
                  while ((m = re.exec(text)))
                    names.add(m[ 1 ])
                  names.forEach(name => {
                                  let live, dead, deadAt

                                  live = 0
                                  dead = 0
                                  deadAt = 0
                                  texts.forEach((other, otherFile) => {
                                                  mentions(other, name).forEach(at => {
                                                                                  // the declaration is not a use
                                                                                  if ((otherFile == file)
                                                                                                                           && /function\s+$/.test(other.slice(Math.max(0, at - 9), at)))
                                                                                    return
                                                                                  if ((otherFile == file)
                                                                                                                           && ranges.some(r => (at >= r[ 0 ]) && (at < r[ 1 ]))) {
                                                                                    dead += 1
                                                                                    if (deadAt == 0)
                                                                                      deadAt = at
                                                                                  }
                                                                                  else
                                                                                    live += 1
                                                                                })
                                                })
                                  if ((live == 0) && (dead > 0))
                                    out.push({ file,
                                               name,
                                               line: text.slice(0, deadAt).split('\n').length })
                                })
                })
  return out
}

// The whole surface as `Map(relative path -> stripped text)`. The function half
// needs every file at once, unlike `deadImports`, which answers per file.
function surfaceTexts
(top, files) {
  let texts

  texts = new Map()
  files.forEach(f => texts.set(Path.relative(top, f), scan(Fs.readFileSync(f, 'utf8'), 0)))
  return texts
}

// The function question for the whole tree, as `file:line: name` lines.
function treeDeadFunctions
(top, files) {
  return deadFunctions(surfaceTexts(top, files)).map(d => d.file + ':' + d.line + ': ' + d.name)
}

// Every .mjs under js/ and ext/, as repository-relative paths, skipping the
// vendored and installed trees the way the checks do.
function sources
(dir) {
  let out

  out = []
  walk(dir, out)
  return out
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
                                if (name.endsWith('.mjs'))
                                  out.push(p)
                              })
}

function checkTree
(top) {
  let out

  out = []
  ;[ 'js', 'ext' ].forEach(d => sources(Path.join(top, d)).forEach(f => {
                                                                     deadImports(Fs.readFileSync(f, 'utf8')).forEach(r => {
                                                                                                                       out.push(Path.relative(top, f) + ':' + r.line + ': ' + r.alias + ' from ' + r.spec)
                                                                                                                     })
                                                                   }))
  return out
}

// The defect: the alias is named once, inside the braced dead body, so the
// import reads as used and nothing reports it.
function bracedDeadBody
() {
  let text, found

  text = "import * as Css from './css.mjs'\n" +
         'function f\n(a) {\n' +
         '  if (0) {\n' +
         "    if (Css.has(a, 'x'))\n" +
         "      return ''\n" +
         '  }\n' +
         '  return a\n' +
         '}\n'
  found = deadImports(text)
  equal(found.length, 1, 'a braced if (0) makes its only use dead')
  equal(found[ 0 ].alias, 'Css', 'names the alias')
  equal(found[ 0 ].line, 5, 'names the line of the use')
}

test('dead branch', 'an import used only inside a braced if (0) is dead', bracedDeadBody)

// The shape the real vc one has: a braceless arm after an ordinary `if`, so
// there is no brace to find and a scan that looks for one misses it.
function bracelessArm
() {
  let text, found

  text = "import * as Browse from './browse.mjs'\n" +
         'function f\n(url) {\n' +
         '  if (url)\n' +
         '    console.log(url)\n' +
         '  else if (0)\n' +
         '    Browse.browse(url)\n' +
         '  else\n' +
         "    console.log('none')\n" +
         '}\n'
  found = deadImports(text)
  equal(found.length, 1, 'a braceless else if (0) arm makes its only use dead')
  equal(found[ 0 ].alias, 'Browse', 'names the alias')
  equal(found[ 0 ].line, 7, 'names the line of the use')
}

test('dead branch', 'an import used only inside a braceless else if (0) is dead', bracelessArm)

// One use that runs is enough, and this is the case that keeps the rule from
// filing every module that has a disabled experiment in it.
function oneLiveUse
() {
  let text

  text = "import * as Css from './css.mjs'\n" +
         'function f\n(a) {\n' +
         '  if (0) {\n' +
         "    Css.add(a, 'x')\n" +
         '  }\n' +
         "  return Css.has(a, 'y')\n" +
         '}\n'
  equal(deadImports(text).length, 0, 'a use outside the dead branch keeps the import')
}

test('dead branch', 'one use outside a dead branch keeps the import', oneLiveUse)

// A quoted `if (0)` is a string, and a string is not a branch.
function zeroInString
() {
  let text

  text = "import * as A from './a.mjs'\n" +
         "let s = 'if (0)'\n" +
         'A.nope()\n'
  equal(deadImports(text).length, 0, 'a quoted if (0) is not a branch')
}

test('dead branch', 'a quoted if (0) is not a branch', zeroInString)

// Nor is a commented one: the comment stripper runs before the scan, so a
// note saying "this used to be if (0)" is not a dead body to walk.
function zeroInComment
() {
  let text

  text = "import * as A from './a.mjs'\n" +
         '// if (0) { A.nope() }\n' +
         '/* if (0) { A.gone() } */\n' +
         'A.nope()\n'
  equal(deadImports(text).length, 0, 'a commented if (0) is not a branch')
}

test('dead branch', 'a commented if (0) is not a branch', zeroInComment)

// A named import is a different question -- it is unused-vars' to answer, and
// it reports it -- so this rule is only about the namespace form, which no
// linter flags while one use sits in the disabled branch.
function namedImportIsNotThis
() {
  let text

  text = "import { has } from './css.mjs'\n" +
         'function f\n(a) {\n' +
         '  if (0) {\n' +
         '    return has(a)\n' +
         '  }\n' +
         '  return a\n' +
         '}\n'
  equal(deadImports(text).length, 0, 'a named import is not this rule')
}

test('dead branch', 'a named import is left to no-unused-vars', namedImportIsNotThis)

// A member of a longer name is not a use: `Css.has` is, `OtherCss.has` is not,
// and neither is `Cssx`.
function wholeWordOnly
() {
  let text

  text = "import * as Css from './css.mjs'\n" +
         'function f\n(a) {\n' +
         '  OtherCss.nope(a)\n' +
         '  Cssx.nope(a)\n' +
         '  return a\n' +
         '}\n'
  equal(deadImports(text).length, 0, 'a prefix or suffix is not the alias')
}

test('dead branch', 'the alias is matched as a whole word', wholeWordOnly)

// The tree itself must be clean, and that is the half that would have caught
// both of the real ones: a rule that only ever prints nothing is not evidence.
function realTree
() {
  let errors

  errors = checkTree(root)
  equal(errors.length, 0,
        'an import used only inside if (0) is dead: ' + errors.join(' | '))
}

test('dead branch', 'the real tree has no import used only inside if (0)', realTree)

// The defect, planted: the function is named once, inside the disabled branch,
// so no-unused-vars counts a reference and nothing reports the body.
function bracedDeadFunction
() {
  let texts, found

  texts = new Map([ [ 'a.mjs',
                      scan('function used\n() {}\n' +
                           'function gone\n() {}\n' +
                           'used()\n' +
                           'if (0) {\n' +
                           '  gone()\n' +
                           '}\n',
                           0) ] ])
  found = deadFunctions(texts)
  equal(found.length, 1, 'one dead function')
  equal(found[ 0 ].name, 'gone', 'names it')
  equal(found[ 0 ].line, 7, 'names the line of the disabled use')
}

test('dead function', 'a function used only inside if (0) { } is dead', bracedDeadFunction)

// The ext/core/lang.mjs spelling: no block at all, just `0 && ...`.
function shorthandDeadFunction
() {
  let texts, found

  texts = new Map([ [ 'b.mjs',
                      scan('function tags\n() {}\n' +
                           'let ac\n' +
                           '0 && (ac = tags)\n',
                           0) ] ])
  found = deadFunctions(texts)
  equal(found.length, 1, 'the 0 && shorthand is a dead branch')
  equal(found[ 0 ].name, 'tags', 'names it')
  equal(found[ 0 ].line, 4, 'names the line of the disabled use')
}

test('dead function', 'a function used only behind 0 && is dead', shorthandDeadFunction)

// js/wode-view.mjs's spelling: the `if (0)` line, then the call on the next.
function bracelessDeadFunction
() {
  let texts, found

  texts = new Map([ [ 'c.mjs',
                      scan('function visible\n() {}\n' +
                           'let ed\n' +
                           'if (0)\n' +
                           '  visible(ed)\n',
                           0) ] ])
  found = deadFunctions(texts)
  equal(found.length, 1, 'a braceless if (0) arm is a dead branch')
  equal(found[ 0 ].name, 'visible', 'names it')
  equal(found[ 0 ].line, 5, 'names the line of the disabled use')
}

test('dead function', 'a function used only in a braceless if (0) arm is dead', bracelessDeadFunction)

// One use where the code runs is enough to keep it, and this is the case that
// keeps the rule from reporting every module with a disabled experiment.
function functionWithLiveUse
() {
  let texts

  texts = new Map([ [ 'd.mjs',
                      scan('function f\n() {}\n' +
                           'if (0) {\n' +
                           '  f()\n' +
                           '}\n' +
                           'f()\n',
                           0) ] ])
  equal(deadFunctions(texts).length, 0, 'a live use keeps the function')
}

test('dead function', 'one live use keeps the function', functionWithLiveUse)

// A use in another file is a live use: the function is that module's surface,
// and this rule is not the export-surface rule.
function functionUsedElsewhere
() {
  let texts

  texts = new Map([ [ 'e.mjs',
                      scan('export\nfunction shared\n() {}\n', 0) ],
                    [ 'f.mjs',
                      scan("import { shared } from './e.mjs'\nshared()\n", 0) ] ])
  equal(deadFunctions(texts).length, 0, 'a use in another file is live')
}

test('dead function', 'a use in another file keeps the function', functionUsedElsewhere)

// A commented-out use is not a use, and a string is not code. Neither function
// is reported here: `onlyCommented` has no reference at all, which is the
// linter's question, and the other's only mention is inside a quote.
function functionOnlyCommented
() {
  let texts

  texts = new Map([ [ 'g.mjs',
                      scan('function onlyCommented\n() {}\n' +
                           'function quoted\n() {}\n' +
                           "let s = 'quoted()'\n" +
                           '// onlyCommented()\n',
                           0) ] ])
  equal(deadFunctions(texts).length, 0, 'a comment or a string is not a use')
}

test('dead function', 'a commented or quoted use is not a use', functionOnlyCommented)

// The tree itself, and that is the half that would have caught both real ones.
function realTreeFunctions
() {
  let errors

  errors = treeDeadFunctions(root, [ ...sources(Path.join(root, 'js')), ...sources(Path.join(root, 'ext')) ])
  equal(errors.length, 0,
        'these functions are referenced only from a branch that cannot run: ' + errors.join(' | '))
}

test('dead function', 'no function in js/ or ext/ is used only in a dead branch', realTreeFunctions)

Object.entries(tests).forEach(oneGroup)

function oneGroup
(group) {
  globalThis.describe(group[ 0 ], () => group[ 1 ].forEach(oneTest))
}

function oneTest
(t) {
  globalThis.it(t.name, t.cb)
}
