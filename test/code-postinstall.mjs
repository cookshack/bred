import { equal } from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'

// ext/code's postinstall vendors @opencode/client into lib/opencode, which is
// generated and gitignored, and ext/code/package.json runs it as
//
//     "postinstall": "bin/postinstall && touch .READY"
//
// so the exit status is the only thing npm reads: a script that fails and exits
// 0 marks the extension installed with no client in the tree. The old script
// deleted lib/opencode first and copied second, and its last command was the
// `echo` that writes version.json, so a missing client left the previous lib
// gone, an empty new one in its place, and exit 0 -- no diff to see (lib/ is
// gitignored) and no error to read.
//
// The three states below are the contract: a complete client is vendored, and
// a client that cannot be vendored (absent, or with no version to record) fails
// and leaves the lib the tree already had. The test runs the repository's own
// script with a scratch cwd, because the script's paths are relative to the
// extension directory.

let script, tests

tests = {}

script = Path.resolve(Path.dirname(new URL(import.meta.url).pathname), '..', 'ext', 'code', 'bin', 'postinstall')

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// A scratch extension directory with an install already in it: `lib/opencode`
// holds a marker file that only a run that replaced the lib can remove.
function scratch
() {
  let dir

  dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-code-postinstall-'))
  Fs.mkdirSync(Path.join(dir, 'lib', 'opencode'), { recursive: true })
  Fs.writeFileSync(Path.join(dir, 'lib', 'opencode', 'old.mjs'), 'old\n')
  return dir
}

// The node_modules the script vendors from: `ok` has dist and a version,
// `noversion` has dist and a package.json without one, `none` has no client at
// all (a tree whose install ran before the dependency was added, or one where
// npm could not fetch it).
function client
(dir, state) {
  let at

  at = Path.join(dir, 'node_modules', '@opencode', 'client')
  if (state == 'none')
    return
  Fs.mkdirSync(Path.join(at, 'dist'), { recursive: true })
  Fs.writeFileSync(Path.join(at, 'dist', 'index.mjs'), 'export const newClient = 1\n')
  if (state == 'noversion')
    Fs.writeFileSync(Path.join(at, 'package.json'), '{ "name": "@opencode/client" }\n')
  else
    Fs.writeFileSync(Path.join(at, 'package.json'), '{ "name": "@opencode/client", "version": "2.4.4" }\n')
}

// The scratch tree and the run against it, for one client state.
function install
(state) {
  let dir, res

  dir = scratch()
  client(dir, state)
  res = spawnSync('bash', [ script ], { cwd: dir, encoding: 'utf8' })
  return { dir, res }
}

function exists
(dir, rel) {
  return Fs.existsSync(Path.join(dir, rel)) ? 1 : 0
}

function read
(dir, rel) {
  return Fs.readFileSync(Path.join(dir, rel), 'utf8')
}

function clean
(dir) {
  Fs.rmSync(dir, { recursive: true, force: true })
}

test('postinstall', 'a complete client is vendored and the old lib is replaced',
     () => {
       let { dir, res } = install('ok')

       try {
         equal(res.status, 0, 'a complete client must install: ' + res.stderr)
         equal(exists(dir, 'lib/opencode/index.mjs'), 1, 'the client was not copied')
         equal(read(dir, 'lib/opencode/index.mjs'), 'export const newClient = 1\n',
               'the copied client is not the source')
         equal(exists(dir, 'lib/opencode/old.mjs'), 0, 'the old lib was kept')
         equal(read(dir, 'lib/opencode/package.json'), '{ "type": "module" }\n',
               'package.json is not the module marker')
         equal(read(dir, 'lib/opencode/version.json'), '{ "version": "2.4.4" }\n',
               'version.json does not name the client version')
       }
       finally {
         clean(dir)
       }
     })

test('postinstall', 'a missing client fails and keeps the previous lib',
     () => {
       let { dir, res } = install('none')

       try {
         // The deletion is asserted first: it is the damage, and it is what the
         // red run has to name.
         equal(exists(dir, 'lib/opencode/old.mjs'), 1,
               'the previous lib was deleted by a run that had nothing to replace it with')
         equal(res.status == 0, false,
               'a missing client must exit non-zero, not mark the extension installed')
         equal(res.stderr.includes('node_modules/@opencode/client'), true,
               'the failure must name the missing client, got: ' + res.stderr)
         equal(exists(dir, 'lib/opencode/version.json'), 0,
               'a version was written from a client that is not there')
       }
       finally {
         clean(dir)
       }
     })

test('postinstall', 'a client with no version fails and keeps the previous lib',
     () => {
       let { dir, res } = install('noversion')

       try {
         equal(exists(dir, 'lib/opencode/old.mjs'), 1,
               'the previous lib was replaced by a copy whose version is unknown')
         equal(res.status == 0, false, 'an unreadable version must exit non-zero')
         equal(exists(dir, 'lib/opencode/index.mjs'), 0, 'the incomplete copy was moved into place')
       }
       finally {
         clean(dir)
       }
     })

test('postinstall', 'a successful run leaves no partial copy behind',
     () => {
       let { dir, res } = install('ok')

       try {
         equal(res.status, 0, 'a complete client must install: ' + res.stderr)
         equal(exists(dir, 'lib/opencode.new'), 0, 'the staging directory was left beside the lib')
       }
       finally {
         clean(dir)
       }
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
