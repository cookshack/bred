import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'

// doc/Globals.md is the map of the tree's singletons: every `### `Mod.name()``
// section names a symbol and a `**Location**` that is supposed to serve it, and
// the Related Files table lists the modules behind it.
//
// The doc is a page a reader opens to find the code, so a location that does not
// export the name is worse than no page at all: it sends them to a file that
// cannot answer, and nothing in the tree notices. The row this was written for
// (ch47) had three: `Em.root` was never an export of js/em.mjs, and the two
// `*current()` entries named the lowercase implementation files (js/pane.mjs,
// js/area.mjs) while the exports are on the caps modules (js/Pane.mjs,
// js/Area.mjs). The table also listed `main.mjs` at the repository root, which is
// `js/main.mjs`.
//
// Two rules, both one sentence:
//   - a documented global's Location must be a file that exports its name;
//   - a Related Files path must exist.
//
// It reads the doc and the source as text rather than importing them: the
// surface is every module the page can name, and importing them would need the
// app. The export spellings are the ones the tree writes (`export` on its own
// line, the same-line form, and `export { x } [from]`).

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

// The names a module exports, as the tree spells them.
function exportsOf
(text) {
  let names, m

  names = new Set()
  // `export` alone on its line is this tree's style; the same-line form exists too.
  for (m of text.matchAll(/^export\s*\n(?:async\s+)?(?:function|let|const)\s+([\w$]+)/gm))
    names.add(m[1])
  for (m of text.matchAll(/^export\s+(?:async\s+)?(?:function|let|const)\s+([\w$]+)/gm))
    names.add(m[1])
  // `export { a, b as c }` and the re-export `export { x } from './y.mjs'`.
  // The local name is the one a caller writes, so `as` keeps the left side.
  for (m of text.matchAll(/^export\s*\{([^}]*)\}/gm))
    m[1].split(',').forEach(p => {
                              let local

                              local = p.trim().split(/\s+as\s+/)[0].trim()
                              if (local.length)
                                names.add(local)
                            })
  return names
}

// One `### `Mod.name(...)`` section and the Location that follows it.
function sections
(text) {
  let out, lines, cur, i

  out = []
  lines = text.split('\n')
  cur = null
  i = 0
  while (i < lines.length) {
    let m

    m = /^### `([\w$]+)\.([\w$]+)/.exec(lines[i])
    if (m) {
      cur = { module: m[1], symbol: m[2], heading: lines[i].slice(4), location: '', at: 0 }
      out.push(cur)
      i += 1
      continue
    }
    if (cur && (cur.location.length == 0)) {
      m = /^\*\*Location\*\*: `([^`]+)`/.exec(lines[i])
      if (m) {
        let at

        at = m[1].lastIndexOf(':')
        cur.location = (at > 0) ? m[1].slice(0, at) : m[1]
        cur.at = (at > 0) ? Number(m[1].slice(at + 1)) : 0
      }
    }
    i += 1
  }
  return out
}

// The files the Related Files table names.
function relatedPaths
(text) {
  let out, re, m

  out = []
  re = /^\| `([^`]+)` \|/gm
  while ((m = re.exec(text)))
    out.push(m[ 1 ])
  return out
}

// A documented symbol whose Location does not serve it: `ch47` had three of
// these, so the check names each one rather than only counting them.
function unanswered
(spec) {
  let out

  out = []
  sections(spec.doc).forEach(s => {
                               let file

                               if (s.location.length == 0) {
                                 out.push(s.heading + ': no Location')
                                 return
                               }
                               file = spec.files[ s.location ]
                               if (file == undefined) {
                                 out.push(s.heading + ': Location ' + s.location + ' does not exist')
                                 return
                               }
                               if (exportsOf(file).has(s.symbol) == 0)
                                 out.push(s.heading + ': ' + s.location + ' does not export ' + s.symbol)
                             })
  return out
}

function absentPaths
(spec) {
  return relatedPaths(spec.doc).filter(p => Fs.existsSync(Path.join(root, p)) == 0)
}

// The doc and every js module it can name, read once. Whether a non-module path
// exists is asked of the filesystem: an HTML entry file is not in the map.
//
// The walk is name-first and tolerant: the tree keeps provisioned symlinks whose
// target need not be mounted in every checkout (`codemirror-src` points at
// `../codemirror`), and a stat on one throws ENOENT. A file this cannot read is
// simply not part of the surface.
function surface
() {
  let doc, files

  doc = read('doc/Globals.md')
  files = {}
  {
    let dirs, i

    dirs = [ '.', 'js', 'ext', 'bin', 'test' ]
    i = 0
    while (i < dirs.length) {
      let dir

      dir = Path.join(root, dirs[ i ])
      if (Fs.existsSync(dir))
        Fs.readdirSync(dir).forEach(name => {
                                      let p

                                      if (name.endsWith('.mjs') == 0)
                                        return
                                      p = Path.join(dir, name)
                                      try {
                                        if (Fs.statSync(p).isFile()) {
                                          let rel

                                          rel = Path.relative(root, p).split(Path.sep).join('/')
                                          files[ rel ] = Fs.readFileSync(p, 'utf8')
                                        }
                                      }
                                      catch {
                                        // a dangling symlink or an unreadable file is not this page's surface
                                      }
                                    })
      i += 1
    }
  }
  return { doc, files }
}

test('scan', 'reads the doc, its sections and its modules',
     () => {
       let spec, s

       spec = surface()
       s = sections(spec.doc)
       equal(s.length >= 5, true, 'the doc has its singleton sections')
       equal(s.some(x => x.symbol == 'current'), true, 'a current() section is read')
       equal(exportsOf(spec.files[ 'js/win.mjs' ]).has('current'), true,
             'and the export spelling of js/win.mjs is read')
       equal(exportsOf(spec.files[ 'js/Pane.mjs' ]).has('current'), true,
             'including a re-export from another module')
     })

test('page', 'every documented global is exported by the file its Location names',
     () => {
       let names

       names = unanswered(surface())
       equal(names.length, 0, 'these send a reader to a module that cannot answer: ' + names.join('; '))
     })

test('page', 'every related file path exists',
     () => {
       let names

       names = absentPaths(surface())
       equal(names.length, 0, 'these Related Files do not exist: ' + names.join(', '))
     })

// A planted stale entry is caught and named, so the rule is shown to be able to
// fail rather than only ever passing.
test('page', 'a Location that does not export its symbol is named',
     () => {
       let names

       names = unanswered({ doc: '### `Em.root`\n\n**Location**: `js/em.mjs:23`\n',
                            files: { 'js/em.mjs': 'export\nfunction make\n() {}\n' } })
       equal(names.length, 1, 'one stale entry')
       equal(names[ 0 ].includes('js/em.mjs does not export root'), true, names[ 0 ])
     })

// And a real one passes: the rule is about the export, not about the spelling of
// the heading or a line number that has moved.
test('page', 'a served symbol passes wherever its line number now is',
     () => {
       let names

       names = unanswered({ doc: '### `Win.current()`\n\n**Location**: `js/win.mjs:1`\n',
                            files: { 'js/win.mjs': 'export\nfunction current\n() {\n}\n' } })
       equal(names.length, 0, names.join('; '))
     })

test('page', 'a Related Files path that does not exist is named',
     () => {
       let names

       names = absentPaths({ doc: '| File | Purpose |\n|------|---------|\n| `main.mjs` | x |\n',
                             files: { 'js/main.mjs': '' } })
       equal(names.length, 1)
       equal(names[ 0 ], 'main.mjs')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
