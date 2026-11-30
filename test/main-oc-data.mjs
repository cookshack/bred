import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import { findDataDir } from '../js/main-oc-data.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// A throwaway store tree: `<base>/code-data-<version>/<dir>`.
function tree
(dirs) {
  let base

  base = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-ocdata-'))
  dirs.forEach(d => Fs.mkdirSync(Path.join(base, d), { recursive: true }))
  return base
}

tests = {}

// Searching a session store must not create one: a directory that has never
// spawned a server has no sessions, and the old path made an empty tree for it
// on every search.
test('findDataDir', 'does not create a directory that is not there',
     () => {
       let base, out

       base = tree([])
       out = findDataDir('/nowhere', base)
       equal(out, undefined)
       equal(Fs.readdirSync(base).length, 0, 'and leaves the tree alone')
       Fs.rmSync(base, { recursive: true, force: true })
     })

test('findDataDir', 'returns the current version directory when it exists',
     () => {
       let base, out, version

       version = JSON.parse(Fs.readFileSync(new URL('../ext/code/lib/opencode/version.json', import.meta.url), 'utf8')).version
       base = tree([ 'code-data-' + version + '/w' ])
       out = findDataDir('/w', base)
       equal(out, Path.join(base, 'code-data-' + version + '/w'))
       Fs.rmSync(base, { recursive: true, force: true })
     })

// Sessions written before a version bump live in the older directory; a search
// should read them rather than treat the store as missing.
test('findDataDir', 'falls back to an older version directory',
     () => {
       let base, out

       base = tree([ 'code-data-1.0.0/w' ])
       out = findDataDir('/w', base)
       equal(out, Path.join(base, 'code-data-1.0.0/w'))
       Fs.rmSync(base, { recursive: true, force: true })
     })

test('findDataDir', 'prefers the current version over an older one',
     () => {
       let base, out, version

       version = JSON.parse(Fs.readFileSync(new URL('../ext/code/lib/opencode/version.json', import.meta.url), 'utf8')).version
       base = tree([ 'code-data-1.0.0/w', 'code-data-' + version + '/w' ])
       out = findDataDir('/w', base)
       equal(out, Path.join(base, 'code-data-' + version + '/w'))
       Fs.rmSync(base, { recursive: true, force: true })
     })

test('findDataDir', 'rejects a relative path',
     () => {
       let threw

       threw = 0
       try {
         findDataDir('relative', tree([]))
       }
       catch {
         threw = 1
       }
       equal(threw, 1, 'a store path is absolute or it is a mistake')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
