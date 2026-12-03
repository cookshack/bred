import { equal } from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import Path from 'node:path'
import Url from 'node:url'

// The message log is what the user reads when something goes wrong, so an
// ordinary start must add nothing to it. `d()` is not silent: it pushes a
// 'debug' message that js/about.mjs draws like any other, and js/bred.mjs's
// initPackages/initDoc/start1/start2/start3 and initCmds run on every boot,
// writing their phase markers ('start1', 'init packages', 'initCss', 'start2
// (backend is loaded)', 'init bindings', 'building', 'init handlers', 'filling
// panes', 'running welcome', 'loading init', 'get paths'), the whole paths
// object, and a line for each socket-open-file/socket file closed. Before
// anything is wrong, the log is already a startup trace.
//
// The pin boots the real initialiser in a child process: js/bred.mjs registers
// modes, commands and options at import time, so loading it into the suite's
// process would leave that state behind for every other file, and the startup
// it runs is the thing under test. The same harness as test/icon.mjs.

let tests, repoRoot

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// Boot the real initialiser and report every message it wrote, with the file
// the message is attributed to. It has to be a child: see above.
function runBoot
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
        let sh, buf, msgs

        sh = globalThis.bred._shared()
        buf = sh.welcome?.buf
        if (buf?.co || Date.now() > deadline) {
          msgs = globalThis.bred.Mess.messages().map(m => ({ type: m.type,
                                                             file: String(m.file),
                                                             text: String(m.text) }))
          console.log('marker:' + JSON.stringify({ built: !!buf?.co, msgs }))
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

// Every debug message a start wrote, as 'js/file.mjs: text', so a failure names
// the file as well as the line. The pin read js/bred.mjs only, and the sweep
// that emptied the start's log did it one file at a time: each file got a pin
// of its own, so the last line still writing was the one file nobody had a pin
// for -- js/browse.mjs's `d(mo)` in initWeb, which logged the Web mode object
// on every start. The claim is about the whole start, so the pin does too.
function startDebris
(msgs) {
  return (msgs || [])
    .filter(m => m.type == 'debug')
    .map(m => String(m.file).split('/').slice(-2).join('/') + ': ' + m.text)
}

// The start's other informational channel. `debug` was the type the sweep above
// pinned, and it is not the only one that draws: `Mess.log` pushes a 'log'
// message that js/about.mjs draws like any other, and start1 wrote its whole
// paths summary through it -- 'backend: codemirror', home, app, user, cwd and
// profile -- plus ed's 'Backend: CodeMirror', and the icon probe logged the
// ENOENT from its stat. `say` is excluded because the progress and result lines
// ('Building...', 'Ready!') are the start talking to the user on purpose;
// `yell` is an error and stays. What is left is a log line, which reports
// nothing the user can act on.
function startNoise
(msgs) {
  return (msgs || [])
    .filter(m => m.type == 'log')
    .map(m => String(m.file).split('/').slice(-2).join('/') + ': ' + m.text)
}

tests = {}
repoRoot = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')

test('log', 'a start writes no debug line',
     function tb
     () {
       let res, debris

       // Boots the real initialiser in a child, which is a whole startup.
       this.timeout(120000)
       res = runBoot()
       equal(res.status, 0, res.err)
       // Without this a boot that never ran would pass the assertion below.
       equal(res.marker.built, true, 'the welcome page was never built: ' + res.out)
       debris = startDebris(res.marker.msgs)
       equal(debris.length, 0, 'a start wrote: ' + debris.join(' | '))
     })

test('log', 'a start writes no plain log line either',
     function tb
     () {
       let res, noise

       this.timeout(120000)
       res = runBoot()
       equal(res.status, 0, res.err)
       equal(res.marker.built, true, 'the welcome page was never built: ' + res.out)
       noise = startNoise(res.marker.msgs)
       // The stylesheets cannot be imported under Node in this harness, so the
       // yells it reports for them are not this test's; only the log lines are.
       equal(noise.length, 0, 'a start wrote: ' + noise.join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
