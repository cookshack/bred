import { equal } from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import Path from 'node:path'
import Url from 'node:url'

// Lang and Langs both registered a copy of Describe Cmd's `source` command and
// bound `s` to it. Its handler reads `.describe_cmd-file` and
// `.describe_cmd-line` out of the current view, but neither Lang nor Langs
// draws that markup: pressing `s` there queried null and threw
// `TypeError: Cannot read properties of null (reading 'innerText')` out of
// `Em.look`'s command run instead of doing nothing.
//
// The pin boots the real initialiser in a child process, for the reason
// test/about-log.mjs gives: js/bred.mjs registers modes, commands and options at
// import time, so loading it into the suite's process would leave that state
// behind for every other file. It opens the real Langs and Lang buffers, asks
// the real Em map what `s` resolves to, and runs that command the way
// Em.handle would.

let tests, repoRoot

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function runPressS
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
        if (buf?.co || Date.now() > deadline)
          return press()
        setTimeout(look, 20)
      })()

    function press
    () {
      let br, out

      br = globalThis.bred
      out = { built: !!globalThis.bred._shared().welcome?.buf?.co }

      function tryKey
      (key, label) {
        let b, to, threw

        b = br.Pane.current().buf
        to = undefined
        threw = ''
        try {
          br.Em.look([ { e: { key, type: 'keydown' }, mouse: 0 } ],
                     br.Em.mainGetActive(b), b, (map, t) => to = t)
        }
        catch (e) {
          threw = e.constructor.name + ': ' + e.message
        }
        if (to && (threw == ''))
          try {
            br.Cmd.run(to, b, 1, { e: { key } })
          }
          catch (e) {
            threw = e.constructor.name + ': ' + e.message
          }
        out[label] = { mode: b.mode?.key,
                       to,
                       threw }
      }

      br.Cmd.run('langs')
      tryKey('s', 'langs')
      br.Cmd.run('lang', br.Pane.current().buf, 1, { e: { button: 0, target: { dataset: { id: 'text' } } } })
      tryKey('s', 'lang')
      console.log('marker:' + JSON.stringify(out))
      process.exit(0)
    }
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

test('about', 'pressing s in a Lang or Langs buffer does not throw',
     function tb
     () {
       let res

       // Boots the real initialiser in a child, which is a whole startup.
       this.timeout(120000)
       res = runPressS()
       equal(res.status, 0, res.err)
       equal(res.marker.built, true, 'the welcome page was never built: ' + res.out)
       equal(res.marker.langs?.mode, 'langs', 'Langs did not open: ' + res.out)
       equal(res.marker.langs?.threw, '', 'pressing s in Langs threw: ' + res.marker.langs?.threw)
       equal(res.marker.lang?.mode, 'lang', 'Lang did not open: ' + res.out)
       equal(res.marker.lang?.threw, '', 'pressing s in Lang threw: ' + res.marker.lang?.threw)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
