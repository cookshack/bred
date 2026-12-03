import { equal } from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import Url from 'node:url'

// `search files` runs `bin/sr`, which pipes `find`'s list of files into `xargs
// grep`. `xargs` with no `-0` splits its input on whitespace, so a path holding
// a space arrives at grep as two words: `./a b.txt` becomes `a` and `b.txt`, and
// grep reports both as files it cannot open. The names were reported to
// /dev/null, so the only trace was a result list quietly missing a file.
//
// The bin is run against a directory built for the test rather than the
// checkout: the checkout has no file with a space in it, and a test that
// depends on one would be a test of the tree.

let sr, tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function scratch
() {
  return Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-sr-'))
}

function write
(dir, name, text) {
  let path

  path = Path.join(dir, name)
  Fs.mkdirSync(Path.dirname(path), { recursive: true })
  Fs.writeFileSync(path, text)
}

// Run bin/sr the way the extension does: needle, recurse (0/1), regex (0/1),
// from `dir`. Returns its non-empty stdout lines.
function run
(dir, needle, recurse, regex) {
  let res

  res = spawnSync(sr, [ needle, String(recurse), String(regex) ],
                  { cwd: dir, encoding: 'utf8' })
  return (res.stdout || '').split('\n').filter(l => l.length)
}

// Run `cb` against a fresh directory, and take it away whatever happens.
function inScratch
(cb) {
  let dir

  dir = scratch()
  try {
    return cb(dir)
  }
  finally {
    Fs.rmSync(dir, { recursive: true, force: true })
  }
}

tests = {}

sr = Url.fileURLToPath(new URL('../bin/sr', import.meta.url))

test('sr', 'a file whose name holds a space is searched',
     () => {
       let lines

       lines = inScratch(dir => {
                           write(dir, 'plain.txt', 'needle here\n')
                           write(dir, 'a b.txt', 'needle here\n')
                           return run(dir, 'needle', 0, 1)
                         })
       equal(lines.length, 2, 'sr answered:\n' + lines.join('\n'))
       equal(lines.some(l => l.includes('a b.txt:')), true,
             'the file with a space in its name is missing:\n' + lines.join('\n'))
     })

test('sr', 'a file inside a directory whose name holds a space is searched',
     () => {
       let lines

       lines = inScratch(dir => {
                           write(dir, 'My Project/notes.txt', 'needle deep\n')
                           write(dir, 'plain.txt', 'needle here\n')
                           return run(dir, 'needle', 1, 1)
                         })
       equal(lines.some(l => l.includes('My Project/notes.txt:')), true,
             'the file under a spaced dir is missing:\n' + lines.join('\n'))
     })

// The regex form takes a different branch of the same pipeline, so the fix has
// to hold on both.
test('sr', 'a spaced name is searched in regex mode too',
     () => {
       let lines

       lines = inScratch(dir => {
                           write(dir, 'a b.txt', 'needle here\n')
                           return run(dir, 'need.e', 0, 1)
                         })
       equal(lines.length, 1, 'sr answered:\n' + lines.join('\n'))
       equal(lines[0].startsWith('./a b.txt:'), true,
             'the matched line does not name the spaced file: ' + lines[0])
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
