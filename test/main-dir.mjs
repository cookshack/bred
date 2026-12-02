import { equal, ok } from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import * as MainDir from '../js/main-dir.mjs'

let sends, tests, tmp

function test
(group, name, cb, opts) {
  tests[group] = tests[group] || []
  tests[group].push({ name,
                      needsWatch: opts && opts.needsWatch,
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

// A live watch needs an inotify instance, and the container's budget is shared
// with every other process in it (128 by default on this machine). When it is
// spent, `Fs.watch` throws EMFILE -- or ENOSPC for the watch-descriptor budget
// -- before any bred code runs. That is the environment failing, not the tree:
// failing the test reddens every lane's suite and every commit for a reason no
// change to bred can fix. The tests that need a real watch skip instead, once,
// with the code in the log so a skipped run says why it skipped.
//
// Probed lazily rather than at load: the onGet/onMake/onRm tests never touch a
// real watch, and the answer is cached because the budget does not come back
// while the suite runs.
let watchSpent

function noInotify
() {
  if (watchSpent == undefined) {
    let w

    try {
      w = Fs.watch(Os.tmpdir(), () => {})
      watchSpent = ''
    }
    catch (e) {
      watchSpent = ((e.code == 'EMFILE') || (e.code == 'ENOSPC')) ? e.code : ''
    }
    if (w)
      w.close()
    if (watchSpent.length > 0)
      console.warn('inotify is spent (' + watchSpent + '); the watch tests are skipped')
  }
  return watchSpent.length > 0 ? watchSpent : 0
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

async function waitSend
() {
  for (let i = 0; i < 100; i++) {
    if (sends.length)
      return
    await new Promise(r => setTimeout(r, 10))
  }
  throw new Error('no send')
}

async function send
(handler, args) {
  let e

  e = fakeE()
  handler(e, 'ch', args)
  await waitSend()
  return lastSend()
}

// The inotify watch descriptors this process holds: one per live `Fs.watch`, so
// it is the resource a watch nobody closed keeps.
function descriptors
() {
  let n

  n = 0
  Fs.readdirSync('/proc/self/fd').forEach(fd => {
                                            let info

                                            try {
                                              info = Fs.readFileSync('/proc/self/fdinfo/' + fd, 'utf8')
                                            }
                                            catch {
                                              return
                                            }
                                            if (info.includes('inotify'))
                                              n += info.split('\n').filter(l => l.startsWith('inotify wd:')).length
                                          })
  return n
}

tests = {}

test('onGet', 'lists entries with flags',
     async () => {
       let got

       Fs.writeFileSync(Path.join(tmp, 'a.txt'), 'x')
       Fs.writeFileSync(Path.join(tmp, '.hidden'), 'x')
       Fs.writeFileSync(Path.join(tmp, 'b~'), 'x')
       got = await send(MainDir.onGet, tmp)
       equal(got.data.length, 3)
       equal(got.data.find(e => e.name == 'a.txt').hidden, false)
       equal(got.data.find(e => e.name == 'a.txt').bak, false)
       equal(got.data.find(e => e.name == '.hidden').hidden, true)
       equal(got.data.find(e => e.name == 'b~').bak, true)
     })

test('onGet', 'file path lists parent',
     async () => {
       let file, got

       file = Path.join(tmp, 'a.txt')
       Fs.writeFileSync(file, 'x')
       got = await send(MainDir.onGet, file)
       equal(got.data.some(e => e.name == 'a.txt'), true)
     })

test('onGet', 'flags symlink targets',
     async () => {
       let got, link

       Fs.writeFileSync(Path.join(tmp, 'real.txt'), 'x')
       Fs.mkdirSync(Path.join(tmp, 'realDir'))
       Fs.symlinkSync('real.txt', Path.join(tmp, 'linkFile'))
       Fs.symlinkSync(Path.join(tmp, 'realDir'), Path.join(tmp, 'linkDir'))
       Fs.symlinkSync('/nowhere', Path.join(tmp, 'linkBroken'))

       got = await send(MainDir.onGet, tmp)

       link = got.data.find(e => e.name == 'linkFile')
       equal(link.stat.link, true)
       equal(link.stat.target, 'real.txt')
       equal(link.stat.linkDest, Path.join(tmp, 'real.txt'))
       equal(link.stat.linkBroken, undefined)

       equal(got.data.find(e => e.name == 'linkDir').stat.linkDir, 1)

       link = got.data.find(e => e.name == 'linkBroken')
       equal(link.stat.target, '/nowhere')
       equal(link.stat.linkBroken, 1)
     })

// `throwIfNoEntry` suppresses ENOENT only: a link that resolves to itself (or
// to a chain that cycles) makes statSync throw ELOOP. That throw used to escape
// the Fs.readdir callback that builds the listing's reply, so e.sender.send was
// never reached and Tron.cmd('dir.get') never settled -- the listing waited
// forever. The link is unusable, so it has to be answered as broken.
test('onGet', 'a symlink loop is answered, not left unresolved',
     async () => {
       let got, link

       Fs.symlinkSync('self', Path.join(tmp, 'self'))
       got = await send(MainDir.onGet, tmp)
       link = got.data.find(e => e.name == 'self')
       equal(link.stat.link, true)
       equal(link.stat.target, 'self')
       equal(link.stat.linkBroken, 1)
     })

// `throwIfNoEntry` suppresses ENOENT only, and the symlink fix above guarded
// the follow but not the lstat itself. A directory with read but no search
// permission still lists (readdir needs read) while lstat of each of its
// entries throws EACCES (search), and a name whose joined path is past
// PATH_MAX throws ENAMETOOLONG. Both escape the Fs.readdir callback that
// builds the reply, so no send happens and the listing waits for ever. An
// entry that cannot be stat-ed is answered like an unreadable one: its name
// with no stat, which the dir view draws with '?'.
test('onGet', 'a directory whose entries cannot be stat-ed is answered',
     async () => {
       let got

       Fs.writeFileSync(Path.join(tmp, 'f'), 'x')
       Fs.chmodSync(tmp, 0o444)
       try {
         got = await send(MainDir.onGet, tmp)
       }
       finally {
         Fs.chmodSync(tmp, 0o755)
       }
       equal(got.data.length, 1)
       equal(got.data[ 0 ].name, 'f')
       equal(got.data[ 0 ].stat, 0)
     })

// `spawn` reports a failure to start by emitting 'error'; it does not set
// `proc.error` (that property does not exist), so the guard `if (proc.error)
// throw` could never fire. With no 'error' listener the emit is an uncaught
// exception, and the listing's reply is built only after both `getent` runs,
// so no send happens: `Tron.cmd('dir.get')` waits for ever and main throws.
// A spawn here can fail with ENOENT (getent absent), EACCES, or EMFILE/ENOMEM
// under a spent fd or process budget.
//
// Probed in a child so the failure is uncaught at the process level, which is
// the defect itself, without taking this run down with it.
test('onGet', 'a getent that cannot be spawned is answered, not left unresolved',
     async () => {
       let probe, res, line, got

       probe = Path.join(tmp, 'probe.mjs')
       Fs.writeFileSync(probe,
                        [ 'import * as MainDir from ' + JSON.stringify(new URL('../js/main-dir.mjs', import.meta.url).href),
                          '',
                          'let sends = []',
                          '',
                          'process.on(\'uncaughtException\', err => {',
                          '  console.error(\'UNCAUGHT \' + (err.code || err.message))',
                          '  process.exit(3)',
                          '})',
                          '',
                          'MainDir.onGet({ sender: { send: (ch, d) => sends.push(d) } }, \'ch\', process.argv[2])',
                          '',
                          'setTimeout(() => {',
                          '  console.log(\'SENDS \' + JSON.stringify(sends))',
                          '  process.exitCode = 0',
                          '}, 600)',
                          '' ].join('\n'))
       res = spawnSync(process.execPath, [ probe, tmp ],
                       { env: { ...process.env, PATH: '/nonexistent' },
                         encoding: 'utf8' })
       equal(res.status, 0, 'onGet crashed instead of answering: ' + res.stdout + res.stderr)
       line = (/^SENDS (.*)$/m.exec(res.stdout) || [])[1]
       ok(line, 'onGet sent no reply: ' + res.stdout + res.stderr)
       got = JSON.parse(line)
       equal(got.length, 1, 'expected one reply, got ' + got.length)
       ok(got[ 0 ].err, 'the reply is not an error: ' + JSON.stringify(got[ 0 ]))
       ok(got[ 0 ].err.message.includes('getent'),
          'the error does not name getent: ' + got[ 0 ].err.message)
     })

test('onMake', 'creates dir recursively',
     async () => {
       let path

       path = Path.join(tmp, 'sub', 'deep')
       await send(MainDir.onMake, path)
       equal(Fs.existsSync(path), true)
     })

test('onRm', 'removes empty dir',
     async () => {
       let path

       path = Path.join(tmp, 'sub')
       Fs.mkdirSync(path)
       await send(MainDir.onRm, [ path, 0 ])
       equal(Fs.existsSync(path), false)
     })

test('onRm', 'recurse removes non-empty',
     async () => {
       let path

       path = Path.join(tmp, 'sub')
       Fs.mkdirSync(path)
       Fs.writeFileSync(Path.join(path, 'f'), 'x')
       await send(MainDir.onRm, [ path, { recurse: 1 } ])
       equal(Fs.existsSync(path), false)
     })

test('onRm', 'refuses root',
     async () => {
       let got

       got = await send(MainDir.onRm, [ '/', 0 ])
       equal(got.err.message, 'Cowardly refusing to rm /')
     })

test('onRm', 'relative path errors',
     async () => {
       let got

       got = await send(MainDir.onRm, [ 'sub', 0 ])
       equal(got.err.message, 'Path must be absolute')
     })

test('onWatch', 'reports a new directory',
     async () => {
       let e, got

       e = fakeE()
       MainDir.onWatch(e, 'ch', [ tmp ])
       Fs.mkdirSync(Path.join(tmp, 'newdir'))
       await waitSend()
       got = lastSend()
       equal(got.name, 'newdir')
       equal(got.type, 'rename')
       equal(got.hidden, false)
       equal(got.bak, false)
     },
     { needsWatch: 1 })

// The renderer's off only removes its IPC listener, so a directory buffer that
// was closed used to leave main's `Fs.watch` running: one inotify watch per
// directory ever opened, still sending changes to a channel nobody listened to,
// until the window closed.
test('onWatch', 'a stopped watch stops reporting and releases its inotify watch',
     async () => {
       let before, e

       e = fakeE()
       before = descriptors()
       MainDir.onWatch(e, 'watchCh', [ tmp ])
       await new Promise(r => setTimeout(r, 50))
       ok(descriptors() > before, 'the watch was never opened, so nothing is proved')

       // The renderer closed the buffer, so it stopped listening and says so.
       MainDir.onUnwatch(e, 'replyCh', [ 'watchCh' ])
       await new Promise(r => setTimeout(r, 50))
       equal(sends.at(-1).ch, 'replyCh', 'the stop was not acknowledged')
       equal(descriptors(), before, 'the inotify watch outlived the buffer it was opened for')

       sends = []
       Fs.writeFileSync(Path.join(tmp, 'after.txt'), 'x')
       await new Promise(r => setTimeout(r, 300))
       equal(sends.length, 0, 'a stopped watch still reported a change: ' + JSON.stringify(sends))
     },
     { needsWatch: 1 })

// Bred's own log lives in an IPC handler, so listening to it would refresh the
// dir, log again, and never settle.
test('onWatch', 'ignores the log file',
     async () => {
       let log, sibling

       log = Path.join(tmp, 'bred.log')
       sibling = Path.join(tmp, 'other.txt')
       MainDir.setLogFile(log)
       try {
         let e

         e = fakeE()
         MainDir.onWatch(e, 'ch', [ tmp ])
         Fs.writeFileSync(log, 'x')
         await new Promise(r => setTimeout(r, 300))
         equal(sends.length, 0, 'must not report the log file')

         Fs.writeFileSync(sibling, 'x')
         await waitSend()
         equal(lastSend().name, 'other.txt', 'reports everything else')
       }
       finally {
         MainDir.setLogFile()
       }
     },
     { needsWatch: 1 })

test('onWatch', 'ignores the log file watched through a symlinked dir',
     async () => {
       let link, log

       log = Path.join(tmp, 'bred.log')
       link = Path.join(tmp, 'link')
       Fs.symlinkSync(tmp, link)
       MainDir.setLogFile(log)
       try {
         let e

         e = fakeE()
         MainDir.onWatch(e, 'ch', [ link ])
         Fs.writeFileSync(log, 'x')
         await new Promise(r => setTimeout(r, 300))
         equal(sends.length, 0, 'must match the log dir by inode')
       }
       finally {
         MainDir.setLogFile()
       }
     },
     { needsWatch: 1 })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     function
                                                                                                     () {
                                                                                                       if (t.needsWatch && noInotify())
                                                                                                         return this.skip()
                                                                                                       return t.cb()
                                                                                                     }))))
