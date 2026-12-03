import { equal } from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

import * as Icon from '../js/icon.mjs'

let tests, repoRoot

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

let imgNames

tests = {}
repoRoot = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')

// Boot the real initialiser in a child process and report what the first page
// built during startup embedded. It has to be a child: js/bred.mjs registers
// modes, commands and options at import time, so loading it into the suite's
// process would leave that state behind for every other file, and the startup
// it runs is the thing under test.
function runBoot
(opts) {
  let script, res, markers

  script = `
    import { Window } from 'happy-dom'

    let w, payloads, rich, seen, answered, built

    w = new Window()
    globalThis.window = w
    globalThis.document = w.document
    for (let k of [ 'Element', 'HTMLElement', 'HTMLDocument', 'Node', 'NodeFilter', 'Text',
                    'DocumentFragment', 'Comment', 'Event', 'CustomEvent', 'DOMRect',
                    'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame',
                    'ResizeObserver', 'MutationObserver', 'IntersectionObserver',
                    'getSelection', 'FileReader', 'Blob', 'URL', 'DOMParser' ])
      try {
        globalThis[k] = w[k]
      }
      catch {
      }
    w.HTMLCanvasElement.prototype.getContext = () => ({ measureText: () => ({ width: 8 }) })

    // The real page has this; initDoc removes it once the window is built.
    globalThis.restartForError = w.document.createElement('button')
    w.document.body.appendChild(globalThis.restartForError)

    globalThis.bred = { _shared: () => ({}) }

    payloads = {}
    rich = ${ opts.richTree }
    seen = []
    answered = 0

    function stream (name, data) {
      let ch = 'ch-' + name + '-' + Math.random()

      setTimeout(() => payloads[ch] = data, 0)
      return ch
    }
    function paths () {
      return { home: '/tmp',
               app: ${ JSON.stringify(repoRoot) },
               user: '/tmp',
               initFile: 0,
               cwd: ${ JSON.stringify(repoRoot) },
               shell: '/bin/sh',
               version: 't',
               os: 'linux',
               profile: 'Main',
               backend: 'codemirror',
               devtools: { open: 0 },
               frames: { left: 1, right: 1, right2: 0, right3: 0 } }
    }

    globalThis.tron = {
      // ipcRenderer.invoke resolves to what the main handler returned. A
      // handler that streams answers a channel instead of a payload.
      cmd: (name, args) => {
             if (name == 'paths')
               return Promise.resolve(paths())
             if (name == 'profile.load')
               return Promise.resolve(stream(name, { data: {} }))
             if (name == 'file.stat') {
               let ch = 'ch-stat-' + Math.random()

               // The main process answers this on its own loop, so the answer
               // cannot be in hand when start2/start3 run. That is the window.
               seen.push(args)
               // A real stat of a path that is not there is an error, whatever
               // the path is; the probe stats the symlink itself.
               setTimeout(() => {
                            payloads[ch] = rich && (args == 'lib/svg')
                                           ? { data: { size: 1 } }
                                           : { err: { message: 'ENOENT', code: 'ENOENT' } }
                            answered = 1
                          },
                          ${ opts.statDelay })
               return Promise.resolve(ch)
             }
             if (name == 'ext.all')
               return Promise.resolve(stream(name, { data: [] }))
             if (name == 'init.load')
               return Promise.resolve(stream(name, { exist: 0 }))
             if (name == 'dir.get')
               return Promise.resolve(stream(name, { data: [] }))
             return Promise.resolve(stream(name, {}))
           },
      cmd1: (name, args, cb) => setTimeout(() => cb(0, name == 'paths' ? paths() : { data: {} })),
      send: () => {},
      receive: (ch, cb) => {
                 let poll

                 poll = setInterval(() => {
                                      if (payloads[ch]) {
                                        clearInterval(poll)
                                        cb(payloads[ch])
                                      }
                                    }, 5)
               },
      on: () => () => {},
      acmd: async () => ([]),
    }

    let Bred = await import(${ JSON.stringify(Path.join(repoRoot, 'js', 'bred.mjs')) })

    try {
      Bred.init()
    }
    catch (e) {
      console.log('marker:' + JSON.stringify({ threw: e.message }))
      process.exit(0)
    }

    // Report what the first page built during startup embedded, and whether the
    // probe's answer was already in hand when it was built. The page is built
    // as soon as the answer arrives, so the two are the same clock: a page that
    // exists here was built after the probe answered, and one that does not
    // exist is still waiting for it.
    let deadline = Date.now() + ${ opts.pageWait }

    ;(function look () {
        let sh, buf, srcs, missing

        sh = globalThis.bred._shared()
        buf = sh.welcome?.buf
        if (buf?.co?.querySelectorAll) {
          srcs = [ ...buf.co.querySelectorAll('img') ].map(i => i.getAttribute('src'))
          // A lib/svg path is only wrong when the richer tree is not there; an
          // img/* path is never wrong, and that is the whole contract.
          missing = srcs.filter(src => src && (rich ? 0 : (src.startsWith('lib/svg/') ? 1 : 0)))
          console.log('marker:' + JSON.stringify({ built: true,
                                                   probed: answered > 0,
                                                   srcs,
                                                   missing }))
          process.exit(0)
        }
        if (Date.now() > deadline) {
          console.log('marker:' + JSON.stringify({ built: false,
                                                   probed: answered > 0,
                                                   srcs: [],
                                                   missing: [] }))
          process.exit(0)
        }
        setTimeout(look, 20)
      })()
  `

  res = spawnSync(process.execPath, [ '--input-type=module', '-e', script ],
                  { cwd: repoRoot, encoding: 'utf8', timeout: 120000 })
  markers = (res.stdout || '').split('\n').filter(l => l.startsWith('marker:'))
  return { status: res.status,
           marker: markers.length ? JSON.parse(markers[markers.length - 1].slice('marker:'.length)) : {},
           out: (res.stdout || '').slice(-2000),
           err: (res.stderr || '').slice(-2000) }
}

imgNames = [ 'arrow-down', 'arrow-left', 'arrow-right', 'arrow-up',
             'binary', 'browse', 'c_cpp', 'chat', 'clipboard', 'close',
             'config', 'css', 'dark', 'diagnostic', 'dir', 'docker',
             'dom', 'elisp', 'external', 'handwave', 'help', 'html',
             'javascript', 'json', 'light', 'lisp', 'list', 'log',
             'manpage', 'markdown', 'patch', 'perl', 'python', 'refresh',
             'robot', 'rust', 'save', 'save_edit', 'search', 'sh', 'stop',
             'tex', 'text', 'trash', 'tree', 'x', 'zig' ]

// README.md's "Optional: Install Icons" symlinks lib/svg to all-the-icons.el, a
// richer set that js/bred.mjs's `start1` probes for at startup. The probe sets
// `have`, and Icon.path prefers lib/svg/* while it is set, falling through to the
// img/* icons this repository ships when it is not.
//
// 8eb5bcd9 moved the img/* returns above the `if (have)` block, which made the
// block unreachable and the probe stat img/javascript.svg -- a file the repo
// always ships -- so the probe could only ever print "found". 38c5371e read that
// as dead code and removed both halves, which took the symlinked icons away from
// anyone who had followed the README. These pin the contract instead.
test('setHave', '0 falls back to the img icons that are shipped',
     () => {
       Icon.setHave(0)
       equal(Icon.path('javascript'), 'img/javascript.svg')
     })

test('setHave', '1 prefers the all-the-icons tree the README symlinks',
     () => {
       Icon.setHave(1)
       equal(Icon.path('javascript'), 'lib/svg/devopicons/js.svg')
       Icon.setHave(0)
     })

test('setHave', 'leaves the special icons alone',
     () => {
       Icon.setHave(1)
       equal(Icon.path('bred'), 'img/bred.svg')
       equal(Icon.path('thinking.active'), 'img/thinking-active.svg')
       equal(Icon.path('blank'), 'img/blank.svg')
       Icon.setHave(0)
     })

test('path', 'img for every icon without the symlink',
     () => {
       let ok

       Icon.setHave(0)
       ok = imgNames.filter(name => Icon.path(name) == 'img/' + name + '.svg')
       equal(ok.length, imgNames.length)
     })

// Every icon the module answers has to name a file that exists -- that is the
// property the 8eb5bcd9 regression violated. Checked for the shipped tree, and
// for the symlinked one only when it is actually present.
test('path', 'every named icon is a file that exists',
     () => {
       let missing, root

       root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
       Icon.setHave(0)
       missing = imgNames.filter(name => Fs.existsSync(Path.join(root, Icon.path(name))) == 0)
       equal(missing.length, 0, 'these answer a path that does not exist: ' + missing.join(', '))

       Icon.setHave(1)
       if (Fs.existsSync(Path.join(root, 'lib/svg')))
         missing = imgNames.filter(name => Fs.existsSync(Path.join(root, Icon.path(name))) == 0)
       Icon.setHave(0)
       equal(missing.length, 0, 'these answer a lib/svg path that does not exist: ' +
                                missing.join(', '))
     })

test('path', 'preferred img names',
     () => {
       equal(Icon.path('menu'), 'img/menu.svg')
       equal(Icon.path('shell'), 'img/shell.svg')
       equal(Icon.path('welcome'), 'img/welcome.svg')
       equal(Icon.path('assist'), 'img/assist.svg')
     })

// Every `lib/svg/*` return inside `if (have)` must be reachable. A `return`
// above the block answers some names first, and for those the branch inside the
// block can never fire: the path it names is unreachable dead code that claims
// to be what installing the richer tree gives you, which it never does.
//
// a4027682 restored the block after 38c5371e removed it as dead, and said the
// preferred names (`bred`, `menu`, `thinking.active`, ...) answer `img/` "either
// way". That is the decision; the leftover `if (name == ...)` entries inside the
// block for those names are not, and nothing pinned them. `assist`, `menu`,
// `shell` and `welcome` each had one.
//
// The test reads the block's own claims from the source -- every `if (name ==
// 'x')` between `if (have) {` and the end of the block -- and then asks Icon
// what that name answers with `have` set. A name the earlier `img/` returns
// answer does not switch, and its claim in the block is the defect. Reading the
// source is what lets the assertion be about the claim rather than a hardcoded
// list: deleting the four entries is exactly what removes them from the scan.
function haveBlockClaims
(root) {
  let text, start, depth, at, end, claims

  text = Fs.readFileSync(Path.join(root, 'js/icon.mjs'), 'utf8')
  start = text.indexOf('if (have) {')
  if (start < 0)
    return []
  depth = 0
  end = start
  for (at = start; at < text.length; at++)
    if (text[at] == '{')
      depth++
    else if (text[at] == '}') {
      depth--
      if (depth == 0) {
        end = at
        break
      }
    }
  claims = []
  for (let m of text.slice(start, end).matchAll(/if \(name == '([^']+)'\)/g))
    claims.push(m[ 1 ])
  return claims
}

test('path', 'every name the richer tree block claims actually switches to it',
     () => {
       let root, stuck

       function stays
       (name) {
         let plain, rich

         Icon.setHave(0)
         plain = Icon.path(name)
         Icon.setHave(1)
         rich = Icon.path(name)
         return plain == rich
       }

       root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
       stuck = haveBlockClaims(root).filter(stays)
       Icon.setHave(0)
       equal(stuck.length, 0,
             'these names are answered before `if (have)`, so the lib/svg path their ' +
             'entry claims can never be reached: ' + stuck.join(', '))
     })

test('path', 'special names',
     () => {
       equal(Icon.path('bred'), 'img/bred.svg')
       equal(Icon.path('csv'), 'img/csv.svg')
       equal(Icon.path('prompt'), 'img/prompt-square.svg')
       equal(Icon.path('warning'), 'img/warning.svg')
       equal(Icon.path('thinking.active'), 'img/thinking-active.svg')
       equal(Icon.path('thinking.zen'), 'img/thinking-zen.svg')
     })

test('path', 'letter name',
     () => equal(Icon.path('letter-x'), 'img/letter/letter-x.svg'))

test('path', 'unknown falls back to first letter',
     () => equal(Icon.path('pythonish'), 'img/letter/letter-p.svg'))

// The letter fallback answers `img/letter/letter-<c>.svg` for any name it does
// not know, but `img/letter/` only holds a-z, and the file shipped for exactly
// this case, `letter-question.svg`, was never returned. So a name whose first
// character is not an ascii letter answered a file that is not there, and the
// icon was the browser's missing-image indicator: `Icon.mode('2048')` is
// `letter-2`, and `ext/2048/2048.mjs` makes a buffer in mode `2048`.
test('path', 'a name with no letter is the question icon, not a missing file',
     () => {
       let root, missing

       root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
       Icon.setHave(0)
       equal(Icon.path('2048'), 'img/letter/letter-question.svg')
       equal(Icon.path('?'), 'img/letter/letter-question.svg')
       equal(Icon.path('.hidden'), 'img/letter/letter-question.svg')
       missing = [ '2048', '?', '.hidden' ].filter(n => Fs.existsSync(Path.join(root, Icon.path(n))) == 0)
       equal(missing.length, 0, 'these answer a path that does not exist: ' + missing.join(', '))
     })

test('mode', 'a key with no letter is the question icon',
     () => {
       equal(Icon.mode('2048').name, 'letter-question')
       equal(Icon.mode('?').name, 'letter-question')
     })

test('path', 'blank',
     () => equal(Icon.path('blank'), 'img/blank.svg'))

test('path', 'empty returns blank',
     () => equal(Icon.path(''), 'img/blank.svg'))

test('alt', 'returns name',
     () => equal(Icon.alt('python'), 'python'))

test('mode', 'maps key to name',
     () => {
       equal(Icon.mode('code').name, 'robot')
       equal(Icon.mode('css').name, 'css')
       equal(Icon.mode('plaintext').name, 'text')
       equal(Icon.mode('properties files').name, 'config')
       equal(Icon.mode('latex').name, 'tex')
     })

test('mode', 'unknown falls back to letter',
     () => equal(Icon.mode('ruby').name, 'letter-r'))

test('mode', 'empty returns 0',
     () => equal(Icon.mode(''), 0))

test('mode', 'undefined returns 0',
     () => equal(Icon.mode(), 0))

test('modePath', 'maps mode name to icon',
     () => equal(Icon.modePath('python'), 'img/python.svg'))

test('modePath', 'letter mode with blank gives blank',
     () => equal(Icon.modePath('ruby', 1), 'img/blank.svg'))

test('modePath', 'letter mode gives letter',
     () => equal(Icon.modePath('ruby'), 'img/letter/letter-r.svg'))

test('modePath', 'empty returns blank',
     () => equal(Icon.modePath(''), 'img/blank.svg'))

// The icon probe in js/bred.mjs's `start1` is a round trip to the main
// process, and `start2`/`start3` build the welcome page, the mini bar and the
// dir listing from `Icon.path` results. The probe used to `setHave(1)` first
// and `setHave(0)` only in the callback, which claims the richer tree IS there
// for the whole of the stat -- so every icon those pages embedded was a
// `lib/svg/...` path that never loads, and the welcome page's `.buttonDark`
// showed the browser's missing-image indicator (TRY.md entry 3).
//
// The pin boots the real initialiser in a child process (js/bred.mjs registers
// modes, commands and options at import time, so it cannot share the suite's
// process) with a fake bridge that answers `file.stat` the way the main process
// does, asynchronously on a channel. It asserts the observable: with the
// richer tree absent, the first page built names no `lib/svg` path.
test('probe', 'the first page names no lib/svg path when the tree is absent',
     function tb
     () {
       let res

       // Boots the real initialiser in a child, which is a whole startup.
       this.timeout(120000)
       res = runBoot({ statDelay: 0, richTree: 0, pageWait: 15000 })
       equal(res.status, 0, res.err)
       equal(res.marker.built, true, 'the welcome page was never built: ' + res.out)
       equal(res.marker.missing.length, 0,
             'a shipped icon path was embedded anyway: ' + res.marker.missing.join(', '))
     })

// And the other half of the same contract: a page whose icons cannot be checked
// is the failure the fix removes, so a slow answer must not build the page
// first and repair it later -- nothing may be built until the answer is in.
test('probe', 'no page is built until the probe answers',
     function tb
     () {
       let res

       this.timeout(120000)
       res = runBoot({ statDelay: 4000, richTree: 0, pageWait: 1500 })
       equal(res.status, 0, res.err)
       equal(res.marker.built, false,
             'the page was built while the probe was still out: ' + res.out)
       equal(res.marker.probed, false, 'the probe answered inside the window: ' + res.out)
     })

// When the richer tree IS there, the page uses it and every path exists.
test('probe', 'the page uses the richer tree when it is there',
     function tb
     () {
       let res

       this.timeout(120000)
       res = runBoot({ statDelay: 0, richTree: 1, pageWait: 15000 })
       equal(res.status, 0, res.err)
       equal(res.marker.built, true, 'the welcome page was never built: ' + res.out)
       equal(res.marker.probed, true, 'the page was built after the answer: ' + res.out)
       equal(res.marker.missing.length, 0,
             'these lib/svg paths do not exist: ' + res.marker.missing.join(', '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
