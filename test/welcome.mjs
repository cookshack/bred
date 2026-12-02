import { deepEqual, equal } from 'node:assert/strict'
import { setupDom } from './dom-help.mjs'
import * as Welcome from '../js/welcome.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// `Cmd.get`, for the names in a fake history: a name a buffer cannot run has no
// command, and the welcome page skips it.
function command
(missing) {
  return name => {
           if (name == missing)
             return 0
           return { name }
         }
}

tests = {}

// Cmd.hist is a Hist, and Hist.add unshifts: items[0] is the command used most
// recently. The welcome page's list has to read that array from the front; the
// loop it had walked `at(-i)`, which starts at the far end and makes the page's
// "Recent commands" the ten OLDEST ones.
test('recentCommands', 'the newest command is first',
     () => {
       let hist

       hist = [ 'Open Listings', 'Bury', 'Open File' ]
       deepEqual(Welcome.recentCommands(hist, command()),
                 [ 'Open Listings', 'Bury', 'Open File' ])
     })

test('recentCommands', 'keeps the newest of a name used twice',
     () => {
       let hist

       hist = [ 'Bury', 'Open File', 'Bury', 'Open File' ]
       deepEqual(Welcome.recentCommands(hist, command()),
                 [ 'Bury', 'Open File' ])
     })

test('recentCommands', 'leaves out a name no command answers to',
     () => {
       let hist

       hist = [ 'Bury', 'Gone', 'Open File' ]
       deepEqual(Welcome.recentCommands(hist, command('Gone')),
                 [ 'Bury', 'Open File' ])
     })

test('recentCommands', 'leaves out the universal argument',
     () => {
       let hist

       hist = [ 'Universal Argument', 'Bury' ]
       deepEqual(Welcome.recentCommands(hist, command()),
                 [ 'Bury' ])
     })

test('recentCommands', 'ten entries, counted from the newest',
     () => {
       let hist, got

       hist = []
       for (let i = 0; i < 12; i++)
         hist.push('Command ' + i)
       got = Welcome.recentCommands(hist, command())
       equal(got.length, 10)
       equal(got[ 0 ], 'Command 0')
       equal(got[ 9 ], 'Command 9')
     })

test('recentCommands', 'an empty history gives nothing',
     () => {
       deepEqual(Welcome.recentCommands([], command()), [])
     })

// The page has two Recent sections with a limit of ten each, and they are filled
// from ONE list: `profile.hist.get` returns dirs and links interleaved, newest
// first, and the loop that split it returned its own counter from
// `Array.prototype.every`. `every` stops at the first falsy answer, so ten local
// paths ended the whole scan and every link behind them was never looked at --
// ten opened files is an ordinary day, so "Recent links" was empty for anyone
// who worked locally. Each section is bounded on its own.
test('recentSections', 'a full dirs list does not hide the links behind it',
     () => {
       let recents

       recents = []
       for (let i = 0; i < 12; i++)
         recents.push({ href: '/home/matt/file' + i })
       recents.push({ href: 'https://example.com/a' }, { href: 'https://example.com/b' })
       deepEqual(Welcome.recentSections(recents),
                 { dirs: [ '/home/matt/file0', '/home/matt/file1', '/home/matt/file2',
                           '/home/matt/file3', '/home/matt/file4', '/home/matt/file5',
                           '/home/matt/file6', '/home/matt/file7', '/home/matt/file8',
                           '/home/matt/file9' ],
                   links: [ 'https://example.com/a', 'https://example.com/b' ] })
     })

test('recentSections', 'a full links list does not hide the dirs behind it',
     () => {
       let recents

       recents = []
       for (let i = 0; i < 12; i++)
         recents.push({ href: 'https://example.com/' + i })
       recents.push({ href: '/home/matt/after' })
       deepEqual(Welcome.recentSections(recents),
                 { dirs: [ '/home/matt/after' ],
                   links: [ 'https://example.com/0', 'https://example.com/1',
                            'https://example.com/2', 'https://example.com/3',
                            'https://example.com/4', 'https://example.com/5',
                            'https://example.com/6', 'https://example.com/7',
                            'https://example.com/8', 'https://example.com/9' ] })
     })

test('recentSections', 'a file:// visit is a dir, and keeps its order',
     () => {
       deepEqual(Welcome.recentSections([ { href: 'file:///home/matt/a' },
                                          { href: 'https://example.com/x' },
                                          { href: '/tmp/b' } ]),
                 { dirs: [ 'file:///home/matt/a', '/tmp/b' ],
                   links: [ 'https://example.com/x' ] })
     })

test('recentSections', 'a scheme that is neither is left out',
     () => {
       deepEqual(Welcome.recentSections([ { href: 'ftp://example.com/x' },
                                          { href: 'https://example.com/y' } ]),
                 { dirs: [], links: [ 'https://example.com/y' ] })
     })

test('recentSections', 'an empty list gives two empty sections',
     () => {
       deepEqual(Welcome.recentSections([]), { dirs: [], links: [] })
     })

// A Recent row's label. `profile.hist.get` also holds directories, which
// js/dir.mjs records with the trailing slash `Loc.make(dir).ensureSlash()`
// leaves: `file:///home/matt/project/`. `Loc.filename` answers 0 for a path
// ending in '/', and `div(0, ...)` appends no text, so the row was nameless --
// and it still counted against the ten-entry budget, so ten recently opened
// directories left "Recent files" with nothing but its header.
test('recentName', 'a directory keeps its last component',
     () => {
       equal(Welcome.recentName('file:///home/matt/project/'), 'project')
       equal(Welcome.recentName('/home/matt/project/'), 'project')
     })

test('recentName', 'a visited file keeps its name',
     () => {
       equal(Welcome.recentName('file:///home/matt/notes.txt'), 'notes.txt')
       equal(Welcome.recentName('/home/matt/notes.txt'), 'notes.txt')
     })

test('recentName', 'the root is a name, not a blank row',
     () => {
       equal(Welcome.recentName('file:///'), '/')
       equal(Welcome.recentName('/'), '/')
     })

// Each Recent section is built with a `Loading...` child and filled by an async
// read. A failing read has to replace that child, in the buffer's own content
// and in any view that already cloned it: the error branch logged and returned,
// so the page said a read was still in progress for the life of the window.
test('recentFailed', 'a failed read replaces Loading in the section and its views',
     () => {
       let buf, section, view, was

       setupDom()
       was = globalThis.bred
       section = globalThis.document.createElement('div')
       section.className = 'bred-welcome-recent-files bred-welcome-recent'
       section.innerHTML = '<div>Loading...</div>'
       view = { ele: globalThis.document.createElement('div') }
       view.ele.innerHTML = '<div class="bred-welcome-recent-files bred-welcome-recent"><div>Loading...</div></div>'
       buf = { views: [ view ] }
       globalThis.bred = { _shared: () => ({ welcome: { buf } }) }

       Welcome.recentFailed('.bred-welcome-recent-files', section, 'Recent files', new Error('no such file'))
       globalThis.bred = was
       equal(section.textContent.includes('Loading'), false)
       equal(section.textContent.includes('no such file'), true)
       equal(view.ele.textContent.includes('Loading'), false)
       equal(view.ele.textContent.includes('no such file'), true)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
