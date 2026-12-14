import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import Zlib from 'node:zlib'
import * as Diff from '../lib/diff.js'
import * as MainFile from '../js/main-file.mjs'
import * as U from '../js/common-util.mjs'

let sends, tests, tmp

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name,
                      cb: async () => {
                        tmp = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-test-'))
                        try {
                          await cb()
                        }
                        finally {
                          Fs.rmSync(tmp, { recursive: true, force: true })
                        }
                      } })
}

function fakeE
() {
  sends = []
  return { sender: { send: (ch, data) => sends.push({ ch, data }) } }
}

function lastSend
() {
  return sends.at(-1).data
}

// A handler's reply as the renderer receives it. Electron carries a handler's
// payload across the IPC boundary with structured clone, which keeps an Error's
// standard properties (message, stack, name) and drops the rest, so `code` only
// arrives when the handler put it in a plain object. Callers branch on
// `err.code` (js/dir-ops.mjs's copy/rename, js/ed.mjs vsave, js/man.mjs,
// js/vc.mjs), so a reply that loses it is one they cannot read.
function acrossIpc
(obj) {
  return structuredClone(obj)
}

async function send
(handler, args) {
  let e, i

  e = fakeE()
  handler(e, 'ch', args)
  // wait for a reply instead of a fixed delay, which can be too short under load
  for (i = 0; (i < 200) && (sends.length == 0); i++)
    await new Promise(r => setTimeout(r, 5))
  await new Promise(r => setTimeout(r, 5))
  return lastSend()
}

function tmpFile
(name, content) {
  let path

  path = Path.join(tmp, name)
  if (content == undefined)
    return path
  Fs.writeFileSync(path, content)
  return path
}

tests = {}

test('onExists', 'existing file',
     async () => {
       let path

       path = tmpFile('a.txt', 'x')
       equal((await send(MainFile.onExists, path)).exists, true)
     })

test('onExists', 'missing file',
     async () => {
       let path

       path = Path.join(tmp, 'nope')
       equal((await send(MainFile.onExists, path)).exists, false)
     })

test('onGet', 'reads text file',
     async () => {
       let got, path

       path = tmpFile('a.txt', 'hi\n')
       got = await send(MainFile.onGet, [ path, 0 ])
       equal(got.data, 'hi\n')
       equal(got.realpath, path)
       equal(got.stat.isFile(), true)
     })

// Every read branch answers a failure the same way, because the renderer
// classifies it by `err.code`: js/recent.mjs reads a missing recents store as
// "no recents" and not "could not be read" (ch98). Structured clone keeps an
// Error's message and drops the rest, so `{ err }` with the raw Error arrives as
// an error the renderer cannot read a code from -- the plain, compressed and raw
// reads each did exactly that.
test('onGet', 'missing file returns err with its code',
     async () => {
       let got

       got = await send(MainFile.onGet, [ Path.join(tmp, 'nope'), 0 ])
       equal(got.err ? 1 : 0, 1)
       equal(acrossIpc(got).err.code, 'ENOENT', 'the renderer reads err.code, so it has to arrive')
     })

test('onGet', 'a missing compressed file returns err with its code',
     async () => {
       let got

       got = await send(MainFile.onGet, [ Path.join(tmp, 'nope.gz'), 0 ])
       equal(got.err ? 1 : 0, 1)
       equal(acrossIpc(got).err.code, 'ENOENT', 'the compressed read classifies its failure too')
     })

test('onGet', 'a missing raw file returns err with its code',
     async () => {
       let got

       got = await send(MainFile.onGet, [ Path.join(tmp, 'nope.bin'), 1 ])
       equal(got.err ? 1 : 0, 1)
       equal(acrossIpc(got).err.code, 'ENOENT', 'the hex view\'s read classifies its failure too')
     })

test('onGet', 'reads gz compressed',
     async () => {
       let got, path

       path = tmpFile('a.gz')
       Fs.writeFileSync(path, Zlib.gzipSync('hello'))
       got = await send(MainFile.onGet, [ path, 0 ])
       equal(got.data, 'hello')
     })

// A .tgz is gzip too, and the compressed branch is the only read that
// decompresses. Its gate is `U.compressedExt`, whose list held only '.gz', so a
// .tgz took the plain utf8 read and arrived as the gzip bytes decoded as text:
// every byte in 0x80..0xff became U+FFFD and the buffer showed mojibake instead
// of the file. `decompress` already named '.tgz' in its own test, which is what
// said the two halves were meant to agree.
test('onGet', 'reads tgz compressed',
     async () => {
       let got, path

       path = tmpFile('a.tgz')
       Fs.writeFileSync(path, Zlib.gzipSync('hello tgz\n'))
       got = await send(MainFile.onGet, [ path, 0 ])
       equal(got.data, 'hello tgz\n', 'a .tgz is gzip, so it is decompressed like a .gz')
     })

// The suffix test lowercases through both halves, so a gzip file reached by an
// upper-case name is the same file; a suffix list that is compared case
// sensitively here and case-insensitively there is the same split that hid .tgz.
test('onGet', 'reads an upper-case compressed suffix',
     async () => {
       let got, path

       path = tmpFile('A.TGZ')
       Fs.writeFileSync(path, Zlib.gzipSync('upper\n'))
       got = await send(MainFile.onGet, [ path, 0 ])
       equal(got.data, 'upper\n')
     })

// The read's gate and the renderer's suffix strip have to be one list, or a name
// one of them knows is a file the other routes wrong: `.tgz` was named here and
// not in `U.compressedExt`, so a `.md.tgz` was decompressed into markdown text
// and then opened as suffix `tgz` -- no language, so plain text, and the archive
// handed to the shell. This asks the shared list which suffixes exist and drives
// each through the read, so the test follows the list instead of copying it.
test('onGet', 'decompresses every suffix the shared list names',
     async () => {
       let candidates, named, suffix

       candidates = [ '.gz', '.tgz' ]
       named = candidates.filter(s => U.compressedExt('a.txt' + s))
       // The list has to name the archive suffix the renderer must see through,
       // which is the split this row is about.
       equal(named.includes('.tgz'), true, 'compressedExt names .tgz, so the renderer can strip it')
       for (suffix of named) {
         let got, path

         path = tmpFile('a.txt' + suffix)
         Fs.writeFileSync(path, Zlib.gzipSync('shared\n'))
         got = await send(MainFile.onGet, [ path, 0 ])
         equal(got.data, 'shared\n', suffix + ' is named by compressedExt, so the read decompresses it')
       }
     })

// `raw` is the hex view's read: it draws one column per byte, so it needs the
// bytes on disk -- including the ones that are not UTF-8 -- and for a compressed
// file it wants the compressed bytes, because those are what it draws. The
// branch only skipped the decompression and still read with 'utf8', so every
// byte in 0x80..0xff arrived as U+FFFD and the view drew twelve bytes where the
// file had nine.
test('onGet', 'raw asks for the bytes and leaves them alone',
     async () => {
       let bytes, got, path

       bytes = Buffer.from([ 0x1f, 0x8b, 0x08, 0x00, 0xff, 0xfe, 0x80, 0x00, 0x41 ])
       path = tmpFile('a.bin', bytes)
       got = acrossIpc(await send(MainFile.onGet, [ path, 1 ]))
       equal(got.data instanceof Uint8Array, true, 'a raw read is bytes, not a string')
       equal(Buffer.from(got.data).equals(bytes), true, 'every byte survives')
     })

test('onSave', 'writes text file',
     async () => {
       let path

       path = Path.join(tmp, 'out.txt')
       await send(MainFile.onSave, [ path, 'world' ])
       equal(Fs.readFileSync(path, 'utf8'), 'world')
     })

// The other half of the hex view's save: a Uint8Array is already the file's
// content, so it is written as-is. Compressing it for a .gz path would gzip the
// compressed bytes the view is showing and change the file on an unchanged save.
test('onSave', 'bytes are written as-is, not compressed for a .gz path',
     async () => {
       let bytes, path

       bytes = Buffer.from([ 0x1f, 0x8b, 0x08, 0x00, 0x00 ])
       path = Path.join(tmp, 'out.gz')
       await send(MainFile.onSave, [ path, new Uint8Array(bytes) ])
       equal(Fs.readFileSync(path).equals(bytes), true)
     })

test('onSave', 'gz compresses',
     async () => {
       let path

       path = Path.join(tmp, 'out.gz')
       await send(MainFile.onSave, [ path, 'world' ])
       equal(Zlib.gunzipSync(Fs.readFileSync(path)).toString(), 'world')
     })

// The save half of the .tgz read: a path the read gunzips is one the save has to
// gzip, or editing a .tgz writes plain text it can no longer read back.
test('onSave', 'tgz compresses',
     async () => {
       let path

       path = Path.join(tmp, 'out.tgz')
       await send(MainFile.onSave, [ path, 'world' ])
       equal(Zlib.gunzipSync(Fs.readFileSync(path)).toString(), 'world')
     })

test('onStat', 'stat file',
     async () => {
       let got, path

       path = tmpFile('a.txt', 'x')
       got = await send(MainFile.onStat, path)
       equal(got.data.isFile(), true)
       equal(got.link, undefined)
     })

test('onStat', 'missing file returns err',
     async () => {
       let got

       got = await send(MainFile.onStat, Path.join(tmp, 'nope'))
       equal(got.err ? 1 : 0, 1)
       // `dir-ops`/`ed`/`man`/`vc` tell a missing file from a failed stat by
       // `err.code`, so it has to survive the trip to the renderer.
       equal(acrossIpc(got).err.code, 'ENOENT')
     })

test('onStat', 'symlink to a dir resolves the target',
     async () => {
       let got, link, target

       target = Path.join(tmp, 'd')
       Fs.mkdirSync(target)
       link = Path.join(tmp, 'b')
       Fs.symlinkSync(target, link)
       got = await send(MainFile.onStat, link)
       equal(got.link, 1)
       equal(got.dest, target)
       equal(got.data.isDirectory(), true)
     })

test('onStat', 'symlink with a relative target resolves the target',
     async () => {
       let got, link, target

       target = Path.join(tmp, 'd')
       Fs.mkdirSync(target)
       link = Path.join(tmp, 'b')
       Fs.symlinkSync('d', link)
       got = await send(MainFile.onStat, link)
       equal(got.link, 1)
       equal(got.dest, target)
       equal(got.data.isDirectory(), true)
     })

test('onStat', 'broken symlink returns err',
     async () => {
       let got, link

       link = Path.join(tmp, 'b')
       Fs.symlinkSync(Path.join(tmp, 'nope'), link)
       got = await send(MainFile.onStat, link)
       equal(got.err ? 1 : 0, 1)
       // Same contract as the lstat branch above: the target is missing, which
       // is ENOENT, and that is what the renderer's `err.code` test reads.
       equal(acrossIpc(got).err.code, 'ENOENT')
     })

test('onRm', 'removes file',
     async () => {
       let path

       path = tmpFile('a.txt', 'x')
       await send(MainFile.onRm, [ path ])
       equal(Fs.existsSync(path), false)
     })

test('onRm', 'missing file returns err',
     async () => {
       let got

       got = await send(MainFile.onRm, [ Path.join(tmp, 'nope') ])
       equal(got.err ? 1 : 0, 1)
     })

test('onMv', 'moves file',
     async () => {
       let from, to

       from = tmpFile('a.txt', 'x')
       to = Path.join(tmp, 'b.txt')
       await send(MainFile.onMv, [ from, to, 0 ])
       equal(Fs.existsSync(from), false)
       equal(Fs.readFileSync(to, 'utf8'), 'x')
     })

test('onMv', 'destination exists errors',
     async () => {
       let from, got, to

       from = tmpFile('a.txt', 'x')
       to = tmpFile('b.txt', 'y')
       got = await send(MainFile.onMv, [ from, to, 0 ])
       equal(got.err.message, 'File exists')
     })

test('onCp', 'copies file',
     async () => {
       let from, to

       from = tmpFile('a.txt', 'x')
       to = Path.join(tmp, 'b.txt')
       await send(MainFile.onCp, [ from, to ])
       equal(Fs.readFileSync(to, 'utf8'), 'x')
     })

test('onCp', 'copies dir recursively',
     async () => {
       let from, to

       from = Path.join(tmp, 'src')
       Fs.mkdirSync(Path.join(from, 'sub'), { recursive: true })
       Fs.writeFileSync(Path.join(from, 'a.txt'), 'x')
       Fs.writeFileSync(Path.join(from, 'sub', 'b.txt'), 'y')
       to = Path.join(tmp, 'dst')
       await send(MainFile.onCp, [ from, to ])
       equal(Fs.readFileSync(Path.join(to, 'a.txt'), 'utf8'), 'x')
       equal(Fs.readFileSync(Path.join(to, 'sub', 'b.txt'), 'utf8'), 'y')
     })

test('onCp', 'copies many including a dir',
     async () => {
       let dir, file, to

       dir = Path.join(tmp, 'src')
       Fs.mkdirSync(dir)
       Fs.writeFileSync(Path.join(dir, 'a.txt'), 'x')
       file = tmpFile('b.txt', 'y')
       to = Path.join(tmp, 'dst')
       Fs.mkdirSync(to)
       await send(MainFile.onCp, [ [ dir, file ], to ])
       equal(Fs.readFileSync(Path.join(to, 'src', 'a.txt'), 'utf8'), 'x')
       equal(Fs.readFileSync(Path.join(to, 'b.txt'), 'utf8'), 'y')
     })

test('onTouch', 'updates times',
     async () => {
       let got, path

       path = tmpFile('a.txt', 'x')
       got = await send(MainFile.onTouch, [ path ])
       equal(got.err, undefined)
     })

test('onPatch', 'applies patch to file',
     async () => {
       let got, patch, path

       path = tmpFile('a.txt', 'hello world\nsecond line\n')
       patch = Diff.createPatch('a.txt',
                                'hello world\nsecond line\n',
                                'hello there\nsecond line\n')
       got = await send(MainFile.onPatch, [ path, patch ])
       equal(got.err, undefined)
       equal(Fs.readFileSync(path, 'utf8'), 'hello there\nsecond line\n')
     })

test('onPatch', 'non matching patch fails',
     async () => {
       let got, patch, path

       path = tmpFile('a.txt', 'ccc')
       patch = Diff.createPatch('a.txt', 'aaa', 'bbb')
       got = await send(MainFile.onPatch, [ path, patch ])
       equal(got.err.message, 'Failed to apply patch')
       equal(Fs.readFileSync(path, 'utf8'), 'ccc')
     })

test('onPatch', 'missing file returns err',
     async () => {
       let got

       got = await send(MainFile.onPatch, [ Path.join(tmp, 'nope'), 'patch' ])
       equal(got.err ? 1 : 0, 1)
     })

test('onPatch', 'relative path errors',
     async () => {
       let got

       got = await send(MainFile.onPatch, [ 'a.txt', 'patch' ])
       equal(got.err.message, 'Path must be absolute')
     })

test('onModify', 'removes the last character of a file',
     async () => {
       let got, path

       path = tmpFile('a.txt', 'abcd')
       got = await send(MainFile.onModify, [ path, [ { type: 'remove', position: 3, length: 1 } ] ])
       equal(got.err, undefined)
       equal(Fs.readFileSync(path, 'utf8'), 'abc')
     })

test('onModify', 'removes through the end of a file',
     async () => {
       let got, path

       path = tmpFile('a.txt', 'abcd')
       got = await send(MainFile.onModify, [ path, [ { type: 'remove', position: 2, length: 9 } ] ])
       equal(got.err, undefined)
       equal(Fs.readFileSync(path, 'utf8'), 'ab')
     })

// `replace` is the one edit the query extension's `modifyFile` tool sends, and
// its schema says `from` and `to` are character positions counted from the
// start of the file. So appending to a file is `from == to == length`, and a
// model that overshoots sends something past the end. Both must land at the
// end: the remove branch above was fixed for exactly this, and `replace` kept
// the `length - 1` clamp.
test('onModify', 'a replace at the end of a file appends',
     async () => {
       let got, path

       path = tmpFile('a.txt', 'abcd')
       got = await send(MainFile.onModify, [ path, [ { type: 'replace', from: 4, to: 4, text: 'e' } ] ])
       equal(got.err, undefined)
       equal(Fs.readFileSync(path, 'utf8'), 'abcde')
     })

test('onModify', 'a replace past the end of a file appends',
     async () => {
       let got, path

       path = tmpFile('a.txt', 'abcd')
       got = await send(MainFile.onModify, [ path, [ { type: 'replace', from: 6, to: 9, text: 'e' } ] ])
       equal(got.err, undefined)
       equal(Fs.readFileSync(path, 'utf8'), 'abcde')
     })

test('onModify', 'a replace of the last character still replaces it',
     async () => {
       let got, path

       path = tmpFile('a.txt', 'abcd')
       got = await send(MainFile.onModify, [ path, [ { type: 'replace', from: 3, to: 4, text: 'X' } ] ])
       equal(got.err, undefined)
       equal(Fs.readFileSync(path, 'utf8'), 'abcX')
     })

test('onSaveTmp', 'writes temp file',
     async () => {
       let got

       got = await MainFile.onSaveTmp(fakeE(), [ 'temp text' ])
       equal(Fs.readFileSync(got.file, 'utf8'), 'temp text')
       Fs.rmSync(got.dir, { recursive: true, force: true })
     })

// The reply is built after the read, and `realpathSync` is the one call there
// that throws for a path that went away: a log rotated mid-read, a temp file
// renamed off, a directory replaced by something that cannot be walked. A throw
// out of a read callback sends nothing at all, and the renderer's
// `Tron.cmd('file.get')` settles only on a reply -- so the caller waits forever
// (the welcome page stays on Loading...) with an uncaught exception in main as
// the only trace. The failure has to be the answer.
//
// The read is stubbed to call back at once so the throw reaches this test
// instead of landing on whichever test happens to be running when a real read
// finishes.
function readAtOnce
(content) {
  let prev

  prev = Fs.readFile
  Fs.readFile = (path, enc, cb) => {
                  if (typeof enc == 'function')
                    cb = enc
                  cb(null, content)
                }
  return prev
}

function realpathThrows
(err) {
  let prev

  prev = Fs.realpathSync
  Fs.realpathSync = () => {
                      throw err
                    }
  return prev
}

function vanishedError
() {
  let err

  err = new Error('ENOENT: vanished')
  err.code = 'ENOENT'
  return err
}

test('onGet', 'a path that vanishes before the realpath is answered, not thrown',
     () => {
       let e, path, prevRead, prevReal, thrown

       path = tmpFile('a.txt', 'hi')
       e = fakeE()
       thrown = 0
       prevReal = realpathThrows(vanishedError())
       prevRead = readAtOnce('hi\n')
       try {
         MainFile.onGet(e, 'ch', [ path, 0 ])
       }
       catch {
         thrown = 1
       }
       finally {
         Fs.realpathSync = prevReal
         Fs.readFile = prevRead
       }
       equal(thrown, 0, 'onGet threw at its caller instead of answering it')
       equal(lastSend()?.err?.message, 'ENOENT: vanished', 'the read answered with the failure')
     })

test('onGet', 'the compressed branch answers a vanished path too',
     () => {
       let e, path, prevRead, prevReal, thrown

       path = tmpFile('a.gz')
       e = fakeE()
       thrown = 0
       prevReal = realpathThrows(vanishedError())
       prevRead = readAtOnce(Zlib.gzipSync('hello'))
       try {
         MainFile.onGet(e, 'ch', [ path, 0 ])
       }
       catch {
         thrown = 1
       }
       finally {
         Fs.realpathSync = prevReal
         Fs.readFile = prevRead
       }
       equal(thrown, 0, 'the compressed read threw at its caller instead of answering it')
       equal(lastSend()?.err?.message, 'ENOENT: vanished', 'the compressed read answered with the failure')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
