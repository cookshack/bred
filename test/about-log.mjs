import { equal } from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import Path from 'node:path'
import Url from 'node:url'

// The message log is what the user reads when something goes wrong, so changing
// an option must add nothing to it. `d()` is not silent: it pushes a 'debug'
// message that js/about.mjs itself draws like any other. Its Opt.onSet(0) and
// Opt.onSetBuf(0) handlers -- the ones that keep an open Options page current --
// opened with `d('ABOUT opt ' + name ...)`, and every Opt.set runs them. An
// editor option click, the welcome page re-applying its defaults, the font-size
// zoom: one change filled the user's Messages log with 30-odd lines before
// anything was wrong. The handlers themselves are needed; only the log line is
// debris.
//
// The pin boots the real initialiser in a child process, for the reason
// test/bred-log.mjs gives: js/bred.mjs registers modes, commands and options at
// import time, so loading it into the suite's process would leave that state
// behind for every other file, and the option change needs the whole registry
// the handlers live in.

let tests, repoRoot

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// Boot the real initialiser, change one option, and report every message the
// change wrote, with the file each message is attributed to. A tracer on the
// same general hook as the handler under test says the change was dispatched:
// without it a broken Opt.set would also write no debris and the pin would pass.
function runOptionChange
() {
  let script, res, markers

  script = `
    import { Window } from 'happy-dom'

    let w, payloads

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
      cmd: (name, args) => {
             if (name == 'paths')
               return Promise.resolve(paths())
             if (name == 'profile.load')
               return Promise.resolve(stream(name, { data: {} }))
             if (name == 'file.stat') {
               // A stat of a path that is not there is an error, whatever the
               // path is: the probe stats lib/svg, which this checkout lacks.
               let ch = 'ch-stat-' + Math.random()

               setTimeout(() => payloads[ch] = { err: { message: 'ENOENT', code: 'ENOENT' } }, 0)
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

    let deadline = Date.now() + 15000

    ;(function look () {
        let sh, buf

        sh = globalThis.bred._shared()
        buf = sh.welcome?.buf
        if (buf?.co || Date.now() > deadline) {
          let before, fired

          fired = 0
          // The same hook the handler under test is on, so a change that never
          // reached the handlers is not mistaken for a quiet one.
          globalThis.bred.Opt.onSet(0, () => fired += 1)
          before = globalThis.bred.Mess.messages().length
          globalThis.bred.Opt.set('core.welcome.enabled', 0)
          setTimeout(() => {
                       let msgs

                       msgs = globalThis.bred.Mess.messages().slice(before)
                       console.log('marker:' + JSON.stringify({ built: !!buf?.co,
                                                                fired,
                                                                msgs: msgs.map(m => ({ type: m.type,
                                                                                       file: String(m.file),
                                                                                       text: String(m.text) })) }))
                       process.exit(0)
                     }, 500)
          return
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

tests = {}
repoRoot = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')

test('log', 'changing an option writes no ABOUT debug line',
     function tb
     () {
       let res, debris

       // Boots the real initialiser in a child, which is a whole startup.
       this.timeout(120000)
       res = runOptionChange()
       equal(res.status, 0, res.err)
       // Without these a boot or a change that never ran would pass the
       // assertion below.
       equal(res.marker.built, true, 'the welcome page was never built: ' + res.out)
       equal(res.marker.fired > 0, true, 'the option change reached no onSet handler: ' + res.out)
       debris = (res.marker.msgs || [])
         .filter(m => m.type == 'debug' && m.file.endsWith('js/about.mjs'))
         .map(m => m.text)
       equal(debris.length, 0, 'changing an option wrote: ' + debris.join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
