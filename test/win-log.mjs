import { equal } from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// The message log is what the user reads when something goes wrong, so building
// the window at startup must add nothing to it. `d()` is not silent: it pushes a
// 'debug' message that js/about.mjs draws like any other. js/win.mjs's Win.make
// logs each area as it builds it -- 'setting up win', 'adding hover', 'adding
// diag', 'adding tooltip', 'adding main area', 'adding main tab', 'appending to
// outer' -- so every start put seven debug lines in the log before anything was
// wrong, and every 'new window' added seven more. The areas themselves must
// stay, so the same test asks for the silence and for the built window.
//
// Same shape as the style, wode-hi, menu, ed, open, view and pane startup logs
// (ch151-ch204). The boot runs in a child process because js/bred.mjs registers
// modes, commands and options at import time; loading it into the suite's one
// process would leave that state behind for every other file.

let tests, repoRoot

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

// Boot the real initialiser headlessly, the way test/icon.mjs does: happy-dom
// for the DOM and a fake tron that answers the channels start1/start2/start3
// reach for. The child reports the window the initialiser built and the debug
// messages js/win.mjs pushed while building it.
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
    let Mess = await import(repoRoot + '/js/mess.mjs')
    let deadline

    try {
      Bred.init()
    }
    catch (e) {
      console.log('marker:' + JSON.stringify({ threw: e.message }))
      process.exit(0)
    }

    deadline = Date.now() + 15000

    // The window exists once Win.make has run, which is the moment the debris
    // is in the log. Report it with the areas it built, so a fix that removes
    // the logging and the building together fails here.
    ;(function look () {
        let sh, win, debris

        sh = globalThis.bred._shared()
        win = sh.win?.wins?.[0]
        if (win) {
          debris = Mess.messages()
                         .filter(m => m.type == 'debug' && String(m.file).endsWith('js/win.mjs'))
                         .map(m => m.text)
          console.log('marker:' + JSON.stringify({ built: 1,
                                                   areas: win.areas.map(a => a.name),
                                                   debris }))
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

test('log', 'building the window writes no WIN debug lines',
     function
     () {
       let res

       // The check boots the real initialiser in a child, which is over a
       // second of work: mocha's two-second default would race it.
       this.timeout(120000)
       res = boot()
       equal(res.status, 0, res.err)
       equal(res.marker.built, 1, 'the initialiser built no window: ' + res.out)
       equal(res.marker.debris.length, 0,
             'building the window wrote: ' + res.marker.debris.join(' | '))
       // The areas the window is made of; the logging sat between these calls.
       equal(res.marker.areas.includes('bred-top'), true, res.marker.areas.join(','))
       equal(res.marker.areas.includes('bred-main'), true, res.marker.areas.join(','))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
