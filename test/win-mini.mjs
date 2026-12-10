// The top bar's right drag spacer is what puts the right frame toggle at the
// main frame's right edge: the spacer sits immediately after the toggle, and
// its own right edge is fixed by the three window controls, so its width has to
// be the gap between that edge and frame1's. `Win.add`'s `syncDragSpacer` reads
// both edges rather than the frame's percentage, because a full tab's frame
// widths sum past 100% and flex shrinks them, so the stored percentages are not
// rendered widths.
//
// No child in the suite has a layout engine (happy-dom's rects are all zero),
// so this pin stubs the two right edges `syncDragSpacer` reads on the real
// window and asserts the width it writes: the gap while a right frame is open,
// and the CSS default back when frame1 reaches the window edge.

import { equal } from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

let tests, repoRoot

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

// Boot the real initialiser headlessly, the way test/win-log.mjs does, then
// stub the two rects the sync reads. The child reports the widths it wrote.
function boot
() {
  let script, res, markers

  script = `
    import { Window } from 'happy-dom'

    let w, payloads, repoRoot

    repoRoot = ${ JSON.stringify(repoRoot) }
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

    function stream (name, data) {
      let ch = 'ch-' + name + '-' + Math.random()

      setTimeout(() => payloads[ch] = data, 0)
      return ch
    }
    function paths () {
      return { home: '/tmp',
               app: repoRoot,
               user: '/tmp',
               cwd: repoRoot,
               shell: '/bin/sh',
               version: 't',
               os: 'linux',
               profile: 'Main',
               backend: 'codemirror',
               devtools: { open: 0 },
               frames: { left: 1, right: 1, right2: 0, right3: 0 } }
    }

    globalThis.tron = {
      cmd: (name, args) => {
             if (name == 'paths')
               return Promise.resolve(paths())
             if (name == 'profile.load')
               return Promise.resolve(stream(name, { data: {} }))
             if (name == 'file.stat') {
               let ch = 'ch-stat-' + Math.random()

               setTimeout(() => payloads[ch] = { err: { message: 'ENOENT', code: 'ENOENT' } },
                          0)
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

    let Bred = await import(repoRoot + '/js/bred.mjs')
    let deadline

    try {
      Bred.init()
    }
    catch (e) {
      console.log('marker:' + JSON.stringify({ threw: e.message }))
      process.exit(0)
    }

    deadline = Date.now() + 15000

    // Wait for the window's frames, not just the window: Win.make pushes the
    // win into shared state before it builds the areas, and a tab's frame1 is
    // what syncDragSpacer reads.
    ;(function look () {
        let sh, win, spacer, f, open, closed

        sh = globalThis.bred._shared()
        win = sh.win?.wins?.[0]
        if (win?.frame1) {
          spacer = win.mini.querySelector('.mini-drag-spacer')
          f = win.frame1

          // A 300px sidebar: the spacer's right edge is at 1000, frame1 ends at 700.
          spacer.getBoundingClientRect = () => ({ right: 1000 })
          f.el.getBoundingClientRect = () => ({ right: 700 })
          win.syncDragSpacer()
          open = spacer.style.width

          // The right side closed: frame1 reaches the window edge, so the gap is 0.
          f.el.getBoundingClientRect = () => ({ right: 1000 })
          win.syncDragSpacer()
          closed = spacer.style.width

          console.log('marker:' + JSON.stringify({ built: 1, open, closed }))
          process.exit(0)
        }
        if (Date.now() > deadline) {
          console.log('marker:' + JSON.stringify({ built: 0 }))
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

test('drag spacer', 'the spacer is the gap from its right edge to frame1',
     function
     () {
       let res

       // The check boots the real initialiser in a child, which is over a
       // second of work: mocha's two-second default would race it.
       this.timeout(120000)
       res = boot()
       equal(res.status, 0, res.err)
       equal(res.marker.built, 1, 'the initialiser built no window: ' + res.out)
       equal(res.marker.open, '300px', 'the spacer spans the open sidebar')
       equal(res.marker.closed, '', 'with no right frame the CSS width comes back')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
