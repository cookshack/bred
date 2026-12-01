import { equal } from 'node:assert/strict'

import { check, exportsOf } from '../bin/check-namespaces.mjs'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import Url from 'node:url'

// The check's own gate, in the shape test/check-dispatch.mjs's is: a planted
// break is caught and named, and the real tree has no audit clean. A check that
// only ever prints nothing is not evidence of anything.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function scratch
(files) {
  let dir

  dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-namespaces-'))
  Object.keys(files).forEach(name => writeOne(dir, name, files[ name ]))
  return dir
}

function writeOne
(dir, name, text) {
  let p

  p = Path.join(dir, name)
  Fs.mkdirSync(Path.dirname(p), { recursive: true })
  Fs.writeFileSync(p, text)
}

function checkNames
(files) {
  let dir, errors

  dir = scratch(files)
  try {
    errors = check(dir)
  }
  finally {
    Fs.rmSync(dir, { recursive: true, force: true })
  }
  return errors
}

// The bug this exists for: `Mess.throw` is not a member of `js/mess.mjs`, and
// the call site looked fine. This is the live one at ext/query/query.mjs:1929
// and ext/code/code.mjs:2138.
function deadMember
() {
  let errors

  errors = checkNames({ 'js/a.mjs': 'export\nfunction toss\n() {}\n',
                        'js/b.mjs': "import * as A from './a.mjs'\n" +
                                    'A.toss(0)\n' +
                                    'A.throw(0)\n' })
  equal(errors.length, 1, 'one dead member')
  equal(errors[ 0 ].includes('A.throw'), true, 'names the member')
  equal(errors[ 0 ].includes('js/b.mjs'), true, 'names the file')
  equal(errors[ 0 ].includes(':3'), true, 'names the line')
}

test('namespaces', 'a member no module exports is reported with file and line', deadMember)

// This tree writes `export`, sometimes a comment, then the declaration, so a
// scan anchored on one line misses every export. That is the mistake that made
// an earlier version of the check read real modules as empty.
function exportStyles
() {
  let names

  names = exportsOf('export\nfunction one\n() {}\n' +
                    'export\n// a comment between the keyword and the name\nfunction two\n() {}\n' +
                    'export\nlet three, four = 4\n' +
                    'export { five as six }\n' +
                    'export default 7\n')
  equal(names.has('one'), true, 'export on its own line')
  equal(names.has('two'), true, 'a comment between the keyword and the name')
  equal(names.has('three'), true, 'a let declarator')
  equal(names.has('four'), true, 'a later declarator on the same let')
  equal(names.has('six'), true, 'an exported alias')
  equal(names.has('default'), true, 'a default export')
}

test('namespaces', 'every export style this tree writes is read', exportStyles)

// A re-exported member is judged by the module the call site imported, and this
// rule does not follow the chain: the name is there, and whether it means what
// the caller thinks is judgement, not a check.
function reExport
() {
  let errors

  errors = checkNames({ 'js/a.mjs': 'export\nfunction one\n() {}\n',
                        'js/b.mjs': "export { one } from './a.mjs'\n",
                        'js/c.mjs': "import * as B from './b.mjs'\n" +
                                    'B.one()\n' })
  equal(errors.length, 0, 'the name is exported by the module it was imported from')
}

test('namespaces', 'a re-exported name is not reported', reExport)

// A string is not a reference. `Ev.on('Mess.push', ...)` names an event, and
// reading it as a member of mess.mjs is the false row this rule must not file.
function eventNameString
() {
  let errors

  errors = checkNames({ 'js/a.mjs': 'export\nfunction push\n() {}\n',
                        'js/b.mjs': "import * as A from './a.mjs'\n" +
                                    "let e = 'A.nope'\n" +
                                    "Ev.on('A.nope', () => 0)\n" })
  equal(errors.length, 0, 'a string is not a member')
}

test('namespaces', 'a member name inside a string is not a reference', eventNameString)

// A template literal is not all text: `${...}` is an expression, and a
// namespace member there is a live reference. Blanking the whole literal hides
// it -- js/shell.mjs builds a RegExp with `Ed.escapeForRe(name)` inside a
// template, and no scan ever looked at it.
function templateExpression
() {
  let errors

  errors = checkNames({ 'js/a.mjs': 'export\nfunction one\n() {}\n',
                        'js/b.mjs': "import * as A from './a.mjs'\n" +
                                    'let s = `x ${A.nope()} y`\n' })
  equal(errors.length, 1, 'an expression in a template literal is code')
  equal(errors[ 0 ].includes('A.nope'), true, 'names the member')
  equal(errors[ 0 ].includes('js/b.mjs'), true, 'names the file')
  equal(errors[ 0 ].includes(':2'), true, 'names the line')
}

test('namespaces', 'a member inside a template expression is a reference', templateExpression)

// ... while the literal text around it is still text, which is the rule the
// blanking exists for in the first place.
function templateText
() {
  let errors

  errors = checkNames({ 'js/a.mjs': 'export\nfunction one\n() {}\n',
                        'js/b.mjs': "import * as A from './a.mjs'\n" +
                                    'let s = `A.nope`\n' })
  equal(errors.length, 0, 'template text is not a reference')
}

test('namespaces', 'a member spelled in template text is not a reference', templateText)

// An expression can nest: a template inside an expression inside a template,
// with a string inside it. Reading the nested expression as code must not turn
// its strings back into code.
function templateNested
() {
  let errors

  errors = checkNames({ 'js/a.mjs': 'export\nfunction one\n() {}\n',
                        'js/b.mjs': "import * as A from './a.mjs'\n" +
                                    'let s = `a ${`b ${A.nope()}`} c`\n' +
                                    "let t = `a ${'A.gone'} b`\n" })
  equal(errors.length, 1, 'only the nested expression is code')
  equal(errors[ 0 ].includes('A.nope'), true, 'the nested member is named')
  equal(errors[ 0 ].includes(':2'), true, 'the nested member keeps its line')
}

test('namespaces', 'a nested template expression is code and its strings are not', templateNested)

// Blanking keeps the length and the newlines, so a line number after a
// multi-line template is still the real one.
function templateLines
() {
  let errors

  errors = checkNames({ 'js/a.mjs': 'export\nfunction one\n() {}\n',
                        'js/b.mjs': "import * as A from './a.mjs'\n" +
                                    'let s = `one\n' +
                                    'two\n' +
                                    'three`\n' +
                                    'A.nope()\n' })
  equal(errors.length, 1, 'the member after a multi-line template is reported')
  equal(errors[ 0 ].includes(':5'), true, 'the line survives a multi-line template')
}

test('namespaces', 'a multi-line template keeps the line numbers after it', templateLines)

// A block comment runs to `*/` and can span lines, and the comment stripper
// must keep those newlines: it removes the text, not the line structure, or
// every reference below the comment is reported a few lines too high and sends
// the reader to code that is not the defect.
function blockCommentLines
() {
  let errors

  errors = checkNames({ 'js/a.mjs': 'export\nfunction one\n() {}\n',
                        'js/b.mjs': "import * as A from './a.mjs'\n" +
                                    '/*\n' +
                                    ' two\n' +
                                    ' three\n' +
                                    '*/\n' +
                                    'A.nope()\n' })
  equal(errors.length, 1, 'the member below a block comment is reported')
  equal(errors[ 0 ].includes(':6'), true, 'the line survives a multi-line block comment')
}

test('namespaces', 'a multi-line block comment keeps the line numbers after it', blockCommentLines)

// A commented-out call is not a call. Without this a line somebody disabled is
// filed against code that does not run.
function commentedReference
() {
  let errors

  errors = checkNames({ 'js/a.mjs': 'export\nfunction push\n() {}\n',
                        'js/b.mjs': "import * as A from './a.mjs'\n" +
                                    '//A.nope()\n' })
  equal(errors.length, 0, 'a commented-out call is not live')
}

test('namespaces', 'a commented-out reference is not checked', commentedReference)

// An import specifier is a path, not a member: `import * as Em from './Em.mjs'`
// is not a reference to `Em.mjs`'s `mjs`.
function importSpecifier
() {
  let errors

  errors = checkNames({ 'js/a.mjs': 'export\nfunction one\n() {}\n',
                        'js/b.mjs': "import * as A from './a.mjs'\nA.one()\n" })
  equal(errors.length, 0, 'the specifier of an import is not a member')
}

test('namespaces', 'an import specifier is not a reference', importSpecifier)

// A bare package name is somebody else's module, and its exports are not ours
// to check: resolving it as a path would report every vendored import.
function packageImport
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "import * as A from 'some-package'\nA.nope()\n" })
  equal(errors.length, 0, 'a package import is not checked')
}

test('namespaces', 'a package import is not resolved', packageImport)

// The check must be clean on the tree it ships in, as dispatch's is: without
// this the rule could be dead and nothing would notice.
function realTree
() {
  let root

  root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
  equal(check(root).length, 0, 'run node bin/check-namespaces.mjs for details')
}

test('namespaces', 'the real tree is clean', realTree)

Object.entries(tests).forEach(oneGroup)

function oneGroup
(group) {
  let body

  body = () => group[ 1 ].forEach(oneTest)
  globalThis.describe(group[ 0 ], body)
}

function oneTest
(t) {
  globalThis.it(t.name, t.cb)
}
