import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

import * as Cmd from '../js/cmd.mjs'
import * as Mode from '../js/mode.mjs'

let tests, _shared, root

root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The warnings a command emits. `runMo`'s two diagnostics are the only output
// it has for a command it could not run, so a test has to read them.
function warnOf
(fn) {
  let out, warn

  out = []
  warn = console.warn
  console.warn = msg => out.push(msg)
  try {
    fn()
  }
  finally {
    console.warn = warn
  }
  return out
}

// Every .mjs under js/ and ext/, the trees the app loads, as paths relative to
// the repository so a failure names the file a reader types.
function treeFiles
() {
  let out

  out = []
  ;[ 'js', 'ext' ].forEach(dir => walkTree(Path.join(root, dir), out))
  return out.map(f => Path.relative(root, f)).sort()
}

function walkTree
(dir, out) {
  if (Fs.existsSync(dir) == 0)
    return
  Fs.readdirSync(dir, { withFileTypes: true }).forEach(e => {
                                                         let p

                                                         p = Path.join(dir, e.name)
                                                         if (e.isDirectory()) {
                                                           if ([ 'lib', 'node_modules', 'init' ].includes(e.name) || e.name.startsWith('.'))
                                                             return
                                                           walkTree(p, out)
                                                           return
                                                         }
                                                         if (e.name.endsWith('.mjs'))
                                                           out.push(p)
                                                       })
}

// The commands `Mode.add` registers for the modes themselves: mode.mjs adds a
// global `Cmd.add(key + ' mode')` for every spec, which is the switch a minor
// mode is turned on and off with.
function modeCommandsIn
(text) {
  let out

  out = []
  for (let m of text.matchAll(/Mode\.add\(\s*'([^']+)'/g))
    out.push({ name: Cmd.canon(m[ 1 ]) + ' Mode',
               at: m.index })
  return out
}

function literalAddsIn
(text) {
  let out

  out = []
  for (let m of text.matchAll(/Cmd\.add\(\s*'([^']+)'/g))
    out.push({ name: Cmd.canon(m[ 1 ]),
               at: m.index })
  return out
}

function lineAt
(text, at) {
  return text.slice(0, at).split('\n').length
}

// The tree as `{ path, text }`, so the same scan can be run over a planted
// pair of lines as over js/ and ext/.
function treeTexts
() {
  return treeFiles().map(f => ({ path: f, text: Fs.readFileSync(Path.join(root, f), 'utf8') }))
}

// Where a mode's own command is replaced by a literal registration of the same
// canonical name. Comments are read as code, the way bin/check-dispatch.mjs
// reads its registration surface: a commented-out `Cmd.add` still names the
// command a reader would bring back.
function modeCmdClashes
(items) {
  let modes, literals, out

  modes = new Map()
  literals = new Map()
  out = []
  for (let item of items) {
    let list

    list = modeCommandsIn(item.text).map(c => ({ name: c.name, where: item.path + ':' + lineAt(item.text, c.at) }))
    list.forEach(c => modes.set(c.name, (modes.get(c.name) || []).concat(c.where)))
    list = literalAddsIn(item.text).map(c => ({ name: c.name, where: item.path + ':' + lineAt(item.text, c.at) }))
    list.forEach(c => literals.set(c.name, (literals.get(c.name) || []).concat(c.where)))
  }
  for (let [ name, sites ] of literals)
    if (modes.has(name))
      out.push(name + ': mode ' + modes.get(name).join(' ') +
               ' vs Cmd.add ' + sites.join(' '))
  return out
}

globalThis.document = { dispatchEvent: () => {},
                        documentElement: { style: {} } }
globalThis.Element = class Element {}
globalThis.HTMLDocument = class HTMLDocument {}
_shared = globalThis.bred?._shared?.() || {}
_shared.opt = _shared.opt || { values: {}, types: {} }
globalThis.bred = { _shared: () => _shared }
globalThis.tron = { acmd: async () => undefined }

Cmd.init()

tests = {}

test('canon', 'capitalizes words',
     () => {
       equal(Cmd.canon('buffer end'), 'Buffer End')
     })

test('canon', 'single word',
     () => {
       equal(Cmd.canon('single'), 'Single')
     })

test('canon', 'trims then capitalizes',
     () => {
       equal(Cmd.canon('  a b  '), 'A B')
     })

test('canon', 'empty name',
     () => {
       equal(Cmd.canon(''), '')
     })

test('add', 'get returns command with name and cb',
     () => {
       let c

       Cmd.add('do thing', () => {})
       c = Cmd.get('do thing')
       equal(c.name, 'Do Thing')
       equal(typeof c.cb, 'function')
     })

test('add', 'with mode stores on mode cmds',
     () => {
       let mo

       mo = { name: 'Fk', key: 'fk' }
       Cmd.add('mode only', () => {}, mo)
       equal(typeof mo.cmds['Mode Only'], 'object')
     })

test('get', 'falls back to global when no mode',
     () => {
       let c

       Cmd.add('plain cmd', () => {})
       c = Cmd.get('plain cmd', {})
       equal(c.name, 'Plain Cmd')
     })

test('get', 'mode command found via buf mode',
     () => {
       let mo

       mo = { name: 'Fk', key: 'fk', cmds: { 'Mode Cmd': { name: 'Mode Cmd' } } }
       equal(Cmd.get('mode cmd', { mode: mo }).name, 'Mode Cmd')
     })

test('get', 'minor command found before mode',
     () => {
       let buf, minor, mo

       mo = { name: 'Fk', key: 'fk', cmds: { 'Shared': { name: 'Shared' } } }
       minor = { cmds: { 'Shared': { name: 'Shared (minor)' } } }
       buf = { mode: mo, minors: [ minor ] }
       equal(Cmd.get('shared', buf).name, 'Shared (minor)')
     })

test('get', 'parent mode command found',
     () => {
       let buf, mo, pm

       pm = Mode.add('cmdpar-test', {})
       pm.cmds = { 'Parent Cmd': { name: 'Parent Cmd' } }
       mo = { name: 'Fk', key: 'fk', parentsForEm: [ 'cmdpar-test' ] }
       buf = { mode: mo }
       equal(Cmd.get('parent cmd', buf).name, 'Parent Cmd')
     })

test('getMo', 'command in mode by key',
     () => {
       let pm

       pm = Mode.add('cmdmo-test', {})
       pm.cmds = { 'Mode Only': { name: 'Mode Only' } }
       equal(Cmd.getMo('mode only', 'cmdmo-test').name, 'Mode Only')
     })

test('getMo', 'missing mode returns 0',
     () => {
       equal(Cmd.getMo('mode only', 'no-such-mode'), 0)
     })

test('getAll', 'combines global mode minor and parent',
     () => {
       let buf, minor, mo, names, pm

       pm = Mode.add('cmdall-test', {})
       pm.cmds = { 'Parent': { name: 'Parent' } }
       mo = { name: 'Fk',
              key: 'fk',
              parentsForEm: [ 'cmdall-test' ],
              cmds: { 'Mode Cmd': { name: 'Mode Cmd' } } }
       minor = { cmds: { 'Minor Cmd': { name: 'Minor Cmd' } } }
       buf = { mode: mo, minors: [ minor ] }
       Cmd.add('global cmd', () => {})
       names = Cmd.getAll(buf).map(c => c.name)
       equal(names.includes('Parent'), true)
       equal(names.includes('Mode Cmd'), true)
       equal(names.includes('Minor Cmd'), true)
       equal(names.includes('Global Cmd'), true)
     })

test('exec', 'records last command',
     () => {
       Cmd.add('recorded cmd', () => {})
       Cmd.exec('recorded cmd', undefined, 1)
       equal(Cmd.last(), 'Recorded Cmd')
     })

test('exec', 'passes universal arg to cb',
     () => {
       let got

       Cmd.add('arg cmd', u => got = u)
       Cmd.exec('arg cmd', undefined, 9)
       equal(got, 9)
     })

test('exec', 'adds to history',
     () => {
       let i

       Cmd.add('history cmd', () => {})
       Cmd.exec('history cmd', undefined, 1)
       i = Cmd.hist.items.findIndex(item => item == 'History Cmd')
       equal(i > -1, true)
     })

test('run', 'records last but not history',
     () => {
       Cmd.add('run kept', () => {})
       Cmd.add('run checked', () => {})
       Cmd.exec('run kept', undefined, 1)
       Cmd.run('run checked', undefined, 1)
       equal(Cmd.last(), 'Run Checked')
       equal(Cmd.hist.nth(0), 'Run Kept')
     })

test('universal', 'default is 1',
     () => {
       equal(Cmd.universal('foo'), 1)
     })

test('universal', 'setUniversal makes 4 then resets',
     () => {
       let a, b

       Cmd.setUniversal()
       a = Cmd.universal('foo')
       b = Cmd.universal('foo')
       equal(a, 4)
       equal(b, 1)
     })

test('universal', 'repeats argument keeps value',
     () => {
       let a

       Cmd.add('Universal Argument', () => {})
       Cmd.setUniversal()
       Cmd.exec('Universal Argument', undefined, 1)
       a = Cmd.universal('Universal Argument')
       equal(a, 4)
       equal(Cmd.universal('Universal Argument'), 4)
     })

test('flagLast', 'set during command read after',
     () => {
       let got

       Cmd.flagLast('flag1', 7)
       equal(Cmd.lastFlag('flag1'), 7)
       got = Cmd.lastFlag('flag1')
       equal(got, 7)
     })

test('remove', 'deletes from registry',
     () => {
       Cmd.add('remove me', () => {})
       Cmd.remove('remove me')
       equal(Cmd.get('remove me'), undefined)
     })

test('remove', 'deletes a mode command from the mode that owns it',
     () => {
       let mo

       mo = Mode.add('cmdrm-mode', {})
       Cmd.add('mode remove me', () => {}, mo)
       Cmd.remove('mode remove me')
       equal(Cmd.getMo('mode remove me', 'cmdrm-mode'), 0)
       equal(Cmd.get('mode remove me', { mode: mo, minors: [] }), undefined)
     })

test('remove', 'deletes a name defined on two modes',
     () => {
       let a, b

       a = Mode.add('cmdrm-two-a', {})
       b = Mode.add('cmdrm-two-b', {})
       Cmd.add('mode shared remove', () => {}, a)
       Cmd.add('mode shared remove', () => {}, b)
       Cmd.remove('mode shared remove')
       equal(Cmd.getMo('mode shared remove', 'cmdrm-two-a'), 0)
       equal(Cmd.getMo('mode shared remove', 'cmdrm-two-b'), 0)
     })

test('runMo', 'runs command in mode with arg',
     () => {
       let got, mo

       mo = Mode.add('rmo-key', {})
       Cmd.add('rmo cmd', arg => got = arg, mo)
       Cmd.runMo('rmo cmd', 'rmo-key', 9)
       equal(got, 9)
       equal(Cmd.last(), 'Rmo Cmd')
     })

test('runMo', 'missing cb leaves last',
     () => {
       let before, mo

       mo = Mode.add('rmo-miss-key', {})
       mo.cmds = { 'Rmo Miss': { name: 'Rmo Miss' } }
       before = Cmd.last()
       Cmd.runMo('rmo miss', 'rmo-miss-key', 9)
       equal(Cmd.last(), before)
     })

test('runMo', 'missing name leaves last',
     () => {
       let before

       Mode.add('rmo-noget-key', {})
       before = Cmd.last()
       Cmd.runMo('no such command', 'rmo-noget-key', 9)
       equal(Cmd.last(), before)
     })

// The two diagnostics are swapped: a mode command that is registered without a
// cb says the command is missing, and a name that is not registered says its cb
// is missing. execOrRun, ten lines above, reports the same two cases the right
// way round, so one of the two is a copy-paste and the wrong one is runMo.
test('runMo', 'a registered command with no cb says the cb is missing',
     () => {
       let mo, warns

       mo = Mode.add('rmo-nocb-key', {})
       mo.cmds = { 'Rmo No Cb': { name: 'Rmo No Cb' } }
       warns = warnOf(() => Cmd.runMo('rmo no cb', 'rmo-nocb-key', 9))
       equal(warns.length, 1)
       equal(warns[0].includes('missing cb'), true, 'got: ' + warns[0])
       equal(warns[0].includes('missing:'), false, 'got: ' + warns[0])
     })

test('runMo', 'an unknown name says the command is missing',
     () => {
       let warns

       Mode.add('rmo-unknown-key', {})
       warns = warnOf(() => Cmd.runMo('rmo unknown', 'rmo-unknown-key', 9))
       equal(warns.length, 1)
       equal(warns[0].includes('missing cb'), false, 'got: ' + warns[0])
       equal(warns[0].includes('missing:'), true, 'got: ' + warns[0])
     })

// The rule: no literal `Cmd.add` may name the command `Mode.add` makes for a
// mode. That command is the switch a minor mode is turned on and off with
// (`buf.toggleMode`), and `add` answers a name it already holds by assigning
// the new body over the old one, so a second registration of the name is a
// replacement, not a second command -- the toggle then cannot run.
//
// js/view-mode.mjs was the one site: `Mode.add('View', { minor: 1 })` installs
// 'View Mode' and `Cmd.add('view mode')` seven lines later replaced it with a
// body that only adds the mode, so a buffer that had View mode kept it. The
// scan is 72 mode commands against the 522 literal `Cmd.add` names in js/ and
// ext/, and it is what keeps the next mode's switch alive.
//
// A warning from `add` on every replacement is the obvious alternative and it
// is wrong: an extension's `init` and a test's setup legitimately re-add a name
// with a new closure (ext/samples/samples.mjs, test/save.mjs), so the rule is
// stated over the one surface where the replaced body can never come back.
test('add', 'a planted literal registration of a mode command is caught',
     () => {
       let bad, items

       items = [ { path: 'js/planted-mode.mjs',
                   text: [ "  mode = Mode.add('Planted', { minor: 1 })",
                           "  Cmd.add('planted mode', () => 1)" ].join('\n') } ]
       bad = modeCmdClashes(items)
       equal(bad.length, 1)
       equal(bad[0].includes('Planted Mode'), true, 'got: ' + bad[0])
       equal(bad[0].includes('js/planted-mode.mjs:2'), true, 'names the replacement: ' + bad[0])
     })

test('add', 'no literal Cmd.add replaces the command Mode.add makes for a mode',
     () => {
       let bad

       bad = modeCmdClashes(treeTexts())
       equal(bad.length, 0, bad.join('\n'))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
