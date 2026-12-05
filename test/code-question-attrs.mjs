import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

// A `data-*` attribute the code writes is a surface: either a stylesheet dresses
// it, a command reads it off the clicked row, or a test asserts on it. One that
// nothing reads is the same dead surface test/panel.mjs pins for exports -- it
// reads as a hook a later reader can rely on, and moving or deleting it is the
// only thing that would ever notice.
//
// ext/code/code.mjs's `appendQuestion` wrote `data-qid` (the request id) and
// `data-qi` (the question index) on every option row and on the custom answer
// input, and nothing reads either. The answer is taken from the DOM order:
// `answerQuestion` walks `.code-question-item` and, inside each, the selected
// `.code-question-option` rows, and `formAnswer` keys the answers by index. So
// both attributes were a second, unchecked spelling of the index and the id,
// attached to elements that were already reachable without them.
//
// The rule is one sentence: **every `data-*` attribute ext/code's modules write
// is read somewhere in js/, ext/, bin/ or test/.** A written form is an attrs
// key, a `setAttribute` call, or a `dataset.x =` assignment; a read form is
// `dataset.x`, `dataset['x']`, `getAttribute`/`hasAttribute`, or a `[data-x]`
// selector. Comments are masked so a disabled line is not read as live.

let root

root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')

// The modules whose attributes are the subject. A list, so the planted probe is
// scanned by the same rule without touching the real files.
function modules
() {
  return [ 'ext/code/code.mjs' ]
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
                                if ([ 'lib', 'node_modules', 'init' ].includes(name) || name.startsWith('.'))
                                  return
                                walk(at, out)
                                return
                              }
                              if (name.endsWith('.mjs') || name.endsWith('.js'))
                                out.push(at)
                            })
}

// Comments are masked so a disabled write is not read as a live one. String and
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

function eachMatch
(text, re, fn) {
  let m

  re.lastIndex = 0
  while ((m = re.exec(text)))
    fn(m)
}

// The attribute names a text writes, in kebab case.
function written
(text) {
  let body, out

  out = new Set()
  body = uncommented(text)
  eachMatch(body, /['"]data-([a-z0-9-]+)['"]\s*:/g, m => {
                                                      out.add('data-' + m[ 1 ])
                                                    })
  eachMatch(body, /setAttribute\(\s*['"]data-([a-z0-9-]+)['"]/g, m => {
                                                                   out.add('data-' + m[ 1 ])
                                                                 })
  eachMatch(body, /dataset\.([A-Za-z_$][\w$]*)\s*=(?!=)/g,
            m => {
              out.add('data-' + m[ 1 ].replace(/[A-Z]/g, c => '-' + c.toLowerCase()))
            })
  return out
}

// The reads a text performs. A `dataset.x =` assignment is masked first: it
// writes the attribute, and counting it as a use would let a writer hide its own
// dead surface. The whole property name goes, not only the `=`, or the masked
// line still reads as `dataset.x`.
function reads
(text) {
  return uncommented(text)
    .replace(/dataset\.[A-Za-z_$][\w$]*\s*=(?!=)/g, 'dataset.__write__ =')
}

// The DOM property for an attribute named without its `data-` prefix.
function camel
(name) {
  return name.replace(/-([a-z0-9])/g, (a, b) => b.toUpperCase())
}

// The `dataset` property for an attribute: `data-qid` is `dataset.qid`.
function prop
(attr) {
  return camel(attr.slice('data-'.length))
}

function uses
(body, attr) {
  let name, q, aq

  name = prop(attr)
  q = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  aq = attr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (new RegExp('dataset\\.' + q + '\\b').test(body))
    return 1
  if (new RegExp("dataset\\[\\s*['\"`]" + q + "['\"`]").test(body))
    return 1
  if (new RegExp("(get|has)Attribute\\(\\s*['\"]" + aq + "['\"]").test(body))
    return 1
  if (new RegExp('\\[\\s*' + aq + '\\s*[=\\]~|^$*]').test(body))
    return 1
  return 0
}

function textOf
(entry) {
  if (entry.text == undefined)
    return Fs.readFileSync(Path.join(root, entry.path), 'utf8')
  return entry.text
}

// The rule's own file is not a consumer: its strings name an attribute in order
// to assert on it, so reading them as a use would let this test excuse the very
// attribute it exists to report.
function self
(path) {
  return path == 'test/code-question-attrs.mjs'
}

// Every attribute the given module texts write that no reader performs.
function unread
(writers, readers) {
  let out, bodies

  bodies = readers.filter(r => self(r.path || '') == 0).map(r => reads(textOf(r)))
  out = []
  writers.forEach(w => {
                    written(textOf(w)).forEach(attr => {
                                                 if (bodies.some(body => uses(body, attr)))
                                                   return
                                                 out.push(attr)
                                               })
                  })
  return [ ...new Set(out) ].sort()
}

function production
() {
  return unread(modules().map(path => ({ path })),
                [ 'js', 'ext', 'bin', 'test' ].flatMap(files).map(path => ({ path })))
}

let tests

tests = {}

function test
(group, name, cb) {
  tests[ group ] = tests[ group ] || []
  tests[ group ].push({ name, cb })
}

test('attrs', 'the scan reads the written forms and a reader',
     () => {
       equal(written("{ 'data-name': n }").has('data-name'), true, 'an attrs key is written')
       equal(written("el.setAttribute('data-x', 1)").has('data-x'), true, 'a setAttribute is written')
       equal(written('el.dataset.qid = 1').has('data-qid'), true, 'a dataset assignment is written')
       equal(uses(reads('el.dataset.name'), 'data-name'), 1, 'a dataset read is seen')
       equal(uses(reads("el.querySelector('[data-name]')"), 'data-name'), 1, 'a selector read is seen')
       equal(uses(reads('el.dataset.other'), 'data-name'), 0, 'an unrelated read is not')
       equal(uses(reads('el.dataset.qid = 1'), 'data-qid'), 0, 'a dataset write is not a read')
     })

// The planted copy of the defect: one writer that has a reader for data-run and
// none for data-qid, so the rule is shown to answer both ways on one text.
test('attrs', 'a written attribute nothing reads is reported',
     () => {
       let bad, writer

       writer = { text: "el.append(divCl('x', opts, { 'data-run': 'open link', 'data-qid': 1 }))" }
       bad = unread([ writer ], [ { path: 'js/Em.mjs' } ])
       equal(bad.includes('data-run'), false,
             'data-run is read by alts, so it is not reported: ' + bad.join(', '))
       equal(bad.includes('data-qid'), true,
             'the planted data-qid is reported: ' + bad.join(', '))
     })

test('attrs', 'every data attribute ext/code writes is read somewhere',
     () => {
       let bad

       bad = production()
       equal(bad.length, 0,
             'these attributes are written and read by nothing, so they are a ' +
             'surface nothing can use: ' + bad.join(', '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
