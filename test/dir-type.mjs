import { equal } from 'node:assert/strict'
import * as Dir from '../js/dir.mjs'
import * as U from '../js/common-util.mjs'
import { setupPanes, waitFor } from './pane-helpers.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// A dir buf with just what fill reads: the dir it lists, the file it started
// on, the options it stores the sort in, and the vars it keeps the listing in.
function fakeDirBuf
(dir) {
  let opts, vars

  opts = {}
  vars = {}
  return { mode: { key: 'dir' },
           dir,
           file: 'p',
           views: [],
           opt: key => opts[ key ],
           opts: { set
                   (key, val) {
                     opts[ key ] = val
                   } },
           vars: key => {
             vars[ key ] = vars[ key ] || {}
             return vars[ key ]
           } }
}

function pinBuf
(p, buf, dir) {
  Object.defineProperty(p, 'buf', { value: buf, configurable: 1 })
  Object.defineProperty(p, 'dir', { value: dir, configurable: 1 })
}

// `dir.get` answers with the entries in readdir order, each with the stat a
// real listing returns: lstat, so a link keeps S_IFLNK in its mode.
function mockDirGet
(entries) {
  let base, data

  base = globalThis.tron
  data = entries.map((entry, i) => ({ name: entry.name,
                                      stat: { mode: entry.mode,
                                              size: i,
                                              mtimeMs: i },
                                      hidden: 0,
                                      bak: 0 }))
  globalThis.tron = { ...base,
                      cmd: async (name, args) => (name == 'dir.get' ? 'dir-get-ch' : base.cmd(name, args)),
                      receive: (ch, cb) => (ch == 'dir-get-ch' ? cb({ err: 0, data }) : base.receive(ch, cb)),
                      on: (ch, cb) => base.on(ch, cb) }
}

async function fill
(entries) {
  let buf, panes

  panes = setupPanes()
  buf = fakeDirBuf('/tmp/dir-type/')
  pinBuf(panes.pA, buf, '/tmp/dir-type/')
  mockDirGet(entries)
  Dir.refreshKeep(panes.pA, { file: entries[ 0 ]?.name })
  await waitFor(() => (buf.vars('dir').lines?.length || 0) > 0)
  return buf
}

function nameEl
(buf, i) {
  return buf.vars('dir').lines[ i ][ 6 ].querySelector('.dir-name')
}

function modeText
(buf, i) {
  return buf.vars('dir').lines[ i ][ 1 ].textContent
}

// `modeType` reads the file type out of S_IFMT, the high nibble of st_mode.
test('modeType', 'reads each file type from the mode nibble',
     () => {
       equal(U.modeType(0o040755), 'd', 'a directory')
       equal(U.modeType(0o100644), 'f', 'a regular file')
       equal(U.modeType(0o120777), 'l', 'a symlink')
       equal(U.modeType(0o010644), 'p', 'a fifo')
       equal(U.modeType(0o140755), 's', 'a socket')
       equal(U.modeType(0o060644), 'b', 'a block device')
       equal(U.modeType(0o020644), 'c', 'a char device')
     })

test('modeType', 'a mode with no type nibble is unknown',
     () => {
       equal(U.modeType(0), '?', 'an empty mode')
       equal(U.modeType(undefined), '?', 'an undefined mode')
     })

test('modeType', 'a permission bit alone is not a type',
     () => {
       // S_IFREG's own bit is what `mode & (1 << 15)` tested, and a file's
       // permission bits alone must not decide the type.
       equal(U.modeType(0o15), '?', 'permission bits only')
     })

// S_IFMT is the high nibble of st_mode: 0o040000 is a directory and
// 0o100000 a regular file. The old test was `mode & (1 << 15)`, which is
// S_IFREG's own bit rather than "not a directory", so a fifo (0o010000) read
// as a directory and a socket (0o140000) as a plain file.
test('fill', 'a fifo is drawn as a fifo, not a directory',
     async () => {
       let buf, el

       buf = await fill([ { name: 'p', mode: 0o010644 } ])
       el = nameEl(buf, 0)
       equal(el.dataset.name, 'p', 'the fifo was renamed')
       equal(el.textContent, 'p', 'the fifo has a trailing slash: it was drawn as a directory')
       equal(el.dataset.type, 'p', 'the fifo data-type is not its file type')
       equal(el.dataset.path, '/tmp/dir-type/p', 'the fifo path was made a directory path')
       equal(modeText(buf, 0), 'prw-r--r--', 'the fifo mode column is not a fifo mode')
     })

test('fill', 'a fifo is counted as a file, not a dir',
     async () => {
       let buf

       buf = await fill([ { name: 'p', mode: 0o010644 } ])
       equal(buf.vars('dir').dirCount, 0, 'the fifo was counted as a directory')
       equal(buf.vars('dir').fileCount, 1, 'the fifo was not counted as a file')
     })

test('fill', 'a socket is drawn with an s',
     async () => {
       let buf, el

       buf = await fill([ { name: 's', mode: 0o140755 } ])
       el = nameEl(buf, 0)
       equal(el.textContent, 's', 'the socket has a trailing slash')
       equal(el.dataset.type, 's', 'the socket data-type is not a socket')
       equal(modeText(buf, 0), 'srwxr-xr-x', 'the socket mode column starts with the file, not an s')
     })

test('fill', 'a directory is still drawn as a directory',
     async () => {
       let buf, el

       buf = await fill([ { name: 'd', mode: 0o040755 } ])
       el = nameEl(buf, 0)
       equal(el.textContent, 'd/', 'the directory lost its trailing slash')
       equal(el.dataset.type, 'd', 'the directory data-type changed')
       equal(el.dataset.path, '/tmp/dir-type/d/', 'the directory path lost its slash')
       equal(modeText(buf, 0), 'drwxr-xr-x', 'the directory mode column changed')
       equal(buf.vars('dir').dirCount, 1, 'the directory was not counted as a directory')
       equal(buf.vars('dir').fileCount, 0, 'the directory was counted as a file')
     })

test('fill', 'a regular file is drawn as a file',
     async () => {
       let buf, el

       buf = await fill([ { name: 'f', mode: 0o100644 } ])
       el = nameEl(buf, 0)
       equal(el.textContent, 'f', 'the regular file gained a trailing slash')
       equal(el.dataset.type, 'f', 'the regular file data-type changed')
       equal(modeText(buf, 0), '-rw-r--r--', 'the regular file mode column changed')
     })

test('fill', 'a char and a block device are not directories',
     async () => {
       let buf

       buf = await fill([ { name: 'c', mode: 0o020644 },
                          { name: 'b', mode: 0o060644 } ])
       equal(nameEl(buf, 0).dataset.type, 'c', 'a char device data-type is wrong')
       equal(nameEl(buf, 1).dataset.type, 'b', 'a block device data-type is wrong')
       equal(modeText(buf, 0), 'crw-r--r--', 'a char device mode column is wrong')
       equal(modeText(buf, 1), 'brw-r--r--', 'a block device mode column is wrong')
       equal(buf.vars('dir').dirCount, 0, 'a device was counted as a directory')
     })

// The mode column of the dir listing is meant to be what `ls -l` prints, and
// `ls` draws three bits the permission columns alone do not: setuid (04000) as
// `s` in the owner execute column, setgid (02000) as `s` in the group execute
// column, and sticky (01000) as `t` in the other execute column. With the
// matching execute bit clear, each prints the capital letter (`S`, `S`, `T`),
// because the column says "no execute, but special". `frob` handled `s`/`S`
// only for the two execute columns and never looked at bit 9, so `/tmp` read
// `drwxrwxrwx` and a setuid file with no execute read `-rwsr--r--` -- the
// lowercase letter claiming an execute bit that is not set.
test('fill', 'the sticky bit is drawn as t, or T without execute',
     async () => {
       let buf

       buf = await fill([ { name: 'sticky', mode: 0o041777 },
                          { name: 'sticky-noexec', mode: 0o041776 } ])
       equal(modeText(buf, 0), 'drwxrwxrwt', 'the sticky bit was not drawn')
       equal(modeText(buf, 1), 'drwxrwxrwT', 'sticky with no other-execute is not T')
     })

test('fill', 'a setuid bit with no execute is a capital S',
     async () => {
       let buf

       buf = await fill([ { name: 'suid', mode: 0o104755 },
                          { name: 'suid-noexec', mode: 0o104644 } ])
       equal(modeText(buf, 0), '-rwsr-xr-x', 'setuid with execute is not s')
       equal(modeText(buf, 1), '-rwSr--r--', 'setuid with no execute is not S')
     })

test('fill', 'a setgid bit with no execute is a capital S',
     async () => {
       let buf

       buf = await fill([ { name: 'sgid', mode: 0o102755 },
                          { name: 'sgid-noexec', mode: 0o102644 } ])
       equal(modeText(buf, 0), '-rwxr-sr-x', 'setgid with execute is not s')
       equal(modeText(buf, 1), '-rw-r-Sr--', 'setgid with no execute is not S')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
