import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import Url from 'node:url'

// An opt a wext's `make()` reads must be in that wext's `reconfOpts`. The rule is
// one sentence: **every opt a register spec's `make()` reads appears in the same
// spec's `reconfOpts`**.
//
// It matters because the failure is silent. `Wode.register` (js/wode.mjs) is what
// turns `reconfOpts` into the listeners that reconfigure a view's compartment
// when an opt changes: an opt that no wext lists gets no `Opt.onSet`/`onSetBuf`
// listener, so `reconfigureOpt` is never called for it and `make()` is never
// re-run. The opt is still `Opt.declare`d, so the Options page lists it and
// toggling it calls `Opt.set` -- and nothing happens. The decoration keeps the
// value it was built with until the view is recreated.
//
// `blankLines.includeActiveLine` was that opt: `ext/blank-lines/blank-lines.mjs`
// builds the blank-line decoration with it, the row that filed this is the
// Options page entry that does nothing, and the scan here is what makes the next
// one fail at the gate instead of sitting in the tree.
//
// The scan is narrow on purpose. Only `make()` is read: a `Buf.register` spec has
// a `reconf` instead, which is handed the opt's name, so reading it as a `make`
// would report every reconf as dead -- the count is the last thing to trust.

// The text between the braces of the object literal whose `{` is at `open`, and
// where it ends. A hand scanner rather than a regex, because a spec contains
// nested calls (`CMView.EditorView.theme({ ... })`) and strings with punctuation.
function objectAt
(src, open) {
  let depth, i, quote

  depth = 0
  quote = 0
  i = open
  while (i < src.length) {
    let ch

    ch = src[ i ]
    if (quote) {
      if ((ch == quote) && (src[ i - 1 ] == '\\') == 0)
        quote = 0
      i += 1
      continue
    }
    if ((ch == "'") || (ch == '"') || (ch == '`')) {
      quote = ch
      i += 1
      continue
    }
    if (ch == '{')
      depth += 1
    else if (ch == '}') {
      depth -= 1
      if (depth == 0)
        return { text: src.slice(open + 1, i), end: i }
    }
    i += 1
  }
  return undefined
}

// The body of `function <name>` declared in `src`, exclusive of its braces. This
// is how the `make,` shorthand and `make: <name>,` spellings name a function
// declared elsewhere in the file instead of writing it inline.
function functionBody
(src, name) {
  let m, open

  m = src.match(new RegExp('function\\s+' + name + '\\b'))
  if (m == undefined)
    return undefined
  open = src.indexOf('{', m.index)
  if (open == -1)
    return undefined
  return objectAt(src, open)
}

// The `make` value of a register spec: a named function's body, an inline arrow's
// expression, or an inline method's body. `make` can be spelled on its own line
// (`make,`), with the function on the same line (`make: makeNums,`), as an arrow
// (`make: view => ...`), or as an inline method (`make\n(view) { ... }`).
function makeBody
(src, spec) {
  let lines, i, head, rest, m

  lines = spec.split('\n')
  i = 0
  while (i < lines.length) {
    if (/^\s*make\b/.test(lines[ i ]))
      break
    i += 1
  }
  if (i == lines.length)
    return ''

  head = lines[ i ].trim()
  rest = lines.slice(i).join('\n').replace(/^[ \t]+/, '')

  if (/^make\s*,/.test(head))
    return functionBody(src, 'make')?.text || ''
  m = head.match(/^make\s*:\s*([A-Za-z0-9_$]+)\s*(,|$)/)
  if (m)
    return functionBody(src, m[ 1 ])?.text || ''
  m = rest.match(/^make\s*:\s*/)
  if (m) {
    let body, depth

    body = rest.slice(m[ 0 ].length)
    depth = 0
    for (let j = 0; j < body.length; j++) {
      let ch

      ch = body[ j ]
      if ((ch == '(') || (ch == '[') || (ch == '{'))
        depth += 1
      else if ((ch == ')') || (ch == ']') || (ch == '}'))
        depth -= 1
      else if ((ch == ',') && (depth == 0))
        return body.slice(0, j)
    }
    return body
  }
  if (/^make\s*$/.test(head)) {
    let open

    open = rest.indexOf('{')
    return (open == -1) ? '' : objectAt(rest, open)?.text || ''
  }
  m = rest.match(/^make\s*\(/)
  if (m) {
    let open

    open = rest.indexOf('{')
    return (open == -1) ? '' : objectAt(rest, open)?.text || ''
  }
  return ''
}

// Every `.opt('...')` a body reads, in order.
function optReads
(text) {
  let out

  out = []
  for (let m of text.matchAll(/\.opt\(\s*'([^']+)'/g))
    out.push(m[ 1 ])
  return out
}

// A spec's `reconfOpts`, or undefined when it has none (nothing to diff against).
function reconfOptsOf
(spec) {
  let m

  m = spec.match(/reconfOpts:\s*\[([^\]]*)\]/)
  if (m == undefined)
    return undefined
  return [ ...m[ 1 ].matchAll(/'([^']+)'/g) ].map(x => x[ 1 ])
}

// Every register spec under `root`'s ext/, as { file, reads, reconf }.
function specs
(root) {
  let out, dir

  out = []
  dir = Path.join(root, 'ext')
  if (Fs.existsSync(dir) == 0)
    return out

  Fs.readdirSync(dir).forEach(name => {
                                let p

                                p = Path.join(dir, name)
                                if (Fs.statSync(p).isDirectory() == 0)
                                  return
                                Fs.readdirSync(p).filter(f => f.endsWith('.mjs')).sort().forEach(f => {
                                                                                                   let file

                                                                                                   file = Path.posix.join('ext', name, f)
                                                                                                   specFile(root, file, out)
                                                                                                 })
                              })
  return out
}

function specFile
(root, file, out) {
  let re, i, src

  try {
    src = Fs.readFileSync(Path.join(root, file), 'utf8')
  }
  catch {
    return
  }

  re = /(?:Ed|Wode)\.register\s*\(/g
  i = 0
  while (i < src.length) {
    let m, open, obj, spec, reconf, reads

    re.lastIndex = i
    m = re.exec(src)
    if (m == undefined)
      break
    open = src.indexOf('{', m.index + m[ 0 ].length)
    obj = objectAt(src, open)
    if (obj == undefined)
      break
    i = obj.end + 1
    spec = obj.text
    reconf = reconfOptsOf(spec)
    if (reconf == undefined)
      continue
    reads = optReads(makeBody(src, spec))
    reads.forEach(name => out.push({ file, name, reconf }))
  }
}

// The offending reads, each with the file that made them.
function offenders
(root) {
  return specs(root)
    .filter(s => s.reconf.includes(s.name) == 0)
    .map(s => s.file + ': `make()` reads ' + s.name + ' but reconfOpts has [ ' + s.reconf.join(', ') + ' ]')
}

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

  dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-reconf-'))
  Object.keys(files).forEach(name => {
                               let p

                               p = Path.join(dir, name)
                               Fs.mkdirSync(Path.dirname(p), { recursive: true })
                               Fs.writeFileSync(p, files[ name ])
                             })
  return dir
}

function checkFiles
(files) {
  let dir, res

  dir = scratch(files)
  try {
    res = offenders(dir)
  }
  finally {
    Fs.rmSync(dir, { recursive: true, force: true })
  }
  return res
}

function found
(res) {
  return res.map(s => s.split(': `make()` reads ')[ 1 ].split(' ')[ 0 ]).sort().join(' ')
}

test('check', 'a make that reads only listed opts is not reported',
     () => {
       let res

       res = checkFiles({ 'ext/x/x.mjs': "\nEd.register({ backend: 'cm',\n             make: view => view.buf.opt('a.enabled') ? [] : [],\n             reconfOpts: [ 'a.enabled' ] })\n" })
       equal(res.length, 0, res.join('\n'))
     })

// The break the row names: an opt the decoration is built from, declared and
// shown, with no listener behind it.
test('check', 'an unlisted opt read by make is reported with its file',
     () => {
       let res

       res = checkFiles({ 'ext/x/x.mjs': "\nEd.register({ backend: 'cm',\n             make: view => view.buf.opt('a.enabled') && view.buf.opt('a.extra') ? [] : [],\n             reconfOpts: [ 'a.enabled' ] })\n" })
       equal(found(res), 'a.extra')
       equal(res[ 0 ].startsWith('ext/x/x.mjs:'), true, 'and names the file: ' + res[ 0 ])
       equal(res[ 0 ].includes('reconfOpts has [ a.enabled ]'), true, 'and what it has: ' + res[ 0 ])
     })

test('check', 'the `make,` shorthand reads the function declared in the file',
     () => {
       let res

       res = checkFiles({ 'ext/x/x.mjs': "\nfunction make\n(view) {\n  return view.buf.opt('a.one') && view.buf.opt('a.two') ? [] : []\n}\n\nEd.register({ backend: 'cm',\n             make,\n             reconfOpts: [ 'a.one' ] })\n" })
       equal(found(res), 'a.two')
     })

test('check', 'the `make: name,` spelling reads that function',
     () => {
       let res

       res = checkFiles({ 'ext/x/x.mjs': "\nfunction build\n(view) {\n  return view.buf.opt('a.one') ? [] : []\n}\n\nEd.register({ backend: 'cm',\n             make: build,\n             reconfOpts: [ 'a.two' ] })\n" })
       equal(found(res), 'a.one')
     })

test('check', 'an inline make method is read too',
     () => {
       let res

       res = checkFiles({ 'ext/x/x.mjs': "\nEd.register({ backend: 'cm',\n             make\n             (view) {\n               return view.buf.opt('a.one') ? [] : []\n             },\n             reconfOpts: [ 'a.two' ] })\n" })
       equal(found(res), 'a.one')
     })

// A spec with no reconfOpts has no listener to disagree with, so it is outside
// the surface rather than an offender -- reporting it would drown the real rows.
test('check', 'a spec with no reconfOpts is outside the surface',
     () => {
       let res

       res = checkFiles({ 'ext/x/x.mjs': "\nEd.register({ backend: 'cm',\n             make: view => view.buf.opt('a.enabled') ? [] : [] })\n" })
       equal(res.length, 0, res.join('\n'))
     })

// The tree gate. Before this change the scan reported
// ext/blank-lines/blank-lines.mjs reading `blankLines.includeActiveLine` with
// only `blankLines.enabled` listed; the row that filed it is what the Options
// page was showing and doing nothing about.
test('tree', 'every opt a wext make reads is in its reconfOpts',
     () => {
       let root, res

       root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
       res = offenders(root)
       equal(res.length, 0, res.join('\n'))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
