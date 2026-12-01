import { equal, ok } from 'node:assert/strict'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import * as MainDir from '../js/main-dir.mjs'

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
     })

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
     })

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
     })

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
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
