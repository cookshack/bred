import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

// A `data-*` attribute the code reads is a contract with the markup: the element
// is supposed to carry the attribute, and the command reads it off the click.
// When nothing under js/, ext/, bin/ or test/ ever writes it, the read answers
// undefined for every element there is, so the branch behind it can never run.
//
// js/Em.mjs's `originalHandle` read `we.e.target.dataset.em` and stacked the map
// it named ahead of the buffer's own (`Em.mainGetActive(buf, targetEm)`), with a
// `Mess.warn('target has data-em and em is missing')` for a name that missed.
// No element in the tree carried the attribute: `git grep data-em` over js/,
// ext/, bin/, test/ and the entry pages matches only that read and its warning.
// So `targetEm` was always undefined, the warning could not fire, and the
// "this element uses that event map" seam it documented was unreachable.
//
// The rule is one sentence: **every `data-*` attribute read in js/ or ext/ is
// written somewhere in js/, ext/ or bin/.** It is the read-side sibling of
// test/assist-attrs.mjs and test/code-question-attrs.mjs, which ask whether a
// written attribute is read. A read with no writer is the same dead surface in
// the other direction: a promise about markup that no markup keeps.
//
// A write is an attrs key, a computed `['data-x'] =` assignment (js/vc.mjs and
// js/prompt.mjs build their attrs objects that way), a `setAttribute`, or a
// `dataset.x =` assignment. A read is `dataset.x` (optional-chained too:
// `dataset?.x`), `dataset['x']`, `getAttribute`/`hasAttribute`, or a `[data-x]`
// selector. Comments are masked so a disabled line is not read as live.

let root, self

root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
self = 'test/em-attrs.mjs'

// The trees whose reads are the subject: the code the app runs. `test/` is not
// one, because a test that reads an attribute in order to assert on it is not a
// consumer.
function readers
() {
  return [ ...files('js'), ...files('ext') ]
}

// The same population, for the same reason: a writer is a promise the *app*
// keeps. Counting `test/` made a planted fixture excuse a read that no
// production code writes, so the tree gate passed on `data-afteraux` while
// `js/Em.mjs` was reading it and nothing in js/, ext/ or bin/ ever set it. The
// units below pass their texts explicitly, so they need no tree at all.
function writers
() {
  return [ ...files('js'), ...files('ext'), ...files('bin') ]
}

function files
(dir) {
  let out, p

  out = []
  p = Path.join(root, dir)
  if (Fs.existsSync(p) == 0)
    return out
  walk(p, out)
  return out.map(f => Path.relative(root, f))
}

function walk
(p, out) {
  Fs.readdirSync(p).forEach(name => {
                              let at, stat

                              at = Path.join(p, name)
                              stat = Fs.statSync(at)
                              if (stat.isDirectory()) {
                                // `init` is the user's own startup extension:
                                // its module is normally a symlink into a
                                // private checkout, absent here.
                                if ([ 'lib', 'node_modules', 'out', 'coverage', 'verify-land', 'init' ].includes(name) || name.startsWith('.'))
                                  return
                                walk(at, out)
                                return
                              }
                              if (name.endsWith('.mjs') || name.endsWith('.js'))
                                out.push(at)
                            })
}

// Comments are masked so a disabled read is not read as a live one. String and
// template literals stay opaque, so a `//` in a URL is content. Offsets are
// preserved, so nothing shifts.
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

// `data-qid` from a dataset property `qid`, and `data-session-dir` from
// `sessionDir`: the hyphenation the DOM property name implies.
function kebab
(prop) {
  return 'data-' + prop.replace(/[A-Z]/g, c => '-' + c.toLowerCase())
}

// Each scanner walks one `[ pattern, toName ]` table, so a new spelling is a row
// rather than another deeply indented callback.
function addAll
(out, text, table) {
  for (let row of table)
    for (let m of text.matchAll(row[ 0 ]))
      out.add(row[ 1 ](m))
}

// The attribute names a text writes, in kebab case.
export
function written
(text) {
  let out

  out = new Set()
  addAll(out, uncommented(text),
         [ [ /['"]data-([a-z0-9-]+)['"]\s*:/g, m => 'data-' + m[ 1 ] ],
           [ /setAttribute\(\s*['"]data-([a-z0-9-]+)['"]/g, m => 'data-' + m[ 1 ] ],
           [ /\[\s*['"]data-([a-z0-9-]+)['"]\s*\]\s*=(?!=)/g, m => 'data-' + m[ 1 ] ],
           [ /dataset\??\.([A-Za-z_$][\w$]*)\s*=(?!=)/g, m => kebab(m[ 1 ]) ] ])
  return out
}

// The attribute names a text reads. A `dataset.x =` assignment is masked first:
// it writes the attribute, and counting it as a read would let a writer hide its
// own orphan read. The mask is spaces, not a placeholder like `dataset.__x__`:
// the placeholder is itself a dataset property, so it read back as an attribute
// nobody writes (`data-__write__`) in every file that assigns one -- and, being
// a `dataset.y =` form, it also *wrote* that name, which excused the very read
// this function exists to report. Spaces keep every offset and match nothing.
export
function readNames
(text) {
  let out, body

  out = new Set()
  body = uncommented(text).replace(/dataset\??\.[A-Za-z_$][\w$]*\s*=(?!=)/g, m => ' '.repeat(m.length))
  addAll(out, body,
         [ [ /dataset\??\.([A-Za-z_$][\w$]*)/g, m => kebab(m[ 1 ]) ],
           [ /dataset\[\s*['"`]([A-Za-z_$][\w$]*)['"`]/g, m => kebab(m[ 1 ]) ],
           [ /(?:get|has)Attribute\(\s*['"]data-([a-z0-9-]+)['"]/g, m => 'data-' + m[ 1 ] ],
           [ /\[\s*(?:['"])?data-([a-z0-9-]+)(?:['"])?\s*[=\]~|^$*]/g, m => 'data-' + m[ 1 ] ] ])
  return out
}

function textOf
(entry) {
  if (entry.text == undefined)
    return Fs.readFileSync(Path.join(root, entry.path), 'utf8')
  return entry.text
}

// Every attribute the given read texts read that no writer text writes. The
// rule's own file is not a writer: it names attributes in order to assert on
// them, so reading its strings as writes would let it excuse the very read it
// exists to report.
export
function orphans
(reads, writes) {
  let out, all

  all = new Set()
  for (let w of writes)
    if ((w.path || '') == self)
      continue
    else
      written(textOf(w)).forEach(a => all.add(a))
  out = []
  for (let r of reads)
    for (let a of readNames(textOf(r)))
      if (all.has(a) == 0)
        out.push({ attr: a, path: r.path })
  return out
}

function production
() {
  return orphans(readers().map(path => ({ path })),
                 writers().map(path => ({ path })))
}

let tests

tests = {}

function test
(group, name, cb) {
  tests[ group ] = tests[ group ] || []
  tests[ group ].push({ name, cb })
}

test('attrs', 'the scan reads the written and read forms',
     () => {
       equal(written("{ 'data-name': n }").has('data-name'), true, 'an attrs key is written')
       equal(written("el.setAttribute('data-x', 1)").has('data-x'), true, 'a setAttribute is written')
       equal(written('el.dataset.qid = 1').has('data-qid'), true, 'a dataset assignment is written')
       equal(written('el.dataset.sessionDir = 1').has('data-session-dir'), true,
             'a camelCase dataset assignment is hyphenated')
       equal(readNames('el.dataset.name').has('data-name'), true, 'a dataset read is seen')
       equal(readNames('el.dataset?.name').has('data-name'), true, 'an optional-chained read is seen')
       equal(readNames("el.dataset['name']").has('data-name'), true, 'a bracketed dataset read is seen')
       equal(readNames("el.querySelector('[data-name]')").has('data-name'), true, 'a selector read is seen')
       equal(readNames("el.getAttribute('data-name')").has('data-name'), true, 'a getAttribute read is seen')
       equal(readNames('el.dataset.qid = 1').has('data-qid'), false, 'a dataset write is not a read')
     })

// The mask that hides a `dataset.x =` from the read scan must not leave a name
// behind that reads as an attribute. It was `dataset.__write__ =`, and since the
// scan then walked its own placeholder, every file that assigns a dataset
// property reported `data-__write__` as read and nothing else -- and, being a
// `dataset.y =` form, it also wrote that name, which excused the real orphan.
test('attrs', 'masking a dataset assignment leaves no attribute behind',
     () => {
       equal([ ...readNames('el.dataset.qid = 1') ].length, 0,
             'the write yields no read at all: ' + [ ...readNames('el.dataset.qid = 1') ].join(', '))
       equal([ ...readNames('el.dataset?.qid = 1') ].length, 0,
             'nor does the optional-chained form: ' + [ ...readNames('el.dataset?.qid = 1') ].join(', '))
     })

// The writer population is the app's, not the tests': a fixture that names an
// attribute in order to assert on it must not stand in for a writer, or the tree
// gate passes on a read no element can satisfy.
test('attrs', 'the writer population excludes test/',
     () => {
       let bad

       bad = writers().filter(f => f.startsWith('test/') || f.startsWith('test\\'))
       equal(bad.length, 0,
             'a fixture would excuse the read it is meant to catch: ' + bad.join(', '))
       equal(writers().some(f => f.startsWith('js/')), true, 'js/ is still a writer population')
     })

// The planted copy of the defect: one reader that names two attributes and one
// writer that writes only the first, so the rule is shown to answer both ways on
// one pair of texts.
test('attrs', 'a read with no writer is reported',
     () => {
       let bad

       bad = orphans([ { text: 'el.dataset.path\nel.dataset?.em' } ],
                     [ { text: "{ 'data-path': p }" } ])
       equal(bad.some(b => b.attr == 'data-path'), false,
             'data-path is written, so it is not reported: ' + bad.map(b => b.attr).join(', '))
       equal(bad.some(b => b.attr == 'data-em'), true,
             'the read with no writer is reported: ' + bad.map(b => b.attr).join(', '))
     })

// A scan that sees no reader would pass the tree gate for the wrong reason.
test('attrs', 'the tree has reads for the scanner to find',
     () => {
       let names

       names = [ ...readNames(Fs.readFileSync(Path.join(root, 'js', 'Em.mjs'), 'utf8')) ]
       equal(names.length > 0, true, 'read no data-* read from js/Em.mjs')
     })

test('attrs', 'every data attribute js/ and ext/ read is written somewhere',
     () => {
       let bad

       bad = production()
       equal(bad.length, 0,
             'these attributes are read and written by nothing, so the branch cannot run: ' +
             bad.map(b => b.attr + ' (' + b.path + ')').join(', '))
     })

for (let group of Object.entries(tests))
  globalThis.describe(group[ 0 ],
                      () => {
                        for (let t of group[ 1 ])
                          globalThis.it(t.name, t.cb)
                      })
