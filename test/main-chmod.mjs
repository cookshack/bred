import { equal, rejects, throws } from 'node:assert/strict'
import { spawnSync as SpawnSync } from 'node:child_process'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import * as MainChmod from '../js/main-chmod.mjs'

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

async function send
(handler, args) {
  let e

  e = fakeE()
  handler(e, 'ch', args)
  await new Promise(r => setTimeout(r, 30))
  return lastSend()
}

tests = {}

test('update', 'add x to all',
     () => {
       equal(MainChmod.update(0, 'a+x'), 0o111)
     })

test('update', 'add x to user',
     () => {
       equal(MainChmod.update(0o444, 'u+x'), 0o544)
     })

test('update', 'remove w from other',
     () => {
       equal(MainChmod.update(0o777, 'o-w'), 0o775)
     })

test('update', 'remove wx from group',
     () => {
       equal(MainChmod.update(0o777, 'g-wx'), 0o747)
     })

test('update', 'add rw to user',
     () => {
       equal(MainChmod.update(0, 'u+rw'), 0o600)
     })

test('update', 'bad operator throws',
     () => {
       throws(() => MainChmod.update(0, 'x'))
     })

// The oracle for everything below is GNU coreutils 9.1's own chmod, run as
//   umask $U; touch f; chmod $FROM f; chmod $SPEC f; stat -c %a f
// and cross-checked in the 'coreutils agrees' test at the bottom of this file,
// so a table entry cannot drift from the reference unnoticed.
//
// A mode is `[ugoa]*([-+=]([rwxXst]*|[ugo]))+`, comma separated. When the who
// is omitted the umask is applied to the permission bits; an explicit `u`, `g`,
// `o` or `a` is not masked. That one rule is why `chmod +x` on a 644 file is
// 755 under umask 022 and 744 under umask 077.
function mode
(from, spec, opts) {
  let umask

  umask = (opts && opts.umask) ?? 0o022
  return MainChmod.update(from, spec, { umask, isDir: opts && opts.isDir })
}

test('update', 'a bare who means every class',
     () => {
       equal(mode(0o644, '+x') & 0o777, 0o755)
     })

test('update', 'a bare who is masked by the umask',
     () => {
       equal(mode(0o644, '+x', { umask: 0o077 }) & 0o777, 0o744)
       equal(mode(0o444, '+w', { umask: 0o077 }) & 0o777, 0o644)
       equal(mode(0o777, '-w', { umask: 0o022 }) & 0o777, 0o577)
     })

test('update', 'an explicit who is not masked by the umask',
     () => {
       equal(mode(0o600, 'go+x', { umask: 0o077 }) & 0o777, 0o611)
       equal(mode(0o666, 'a=rw', { umask: 0o077 }) & 0o777, 0o666)
     })

test('update', 'equals sets the class instead of adding to it',
     () => {
       equal(mode(0o777, 'u=rw,go=r') & 0o777, 0o644)
       equal(mode(0o644, 'u=') & 0o777, 0o044)
       equal(mode(0o777, 'u+w,g-r,o+x') & 0o777, 0o737)
     })

test('update', 'equals with no who clears everything the umask allows',
     () => {
       equal(mode(0o777, '=') & 0o777, 0)
       equal(mode(0o666, '=rw', { umask: 0o077 }) & 0o777, 0o600)
     })

test('update', 'equals clears the set-id bit of the class it sets',
     () => {
       equal(mode(0o6777, 'u=rw') & 0o7777, 0o2677)
       equal(mode(0o6777, 'g=rw') & 0o7777, 0o4767)
       equal(mode(0o6777, 'a=') & 0o7777, 0)
     })

test('update', 'a directory keeps its set-id bits through equals',
     () => {
       equal(mode(0o6777, 'u=rwx', { isDir: 1 }) & 0o7777, 0o6777)
       equal(mode(0o6777, '=', { isDir: 1 }) & 0o7777, 0o6000)
       equal(mode(0o6777, 'u=', { isDir: 1 }) & 0o7777, 0o6077)
     })

test('update', 'a class may copy another class',
     () => {
       equal(mode(0o744, 'g=u') & 0o777, 0o774)
       equal(mode(0o744, 'g+u') & 0o777, 0o774)
       equal(mode(0o744, 'o=u') & 0o777, 0o747)
       equal(mode(0o744, 'u=g') & 0o777, 0o444)
       equal(mode(0o744, 'a=u') & 0o777, 0o777)
     })

test('update', 'X adds execute only where someone already has it',
     () => {
       equal(mode(0o644, 'a+X') & 0o777, 0o644)
       equal(mode(0o744, 'a+X') & 0o777, 0o755)
       equal(mode(0o755, 'a=rX') & 0o777, 0o555)
     })

test('update', 'X sees the execute bit an earlier clause set',
     () => {
       equal(mode(0o600, 'u+x,go+X') & 0o777, 0o711)
     })

test('update', 'X is execute for a directory',
     () => {
       equal(mode(0o700, 'a+X', { isDir: 1 }) & 0o777, 0o711)
     })

test('update', 's and t set the bits of the classes they name',
     () => {
       equal(mode(0o644, 'u+s') & 0o7777, 0o4644)
       equal(mode(0o744, 'a+t') & 0o7777, 0o1744)
       equal(mode(0o744, 'o+s') & 0o7777, 0o744)
       equal(mode(0o744, 'u+t') & 0o7777, 0o744)
       equal(mode(0o6755, 'go-s') & 0o7777, 0o4755)
     })

test('update', 'a malformed mode throws instead of doing half of it',
     () => {
       [ '', 'u', 'r', 'u=rw,', ',u=rw', 'u=q', 'u=gu', 'A+x', ' u+x', 'u+rw ' ]
         .forEach(spec => throws(() => MainChmod.update(0, spec), undefined, JSON.stringify(spec)))
     })

test('parseModePerm', 'rwx parses to 7',
     () => {
       equal(MainChmod._internals.parseModePerm('rwx', 0), 0o7)
     })

test('parseModePerm', 'from position',
     () => {
       equal(MainChmod._internals.parseModePerm('rwx', 1), 0o3)
     })

test('parseModePerm', 'bad char throws',
     () => {
       throws(() => MainChmod._internals.parseModePerm('rq', 0))
     })

test('onChmod', 'sets mode',
     async () => {
       let path

       path = Path.join(tmp, 'a.txt')
       Fs.writeFileSync(path, 'x')
       Fs.chmodSync(path, 0o644)
       await MainChmod.onChmod(fakeE(), 'ch', [ 'u+x', path ])
       equal(Fs.statSync(path).mode & 0o777, 0o744)
     })

// The row's own repro: `+x` used to parse to mode 0, so the OR was a no-op and
// chmod reported success while changing nothing.
test('onChmod', 'a bare who reaches the file',
     async () => {
       let path

       path = Path.join(tmp, 'a.txt')
       Fs.writeFileSync(path, 'x')
       Fs.chmodSync(path, 0o644)
       await MainChmod.onChmod(fakeE(), 'ch', [ '+x', path ])
       equal(Fs.statSync(path).mode & 0o777, 0o755)
     })

test('onChmod', 'equals reaches the file',
     async () => {
       let path

       path = Path.join(tmp, 'a.txt')
       Fs.writeFileSync(path, 'x')
       Fs.chmodSync(path, 0o777)
       await MainChmod.onChmod(fakeE(), 'ch', [ 'u=rw,go=r', path ])
       equal(Fs.statSync(path).mode & 0o777, 0o644)
     })

test('onChmod', 'a bad mode throws before the file is touched',
     async () => {
       let path

       path = Path.join(tmp, 'a.txt')
       Fs.writeFileSync(path, 'x')
       Fs.chmodSync(path, 0o644)
       // `wrapOn` in js/main.mjs turns the throw into the reply, so the handler's
       // own contract is to fail before the chmod, never to half-apply one.
       await rejects(() => MainChmod.onChmod(fakeE(), 'ch', [ 'u=q', path ]))
       equal(Fs.statSync(path).mode & 0o777, 0o644)
     })

test('onChmod', 'relative path errors',
     async () => {
       let got

       got = await send(MainChmod.onChmod, [ 'u+x', 'a.txt' ])
       equal(got.err.message, 'Path must be absolute')
     })

// Everything above is a hand-written table, so this one asks the reference
// itself: for each case, run GNU chmod on a real file (or dir) and compare.
// A table entry that drifts from coreutils is then a failing test rather than a
// comment nobody re-checks. Skipped when no chmod is on PATH.
function coreutilsChmod
(from, spec, opts) {
  let path, out, stat, old

  opts = opts || {}
  path = Path.join(tmp, opts.isDir ? 'd' : 'f')
  Fs.rmSync(path, { recursive: true, force: true })
  if (opts.isDir)
    Fs.mkdirSync(path)
  else
    Fs.writeFileSync(path, 'x')
  Fs.chmodSync(path, from)
  // The child inherits the umask, so it has to be the case's, not the test
  // runner's; `chmod` itself is what applies it to a who-less mode.
  old = process.umask(opts.umask ?? 0o022)
  try {
    out = SpawnSync('chmod', [ spec, path ], { env: { ...process.env } })
  }
  finally {
    process.umask(old)
  }
  stat = Fs.statSync(path)
  // A case can leave a directory unreadable (`o=`), which would then fail the
  // test harness's own cleanup. Read the answer, then make it traversable again.
  if (opts.isDir)
    Fs.chmodSync(path, 0o700)
  return { ok: out.status == 0,
           mode: stat.mode & 0o7777,
           stderr: String(out.stderr || '') }
}

function haveChmod
() {
  return SpawnSync('chmod', [ '--version' ], { encoding: 'utf8' }).status == 0
}

let chmodCases

chmodCases = [ [ 0o644, '+x' ], [ 0o600, 'go+x' ], [ 0o444, '+w' ], [ 0o777, '-w' ],
               [ 0o777, 'u=rw,go=r' ], [ 0o644, 'u=' ], [ 0o777, 'u+w,g-r,o+x' ],
               [ 0o777, '=' ], [ 0o666, '=rw' ], [ 0o6777, 'u=rw' ], [ 0o6777, 'g=rw' ],
               [ 0o6777, 'a=' ], [ 0o744, 'g=u' ], [ 0o744, 'g+u' ], [ 0o744, 'o=u' ],
               [ 0o744, 'u=g' ], [ 0o744, 'a=u' ], [ 0o644, 'a+X' ], [ 0o744, 'a+X' ],
               [ 0o755, 'a=rX' ], [ 0o600, 'u+x,go+X' ], [ 0o644, 'u+s' ],
               [ 0o744, 'a+t' ], [ 0o744, 'o+s' ], [ 0o6755, 'go-s' ], [ 0o6755, 'a-s' ],
               [ 0o755, 'u=rwxs' ], [ 0o6755, 'g=rwxs' ], [ 0o6755, 'a=rwxt' ],
               [ 0o1777, 'a-t' ], [ 0o777, '-rwx' ], [ 0o777, '-u' ], [ 0o764, '-g' ],
               [ 0o744, 'u+rw,g-r,o=x' ], [ 0o644, 'u=rwX' ] ]

test('update', 'coreutils agrees with every row of the table',
     () => {
       if (haveChmod() == 0)
         return
       chmodCases.forEach(([ from, spec ]) => {
                            let want, got

                            want = coreutilsChmod(from, spec)
                            got = mode(from, spec)
                            equal(got & 0o7777, want.mode, spec + ' from 0o' + from.toString(8))
                          })
     })

test('update', 'coreutils agrees on a directory too',
     () => {
       let cases

       if (haveChmod() == 0)
         return
       cases = [ [ 0o6777, 'u=rwx' ], [ 0o6777, '=' ], [ 0o6777, 'u=' ],
                 [ 0o700, 'a+X' ], [ 0o1777, 'o=' ], [ 0o755, 'g+s' ] ]
       cases.forEach(([ from, spec ]) => {
                       let want, got

                       want = coreutilsChmod(from, spec, { isDir: 1 })
                       got = mode(from, spec, { isDir: 1 })
                       equal(got & 0o7777, want.mode, spec + ' (dir) from 0o' + from.toString(8))
                     })
     })

test('update', 'coreutils agrees about the umask',
     () => {
       let cases

       if (haveChmod() == 0)
         return
       cases = [ [ 0o644, '+x', 0o077 ], [ 0o444, '+w', 0o077 ],
                 [ 0o666, '=rw', 0o077 ], [ 0o777, '-w', 0o027 ],
                 [ 0o000, '+rwx', 0o077 ], [ 0o777, '=rwx', 0o077 ] ]
       cases.forEach(([ from, spec, umask ]) => {
                       let want, got

                       want = coreutilsChmod(from, spec, { umask })
                       got = mode(from, spec, { umask })
                       equal(got & 0o7777, want.mode,
                             spec + ' from 0o' + from.toString(8) + ' umask 0o' + umask.toString(8))
                     })
     })

test('update', 'coreutils rejects the modes we reject',
     () => {
       let bad

       if (haveChmod() == 0)
         return
       bad = [ '', 'u', 'r', 'u=rw,', ',u=rw', 'u=q', 'u=gu', 'A+x', ' u+x', 'u+rw ' ]
       bad.forEach(spec => {
                     throws(() => MainChmod.update(0, spec), undefined, JSON.stringify(spec))
                     equal(coreutilsChmod(0o644, spec).ok, false, JSON.stringify(spec) + ' should be refused')
                   })
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
