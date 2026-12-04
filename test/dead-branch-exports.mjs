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

// The ranges of `if (0) { ... }` and `else if (0) <one statement>`, as
// `[ start, end )` offsets into the stripped text. A braced body runs to its
// matching brace; a braceless one is the rest of the line, which is how this
// tree writes the arm that prompted the rule (`else if (0)` newline
// `Browse.browse(url)`).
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
                                  if ([ 'lib', 'node_modules' ].includes(name) || name.startsWith('.'))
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

Object.entries(tests).forEach(oneGroup)

function oneGroup
(group) {
  globalThis.describe(group[ 0 ], () => group[ 1 ].forEach(oneTest))
}

function oneTest
(t) {
  globalThis.it(t.name, t.cb)
}
