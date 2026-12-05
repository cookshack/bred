import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

// A `data-*` attribute is written for something to read: a `dataset.x`, a
// `getAttribute('data-x')`, a `['data-x']` lookup or a `[data-x=…]` selector.
// When nothing reads one, the element carries a claim about what can be done
// with it -- and `ext/assist/assist.mjs` set `data-col` on every caller row
// beside `data-line`, while the command that row dispatches (`open link` ->
// `Open.link(path, line)`) takes a line and no column at all. It read as a jump
// to a column that nothing could honour.
//
// The rule is stated rather than counted: every attribute this module writes is
// read somewhere in `js/` or `ext/`. It is the attribute half of the "a written
// surface with no reader" shape ch296-ch305 were filed for.

let tests, repoRoot

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}
repoRoot = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')

// Every `.mjs` under `dir`, skipping the vendored trees: they are somebody
// else's source and no reader of ours can be in one.
function sourceFiles
(dir, out) {
  out = out || []
  for (let e of Fs.readdirSync(Path.join(repoRoot, dir), { withFileTypes: 1 })) {
    let rel

    rel = Path.join(dir, e.name)
    if (e.isDirectory()) {
      // `init` is the user's own startup extension: its module is normally a
      // symlink into a private checkout, absent here.
      if ([ 'lib', 'node_modules', 'gen', 'dist', 'coverage', 'verify-land', 'init' ].includes(e.name) || e.name.startsWith('.'))
        continue
      sourceFiles(rel, out)
      continue
    }
    if (e.name.endsWith('.mjs'))
      out.push(rel)
  }
  return out
}

// `dataset.camelCase` in the source names the attribute `data-camel-case`, which
// is how a DOM write and a read are spelled.
function dash
(s) {
  return s.replace(/[A-Z]/g, c => '-' + c.toLowerCase())
}

// The data-* names one file writes, as `['data-x']` literals. A name built at
// run time cannot be judged from the source and is not this rule's.
export
function written
(text) {
  let out

  out = new Set()
  for (let m of text.matchAll(/'((?:data)-[a-z0-9-]+)'\s*:/g))
    out.add(m[ 1 ])
  for (let m of text.matchAll(/dataset\.([A-Za-z]\w*)\s*(?:=(?!=)|\+=)/g))
    out.add('data-' + dash(m[ 1 ]))
  return out
}

// Whether `text` reads `name`, in any of the ways the tree does.
export
function reads
(text, name) {
  let short, escaped

  short = name.replace(/^data-/, '')
  escaped = name.replace(/-/g, '\\-')
  return [ new RegExp('dataset\\.\\w*' + short.replace(/-/g, '') + '\\b', 'i'),
           new RegExp('dataset\\.' + escaped + '\\b'),
           new RegExp('getAttribute\\(\\s*[\'"]' + escaped + '[\'"]'),
           new RegExp('\\[\\s*' + escaped + '\\s*[=\\]]'),
           new RegExp('\\[\\s*[\'"]' + escaped + '[\'"]\\s*\\]'),
           // an attribute selector inside a query: '[data-x=…]' or '[data-x]'
           new RegExp('[\'"][^\'"]*\\[' + escaped + '[=\\]]') ].some(re => re.test(text))
}

// The names a module writes that the rest of the tree never reads, as
// `{ name, file }`, so a failure names the attribute and where it is set.
export
function unread
(writerFile) {
  let text, others

  text = Fs.readFileSync(Path.join(repoRoot, writerFile), 'utf8')
  others = [ ...sourceFiles('js'), ...sourceFiles('ext') ]
    .filter(f => (f == writerFile) == 0)
    .map(f => Fs.readFileSync(Path.join(repoRoot, f), 'utf8'))
  return [ ...written(text) ].filter(name => others.some(t => reads(t, name)) == 0)
    .map(name => ({ name, file: writerFile }))
}

test('attrs', 'every data-* the assist sidebar writes is read somewhere',
     () => {
       let bad

       bad = unread('ext/assist/assist.mjs')
       equal(bad.length, 0, 'written and unread: ' + bad.map(b => b.name + ' (' + b.file + ')').join(', '))
     })

// A rule that cannot see its own surface reports success. `data-path` is the
// attribute the assist rows do use, so a scan that reads nothing would fail
// here rather than pass the test above for the wrong reason.
test('attrs', 'the reader scan finds an attribute the sidebar really uses',
     () => {
       let readers

       readers = [ ...sourceFiles('js'), ...sourceFiles('ext') ]
         .filter(f => (f == 'ext/assist/assist.mjs') == 0)
         .map(f => Fs.readFileSync(Path.join(repoRoot, f), 'utf8'))
       equal(readers.some(t => reads(t, 'data-path')), true,
             'no reader of data-path was found, so an unread attribute cannot be detected')
     })

// The write side is what the rule above is about, so an empty answer there
// would make it pass whatever the module did.
test('attrs', 'the write scan finds the attributes the sidebar sets',
     () => {
       let names

       names = written(Fs.readFileSync(Path.join(repoRoot, 'ext/assist/assist.mjs'), 'utf8'))
       equal(names.has('data-path'), true, 'data-path is written by the caller rows')
       equal(names.has('data-run'), true, 'data-run is written by the mode line')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
