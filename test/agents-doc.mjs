import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'

// AGENTS.md is the page every agent opens before it touches the tree, and it is
// where a worker is told what to run and where a thing lives. A path it gives
// that has nothing at it spends a turn: the reader goes to look, finds nothing,
// and then has to work out from the surroundings what the page meant.
//
// One was dead when this was written: the ext/code section said the client is
// copied into `ext/code/lib/opencode/` by `bin/postinstall`, and the vendoring
// script is `ext/code/bin/postinstall` -- bin/ has no such file. The rename was
// silent because nothing read the page.
//
// The rule is one sentence: **every bin/, js/, ext/, css/, doc/, test/ or
// docker/ path AGENTS.md names exists in the tree.** Two shapes are not path
// claims and are not read:
//
//   - a glob names a family, not a file (`ext/*/lib`, `test/*e2e*.mjs`);
//   - a node_modules path is there only after an install, so a fresh clone
//     would fail an honest page.
//
// test/files-doc.mjs pins Files.md's function bullets, test/globals-doc.mjs and
// test/dependencies-doc.mjs pin the other pages' names. This is the same rule
// for the file every agent reads first.

let root, tests, dirs

tests = {}
dirs = [ 'bin', 'js', 'ext', 'css', 'doc', 'test', 'docker' ]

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

// Every tree path the page names, in page order, each once. The lookbehind
// keeps `bin/loop.mjs` from being read out of `./bin/loop.mjs`, and the
// lookahead stops at the first character a path cannot hold.
export
function paths
(text) {
  let out, re, m

  out = []
  re = new RegExp('(?:^|[\\s`\'"([])((?:' + dirs.join('|') + ')/[A-Za-z0-9._\\-/@]+)', 'g')
  while ((m = re.exec(text))) {
    let p

    p = m[ 1 ].replace(/[.,)`'"\]]+$/, '').replace(/\/+$/, '')
    if (p.includes('*') || p.includes('/node_modules/') || p.startsWith('node_modules'))
      continue
    if (out.includes(p) == 0)
      out.push(p)
  }
  return out
}

// The named paths the tree does not have, one line each.
export
function drift
(spec) {
  let out, named

  out = []
  named = paths(spec.doc)
  for (let p of named)
    if (Fs.existsSync(Path.join(spec.root, p)) == 0)
      out.push(p + ' is named in AGENTS.md and is not in the tree')
  return out
}

function surface
() {
  return { root, doc: read('AGENTS.md') }
}

test('scan', 'reads the tree paths and skips globs and node_modules',
     () => {
       let got

       got = paths('run `bin/loop.mjs pick` and `doc/Loop-prompt.md`, see `ext/*/lib`,\n' +
                   'and `node_modules/@cookshack/eslint-config/index.js`.\n')
       equal(got.join(','), 'bin/loop.mjs,doc/Loop-prompt.md', 'a glob and a vendored path are not claims')
       equal(paths('See `js/ext.mjs`. Also bin/code.').join(','), 'js/ext.mjs,bin/code',
             'a trailing period is not part of the path')
       equal(paths('`ext/code/lib/opencode/` holds it').join(','), 'ext/code/lib/opencode',
             'a directory is read without its slash')
       equal(paths('js/a.mjs, and again js/a.mjs').join(','), 'js/a.mjs', 'a repeat is one path')
       equal(paths('./bin/code and ../js/ext.mjs').length, 0, 'a relative path is not a tree path')
     })

// The planted copy below is the drift this row was written for, so the rule is
// shown able to fail rather than only ever passing.
test('page', 'a path AGENTS.md names that the tree does not have is named',
     () => {
       let dir, got, doc

       dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'agents-doc-'))
       Fs.mkdirSync(Path.join(dir, 'bin'), { recursive: true })
       Fs.writeFileSync(Path.join(dir, 'bin', 'code'), '')
       doc = 'Run `bin/code`, and the copy is done by `bin/postinstall`.\n'
       got = drift({ root: dir, doc })
       Fs.rmSync(dir, { recursive: true, force: true })
       equal(got.length, 1, got.join('; '))
       equal(got[ 0 ].includes('bin/postinstall'), true, got[ 0 ])
     })

test('page', 'every path AGENTS.md names exists in the tree',
     () => {
       let names

       names = drift(surface())
       equal(names.length, 0,
             'AGENTS.md names paths that are not in the tree: ' + names.join('; '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
