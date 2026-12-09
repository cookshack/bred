// A yell used to be a quiet 1.2rem line in the top bar, cleared by the next
// keypress: every key calls `Mess.say('')` (js/Em.mjs), which ran
// `Mess.echoMore('')`, so a yell raised while typing was wiped by the next
// character. `Mess.yell` now adds `yell-hot` to `#mini` for five seconds (the
// bar grows, the message inverts) and `echoMore` leaves the bar alone while
// that timer is live, then the quiet red `yell` state remains.
//
// No child in the suite has a layout engine, so this pin drives the classes and
// the timer: it boots the real window like test/win-mini.mjs, captures the
// five-second timer, and asserts that a say during it changes nothing, that
// firing it drops only `yell-hot`, and that a second yell replaces the timer.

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

    ;(function look () {
        let sh, win

        sh = globalThis.bred._shared()
        win = sh.win?.wins?.[0]
        if (win?.frame1) {
          run(win)
          return
        }
        if (Date.now() > deadline) {
          console.log('marker:' + JSON.stringify({ built: 0 }))
          process.exit(0)
        }
        setTimeout(look, 20)
      })()

    async function run (win) {
      let Mess, pending, realSet, realClear, live, out

      Mess = await import(repoRoot + '/js/mess.mjs')

      // Capture the five-second timer instead of waiting for it. Existing
      // timers were armed with the real one; only the yell uses these.
      realSet = globalThis.setTimeout
      realClear = globalThis.clearTimeout
      pending = []
      globalThis.setTimeout = (cb, ms) => {
        let t = { cb, ms, cleared: 0 }

        pending.push(t)
        return t
      }
      globalThis.clearTimeout = t => {
        if (typeof t == 'object' && t)
          t.cleared = 1
        else
          realClear(t)
      }
      live = () => pending.filter(t => (t.ms == 5000) && (t.cleared == 0))

      out = {}

      Mess.yell('boom')
      out.start = { hot: win.mini.classList.contains('yell-hot'),
                    yell: win.mini.classList.contains('yell'),
                    text: win.echo.innerText,
                    timers: live().length }

      // A key press or progress message during the hot window must not erase it.
      Mess.say('')
      out.held = { hot: win.mini.classList.contains('yell-hot'),
                   yell: win.mini.classList.contains('yell'),
                   text: win.echo.innerText }

      // The timer fires: only the loud state ends, the quiet yell stays.
      if (live().length)
        live()[0].cb()
      pending.forEach(t => {
                        if (t.ms == 5000)
                          t.cleared = 1
                      })
      out.expired = { hot: win.mini.classList.contains('yell-hot'),
                      yell: win.mini.classList.contains('yell'),
                      text: win.echo.innerText }

      // After the window, a say clears it as it always did.
      Mess.say('')
      out.cleared = { hot: win.mini.classList.contains('yell-hot'),
                      yell: win.mini.classList.contains('yell'),
                      text: win.echo.innerText }

      // A new yell restarts the window rather than stacking timers.
      Mess.yell('one')
      Mess.yell('two')
      out.restart = { hot: win.mini.classList.contains('yell-hot'),
                      text: win.echo.innerText,
                      timers: live().length }

      console.log('marker:' + JSON.stringify({ built: 1, ...out }))
      process.exit(0)
    }
  `

  res = spawnSync(process.execPath, [ '--input-type=module', '-e', script ],
                  { cwd: repoRoot, encoding: 'utf8', timeout: 120000 })
  markers = (res.stdout || '').split('\n').filter(l => l.startsWith('marker:'))
  return { status: res.status,
           marker: markers.length ? JSON.parse(markers[markers.length - 1].slice('marker:'.length)) : {},
           out: (res.stdout || '').slice(-3000),
           err: (res.stderr || '').slice(-3000) }
}

test('hot window', 'a yell inverts the message for five seconds, then stays quiet',
     () => {
       let res, m

       res = boot()
       m = res.marker
       equal(res.status, 0, res.err)
       equal(m.built, 1, 'the initialiser built no window: ' + res.out)

       equal(m.start.hot, true, 'the bar is hot')
       equal(m.start.yell, true, 'the quiet yell class is present too')
       equal(m.start.text, 'boom', 'the message is shown')
       equal(m.start.timers, 1, 'one five-second timer is armed')

       equal(m.held.hot, true, 'a say during the window keeps the bar hot')
       equal(m.held.yell, true, 'a say during the window keeps the yell')
       equal(m.held.text, 'boom', 'a say during the window does not replace the message')

       equal(m.expired.hot, false, 'the timer ends the hot state')
       equal(m.expired.yell, true, 'the quiet yell survives the timer')
       equal(m.expired.text, 'boom', 'the message survives the timer')

       equal(m.cleared.hot, false, 'nothing is hot after the window')
       equal(m.cleared.yell, false, 'a say after the window clears the yell')
       equal(m.cleared.text, '', 'a say after the window empties the echo')

       equal(m.restart.hot, true, 'a second yell starts a new hot window')
       equal(m.restart.text, 'two', 'the newest message wins')
       equal(m.restart.timers, 1, 'a second yell replaces the timer instead of stacking')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
