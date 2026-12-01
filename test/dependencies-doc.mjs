import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'

// doc/Dependencies.md's "Init Order (from bred.mjs:initPackages)" block is a
// hand-copied list of the module initialisations js/bred.mjs makes, and it had
// drifted: it named `Opt` (which `Bred.init` calls before `initPackages` runs,
// not a step inside it) and omitted `View` and `Compare`, which the function
// does call. The heading promises "from bred.mjs:initPackages", so the block has
// to be that function's calls in that function's order.
//
// Two rules, both one sentence:
//   - every name in the block is an `.init()` call `initPackages` makes, and
//     every such call is in the block;
//   - the block keeps the call order.
//
// It reads both files as text rather than importing them: `js/bred.mjs` boots
// the app, and the block is prose. A name is `X.init(`, the spelling the
// function uses.

let root, tests

tests = {}

root = Path.resolve(Path.dirname(new URL(import.meta.url).pathname), '..')

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function read
(file) {
  return Fs.readFileSync(Path.join(root, file), 'utf8')
}

// The names in the Init Order fenced block, as written.
function initOrder
(text) {
  let m, body

  m = /^## Init Order[^\n]*\n[\s\S]*?^```\n([\s\S]*?)^```/m.exec(text)
  if (m == undefined)
    return []
  body = m[ 1 ].replace(/\n/g, ' ')
  return body.split('→').map(s => s.trim()).filter(s => s.length)
}

// The modules `initPackages` calls `.init()` on, in source order. The function
// body ends at the next `}` in column 0; every brace inside it is indented.
function calls
(source) {
  let lines, i, body, out, m

  out = []
  lines = source.split('\n')
  i = lines.findIndex(line => /^function initPackages$/.test(line))
  if (i < 0)
    return out
  body = []
  i += 1
  while (i < lines.length && (lines[ i ] == '}') == 0) {
    body.push(lines[ i ])
    i += 1
  }
  for (m of body.join('\n').matchAll(/^\s*([\w$]+)\.init\(/gm))
    out.push(m[ 1 ])
  return out
}

function differs
(a, b) {
  return (a == b) == 0
}

// The names in `names` that `other` does not have.
function outside
(names, other) {
  return names.filter(n => other.includes(n) == 0)
}

// What is wrong with the block, each disagreement named. A name is reported
// once as wrong, so a paragraph reader can see it without diffing two lists.
function drift
(spec) {
  let want, have, out

  want = initOrder(spec.doc)
  have = calls(spec.source)
  out = []
  outside(want, have).forEach(n => out.push(n + ': listed in the block, never called by initPackages'))
  outside(have, want).forEach(n => out.push(n + ': called by initPackages, missing from the block'))
  if (out.length == 0) {
    let at

    at = want.findIndex((n, i) => differs(n, have[ i ]))
    if (at >= 0)
      out.push('order: the block has ' + want.slice(at).join(' → ') + ' where initPackages calls ' + have.slice(at).join(' → '))
  }
  return out
}

function surface
() {
  return { doc: read('doc/Dependencies.md'), source: read('js/bred.mjs') }
}

test('scan', 'reads the block and the calls',
     () => {
       let names

       names = initOrder(surface().doc)
       equal(names.length > 5, true, 'the block has its steps')
       equal(names.includes('Scroll'), true, 'the first call is read')
       equal(calls(surface().source).includes('OptUi'), true, 'the nested callback is read to its last call')
     })

test('page', 'the Init Order block is initPackages, name for name and in order',
     () => {
       let names

       names = drift(surface())
       equal(names.length, 0, 'the block and js/bred.mjs:initPackages disagree: ' + names.join('; '))
     })

// A planted copy of the drift this row was written for is caught and named, so
// the rule is shown to be able to fail rather than only ever passing.
test('page', 'a step the function does not call is named',
     () => {
       let names

       names = drift({ doc: '## Init Order (from bred.mjs:initPackages)\n\n```\nOpt → Scroll\n```\n',
                       source: 'function initPackages\n(backend, cb) {\n  Scroll.init()\n}\n' })
       equal(names.length, 1)
       equal(names[ 0 ].includes('Opt'), true, names[ 0 ])
     })

test('page', 'a call omitted from the block is named',
     () => {
       let names

       names = drift({ doc: '## Init Order (from bred.mjs:initPackages)\n\n```\nScroll → Hist\n```\n',
                       source: 'function initPackages\n(backend, cb) {\n  Scroll.init()\n  View.init()\n  Hist.init()\n}\n' })
       equal(names.length, 1)
       equal(names[ 0 ].includes('View'), true, names[ 0 ])
     })

test('page', 'two names in the wrong order are named',
     () => {
       let names

       names = drift({ doc: '## Init Order (from bred.mjs:initPackages)\n\n```\nScroll → Hist → View\n```\n',
                       source: 'function initPackages\n(backend, cb) {\n  Scroll.init()\n  View.init()\n  Hist.init()\n}\n' })
       equal(names.length, 1)
       equal(names[ 0 ].includes('order'), true, names[ 0 ])
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
