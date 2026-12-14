import { deepEqual, equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import { fileURLToPath } from 'node:url'

import * as Em from '../js/Em.mjs'

// An extension's free() must take back the commands its init() registered on
// the GLOBAL registry (Cmd.add with no mode): Ext.remove deletes the module and
// hands it `free`, but the command object outlives both, so the command still
// runs against a mode that no longer exists. A command added on a mode is a
// different case -- it goes with the mode -- so the rule does not ask free() to
// remove it, and must not: Cmd.remove deletes by name from the global registry
// and every mode, so removing a mode command called 'line start' would take
// core's with it.
//
// The rule is therefore: every literal name handed to a two-argument Cmd.add in
// an extension's modules must be handed to Cmd.remove in one of its free()
// bodies, and every Cmd.remove in a free() must name a command the extension
// registers, since a stray remove is a typo that eats a core command. Both
// directions are scans over the source, because these extensions cannot be
// initialised without a real browser: their init() wants Buf, Ed, Prompt and a
// DOM, not a registry.
//
// The same rule covers a mode, one layer in. `Mode.add` registers the mode and
// the global '<key> mode' command, and nothing else takes either back:
// `Cmd.removeOwned` walks commands and never a mode, and a mode's own `cmds`
// live on the object, so a free() that forgets `Mode.remove` leaves an unloaded
// extension's mode reachable and its '<key> mode' command in the list.
//
// The same rule covers an `Em.on` binding, which is the third registration an
// init() makes and the only one with no owner: `Cmd.removeOwned` walks the
// command maps and never an event map, and `Em` exported no removal at all, so
// a key an extension binds outlived the module. It bites at the ROOT map -- a
// mode's own `em` goes with the mode object, but a two-argument
// `Em.on(seq, 'command')` writes into `Em`'s root map, which every buffer in
// the app searches last, so after `Remove Extension` the key still resolved
// against a command free() had just deleted and `Cmd.run` warned `run
// missing`. `Em.remove` is what a free() calls now, and ext/spell's `A-$` is
// the one root binding the tree had.
//
// An extension is scanned as a directory rather than one module, because the two
// halves can sit in different files: ext/code adds 'Code Sessions' in
// sessions.mjs and its free() lives in code.mjs. And a file with no free() is no
// exception -- `unload()` runs `Cmd.removeOwned` and nothing else, so a mode an
// extension adds with no free() to remove it is still registered after the
// extension is gone. That exemption had hidden ext/code, which has no free() and
// leaves all three of its modes; the list was also seven hardcoded names out of
// twenty-five directories, so eighteen extensions could leak a command or a mode
// and the check still passed. It is every directory with a main module now,
// which is the set `ext/loadAll` loads.

let tests, root, exts

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}
root = Path.join(Path.dirname(fileURLToPath(import.meta.url)), '..')
exts = extNames()

// `Em.remove`/`Em.seqA` need `Em`'s registry: `split` builds submaps through
// `Em.add`, so a map made by `em.mjs` alone cannot be bound into. Initialising
// here, at load, is what a test file may do -- calling it in a test body is
// what wipes a co-loaded suite's load-time bindings (ch129; test/em.mjs says
// so).
Em.init()

function skipString
(text, i) {
  let q

  q = text[ i ]
  i += 1
  while (i < text.length)
    if (text[ i ] == '\\')
      i += 2
    else if (text[ i ] == q)
      return i + 1
    else
      i += 1
  return i
}

function lineEnd
(text, i) {
  let nl

  nl = text.indexOf('\n', i)
  return (nl < 0) ? text.length : nl
}

function blockEnd
(text, i) {
  let end

  end = text.indexOf('*/', i + 2)
  return (end < 0) ? text.length : end + 2
}

// The top-level arguments of the call whose '(' is at `open`, and the index just
// past its ')'. `end` 0 means the parentheses never closed: a truncated file
// ends the scan rather than throwing.
function argsOf
(text, open) {
  let args, start, i, depth

  args = []
  depth = 0
  start = open + 1
  i = open
  while (i < text.length) {
    let c

    c = text[ i ]
    if ((c == "'") || (c == '"'))
      i = skipString(text, i)
    else if (text.startsWith('//', i))
      i = lineEnd(text, i)
    else if (text.startsWith('/*', i))
      i = blockEnd(text, i)
    else if ((c == '(') || (c == '[') || (c == '{')) {
      depth += 1
      i += 1
    }
    else if ((c == ')') || (c == ']') || (c == '}')) {
      depth -= 1
      if (depth == 0) {
        args.push(text.slice(start, i))
        return { end: i + 1, args: args.map(a => a.trim()) }
      }
      i += 1
    }
    else if ((c == ',') && (depth == 1)) {
      args.push(text.slice(start, i))
      start = i + 1
      i += 1
    }
    else
      i += 1
  }
  return { end: 0, args: [] }
}

// Every `<ns>.<which>(...)` call in the source, with comments and strings
// skipped so a commented-out call, or a help line quoting one, is not counted.
// `ns` defaults to Cmd, which is what the command rules read.
function calls
(text, which, ns) {
  let out, i, needle

  out = []
  needle = (ns || 'Cmd') + '.' + which + '('
  i = 0
  while (i < text.length)
    if (text.startsWith('//', i))
      i = lineEnd(text, i)
    else if (text.startsWith('/*', i))
      i = blockEnd(text, i)
    else if ((text[ i ] == "'") || (text[ i ] == '"'))
      i = skipString(text, i)
    else if (text.startsWith(needle, i)) {
      let res

      res = argsOf(text, i + needle.length - 1)
      if (res.end == 0)
        i = text.length
      else {
        out.push({ line: text.slice(0, i).split('\n').length, args: res.args })
        i = res.end
      }
    }
    else
      i += 1
  return out
}

function quoted
(text) {
  let body

  body = text.trim()
  if (body.length < 2)
    return undefined
  if ((body[ 0 ] == "'") && (body.at(-1) == "'"))
    return body.slice(1, -1).split("\\'").join("'")
  if ((body[ 0 ] == '"') && (body.at(-1) == '"'))
    return body.slice(1, -1).split('\\"').join('"')
  return undefined
}

// A command is global when Cmd.add got two arguments: the name and the
// callback. A third argument is the mode the command lives on.
function globals
(text) {
  let out

  out = []
  for (let c of calls(text, 'add')) {
    let name

    name = (c.args.length == 2) ? quoted(c.args[ 0 ]) : undefined
    if (name == undefined)
      continue
    out.push(name)
  }
  return out
}

function added
(text) {
  let out

  out = []
  for (let c of calls(text, 'add')) {
    let name

    name = quoted(c.args[ 0 ])
    if (name == undefined)
      continue
    out.push(name)
  }
  return out
}

function removed
(text) {
  let out

  out = []
  for (let c of calls(text, 'remove')) {
    let name

    name = quoted(c.args[ 0 ])
    if (name == undefined)
      continue
    out.push(name)
  }
  return out
}

// Every `Em.on` an extension's modules register at the ROOT map, as
// `{ seq, cmd }`, and every sequence its `free()` hands to `Em.remove`. A
// registration with a mode argument goes with the mode and is not this rule's
// business.
function bound
(text) {
  let out

  out = []
  for (let c of calls(text, 'on', 'Em'))
    if (c.args.length == 2) {
      let seq, cmd

      seq = quoted(c.args[ 0 ])
      cmd = quoted(c.args[ 1 ])
      if (seq && cmd)
        out.push({ seq, cmd })
    }
  return out
}

function unbound
(text) {
  let out

  out = []
  for (let c of calls(text, 'remove', 'Em')) {
    let seq

    seq = quoted(c.args[ 0 ])
    if (seq)
      out.push(seq)
  }
  return out
}

// The mode each identifier in a module is bound to, from `x = Mode.add('key')`
// (a mode this module owns) and `x = Mode.get('key')` (another module's, which
// is what the foreign-binding rule watches for). A third argument that is
// neither a literal nor one of these cannot be named, and is reported as such
// rather than guessed at.
function modeVars
(text) {
  let out, m, re

  out = new Map()
  re = /([A-Za-z_$][\w$]*)\s*=\s*Mode\.(add|getOrAdd|get)\(\s*'([^']+)'/g
  while ((m = re.exec(text)))
    out.set(m[ 1 ], { key: m[ 3 ].toLowerCase(), owned: (m[ 2 ] == 'get') ? 0 : 1 })
  return out
}

// Every `Em.on(seq, cmd, mode)` in a module, as `{ seq, cmd, mode }`, with the
// mode resolved to a key where it can be: a literal, or an identifier the
// module bound with `Mode.add`/`Mode.get`. `mode` 0 means "cannot be named",
// and the caller reports that rather than guessing.
function bindsWithMode
(text) {
  let out, vars

  out = []
  vars = modeVars(text)
  for (let c of calls(text, 'on', 'Em')) {
    let seq, cmd, raw, mode

    if (c.args.length < 3)
      continue
    seq = quoted(c.args[ 0 ])
    cmd = quoted(c.args[ 1 ])
    if (seq == undefined || cmd == undefined)
      continue
    raw = c.args[ 2 ].trim()
    mode = quoted(raw)
    if (mode == undefined)
      if (vars.has(raw))
        out.push({ seq, cmd, mode: vars.get(raw).key, raw })
      else
        // A third argument neither literal nor a variable the module bound:
        // reported unnamed rather than guessed at.
        out.push({ seq, cmd, mode: 0, raw })
    else
      out.push({ seq, cmd, mode: mode.toLowerCase(), raw })
  }
  return out
}

// Every `Em.remove(seq, mode)` in a module, as `{ seq, mode }`, so a free() that
// takes a foreign binding back can be told from one that forgets it.
function unbindsMode
(text) {
  let out

  out = []
  for (let c of calls(text, 'remove', 'Em')) {
    let seq, mode

    seq = quoted(c.args[ 0 ])
    mode = (c.args.length >= 2) ? quoted(c.args[ 1 ]) : undefined
    if (seq && mode)
      out.push({ seq, mode: mode.toLowerCase() })
  }
  return out
}

// `free()` runs from its opening brace to the matching one; slicing to the end
// of the file would count the next function's Cmd.remove as free's.
function freeBody
(text) {
  let m, depth, i

  m = /function\s+free\s*\(\s*\)\s*\{/.exec(text)
  if (m == undefined)
    return ''
  depth = 0
  i = m.index + m[ 0 ].length - 1
  while (i < text.length) {
    let c

    c = text[ i ]
    if ((c == "'") || (c == '"'))
      i = skipString(text, i)
    else if (text.startsWith('//', i))
      i = lineEnd(text, i)
    else if (text.startsWith('/*', i))
      i = blockEnd(text, i)
    else if (c == '{') {
      depth += 1
      i += 1
    }
    else if (c == '}') {
      depth -= 1
      i += 1
      if (depth == 0)
        return text.slice(m.index + m[ 0 ].length, i - 1)
    }
    else
      i += 1
  }
  return text.slice(m.index + m[ 0 ].length)
}

function extPath
(name) {
  return Path.join(root, 'ext', name, name + '.mjs')
}

// Every extension directory with a main module, which is what `ext/loadAll`
// loads. Sorted so a failure names the extensions in a stable order.
function extNames
() {
  let dir

  dir = Path.join(root, 'ext')
  return Fs.readdirSync(dir)
    .filter(name => Fs.statSync(Path.join(dir, name)).isDirectory())
    .filter(name => Fs.existsSync(extPath(name)))
    // `init` is the user's own startup extension, loaded from `start3` rather
    // than `Ext.loadAll`, and its module is not in the repository at all
    // (`doc/Init.md`): there is nothing here to scan, and on a checkout where the
    // user has linked one, scanning it would demand a `Cmd.remove` for every
    // personal command -- the bookkeeping the command owner exists to remove.
    .filter(name => name == 'init' ? 0 : 1)
    .sort()
}

// The extension's own modules: a teardown in one and a registration in another
// are one account, so the scan reads them together.
function extTexts
(name) {
  let dir

  dir = Path.join(root, 'ext', name)
  return Fs.readdirSync(dir)
    .filter(f => f.endsWith('.mjs'))
    .sort()
    .map(f => Fs.readFileSync(Path.join(dir, f), 'utf8'))
}

// Everything an extension adds, and everything its free() takes back. A name is
// added by any of its modules and removed by any free() body in them. `all` is
// every Cmd.add name, mode-owned ones included: a free() may take a mode command
// back, and the stray rule asks whether the extension registers it at all.
function account
(name) {
  let out

  out = { cmds: [],
          all: [],
          modes: [],
          goneCmds: [],
          goneModes: [],
          bound: [],
          goneBound: [],
          foreign: [],
          foreignGone: [] }
  extTexts(name).forEach(text => {
                           out.cmds = out.cmds.concat(globals(text))
                           out.all = out.all.concat(added(text))
                           out.modes = out.modes.concat(modesAdded(text))
                           out.goneCmds = out.goneCmds.concat(removed(freeBody(text)))
                           out.goneModes = out.goneModes.concat(modesRemoved(freeBody(text)))
                           out.bound = out.bound.concat(bound(text))
                           out.goneBound = out.goneBound.concat(unbound(freeBody(text)))
                           // A binding this module wrote into a mode it does
                           // not own: nothing else takes it back. `modesAdded`
                           // keeps the literal ('Chat') and a resolved third
                           // argument is a mode key ('chat'), so both sides are
                           // lowercased before the comparison.
                           bindsWithMode(text).filter(b => (b.mode == 0) || (out.modes.map(m => m.toLowerCase()).includes(b.mode) == 0)).forEach(b => out.foreign.push(b))
                           unbindsMode(freeBody(text)).forEach(b => out.foreignGone.push(b))
                         })
  return out
}

function leftovers
(name) {
  let acc

  acc = account(name)
  return acc.cmds.filter(c => acc.goneCmds.includes(c) == 0)
    .map(c => 'ext/' + name + '/' + name + '.mjs: ' + c)
}

function strays
(name) {
  let acc

  acc = account(name)
  return acc.goneCmds.filter(c => acc.all.includes(c) == 0)
    .map(c => 'ext/' + name + '/' + name + '.mjs: ' + c)
}

function emLeftovers
(name) {
  let acc

  acc = account(name)
  return acc.bound.filter(b => acc.goneBound.includes(b.seq) == 0)
    .map(b => 'ext/' + name + '/' + name + '.mjs: ' + b.seq + ' -> ' + b.cmd)
}

// A key bound into another module's mode is written into THAT mode's map, which
// `Cmd.removeOwned` never walks (it visits command maps) and which a free() that
// removes only its own modes and commands never reaches. Unloading the
// extension therefore leaves the key live: `Em.mainGetActive` still stacks that
// mode for every buffer that has it, the binding still resolves, and the command
// it names is gone, so `Cmd.run` warns `run missing`. The fix is `Em.remove(seq,
// '<mode>')` in the free(), which is the only thing that takes a binding off a
// map this module did not create.
function foreignLeftovers
(name) {
  let acc

  acc = account(name)
  return acc.foreign.filter(b => acc.foreignGone.some(g => (g.seq == b.seq) && (g.mode == b.mode)) == 0)
    .map(b => 'ext/' + name + '/' + name + '.mjs: ' + b.seq + ' -> ' + b.cmd +
              ' on ' + ((b.mode == 0) ? ('an unnamed mode (' + b.raw + ')') : ("'" + b.mode + "'")))
}

function hasFree
(text) {
  return /function\s+free\s*\(\s*\)/.test(text)
}

// Every `Pane.onSetBuf(cb)` an extension's modules register, and every
// `Pane.onSetBufs.delete(...)` in its `free()`. `js/pane-on.mjs` keeps a
// module-level Set, not a per-buffer list, so a registration outlives the
// module and runs for every buffer shown afterwards -- and nothing else takes it
// back: `Ext.unload` runs `free()` and `Cmd.removeOwned`, and neither walks that
// Set. `Pane.onSetBuf` answers a handle whose `free()` is a delete, so a free()
// that keeps the handle (`onSetBuf = Pane.onSetBuf(...)` then `onSetBuf.free()`)
// is the ordinary shape, and this rule reads both spellings.
function paneRegisters
(text) {
  let out

  out = []
  for (let c of calls(text, 'onSetBuf', 'Pane'))
    out.push(c.line)
  return out
}

// The identifiers a module binds a `Pane.onSetBuf` handle to, so the two-step
// free (`onSetBuf = Pane.onSetBuf(...)` ... `onSetBuf.free()`) can be told from
// a registration nobody kept.
function paneHandles
(text) {
  let out

  out = []
  for (let m of text.matchAll(/([A-Za-z_$][\w$]*)\s*=\s*Pane\.onSetBuf\s*\(/g))
    out.push(m[ 1 ])
  return out
}

// Every handle whose `free()` is called inside the module's own `free()` body.
function paneFreed
(text) {
  let body, out

  body = freeBody(text)
  out = []
  for (let m of body.matchAll(/([A-Za-z_$][\w$]*)\s*\.\s*free\s*\(\s*\)/g))
    out.push(m[ 1 ])
  return out
}

// The handles a module bound and did not free in its `free()` body, one per
// name. Per handle, not per module: asking whether *any* handle was freed
// reported a module that frees one of two callbacks clean, which is the leak
// this rule exists to name -- the freed handle says nothing about its sibling.
function paneUnfreed
(text) {
  let freed, handles

  handles = paneHandles(text)
  freed = paneFreed(text)
  return handles.filter(h => freed.includes(h) == 0)
}

// A `Pane.onSetBuf` whose handle is never freed. `Pane.onSetBuf` answers a
// handle with a `free()`, so a module that registers N callbacks must name N
// handles and free each in its `free()` body. Counting is the rule: assisted by
// nothing, a registration bound to no name (ext/code's
// `Pane.onSetBuf(view => ...)`) cannot be taken back at all, and one bound to a
// name but not freed in `free()` outlives the unload the same way.
function paneLeftovers
(name) {
  let bad

  bad = []
  extTexts(name).forEach(text => {
                           let handles, regs, unfreed, unnamed

                           regs = paneRegisters(text)
                           handles = paneHandles(text)
                           // Registrations the module bound to no variable: each
                           // one is a callback nothing can delete.
                           unnamed = Math.max(0, regs.length - handles.length)
                           unfreed = paneUnfreed(text)
                           if (unnamed || unfreed.length)
                             bad.push('ext/' + name + '/' + name + '.mjs:' + regs[ 0 ] +
                                      ' (registered ' + regs.length + ', unnamed ' + unnamed +
                                      ', unfreed ' + unfreed.length + ')')
                         })
  return bad
}

test('free', 'a Pane.onSetBuf left registered after free',
     () => {
       let bad

       bad = []
       for (let name of exts)
         bad = bad.concat(paneLeftovers(name))
       deepEqual(bad, [], 'free() does not take back: ' + bad.join('; '))
     })

// Counting is the rule, and it has to be per handle: a module that registers two
// callbacks and frees one has still leaked the other, so an "any handle was
// freed" test would report such a module clean. The three shapes below are the
// whole accounting -- none freed, one of two freed, all freed -- because the
// tree has no extension with two handles to exercise it.
test('scan', 'a freed Pane.onSetBuf handle answers only for itself',
     () => {
       let all, half, none

       none = 'function init() {\n  a = Pane.onSetBuf(cb1)\n  b = Pane.onSetBuf(cb2)\n}\n' +
              'function free() {\n}\n'
       half = 'function init() {\n  a = Pane.onSetBuf(cb1)\n  b = Pane.onSetBuf(cb2)\n}\n' +
              'function free() {\n  a.free()\n}\n'
       all = 'function init() {\n  a = Pane.onSetBuf(cb1)\n  b = Pane.onSetBuf(cb2)\n}\n' +
             'function free() {\n  a.free()\n  b.free()\n}\n'
       deepEqual(paneUnfreed(none), [ 'a', 'b' ], 'nothing freed leaves both')
       deepEqual(paneUnfreed(half), [ 'b' ], 'one free takes back one handle')
       deepEqual(paneUnfreed(all), [], 'two frees take back both')
     })

// A `Tron.on(ch, cb)` is the fourth registration, and the one whose owner is in
// another process: js/tron.mjs's `on` answers the closure that calls
// `ipcRenderer.off` (js/preload.js), so the listener lives in the preload's
// channel map whatever the module does. `Ext.unload` runs `free()` and
// `Cmd.removeOwned`, and neither walks that map, so an answer thrown away can
// never be taken back: after `Remove Extension` on core the 'lsp' channel still
// dispatched diagnostics into a module that was gone, and loading core again
// added a second listener, so every event was handled twice.
//
// The rule is the shape `Pane.onSetBuf` has, one registry over: every `Tron.on`
// in an extension's modules must be bound to a name -- a registration bound to
// no name cannot be removed at all -- and that name must be called, because the
// handle is the only thing that unregisters it. Both live shapes pass it:
// ext/code/code.mjs keeps `netWatchOff` for its `free()`, and ext/code/comm.mjs
// calls `off` from the callback that settles the spawn.
function tronRegisters
(text) {
  let out

  out = []
  for (let c of calls(text, 'on', 'Tron'))
    out.push(c.line)
  return out
}

// The names a module binds a `Tron.on` answer to.
function tronHandles
(text) {
  let out

  out = []
  for (let m of text.matchAll(/([A-Za-z_$][\w$]*)\s*=\s*Tron\.on\s*\(/g))
    out.push(m[ 1 ])
  return out
}

// Whether the module calls the handle anywhere. The registration itself reads
// `handle = Tron.on(`, so a bare `handle(` is a call and an assignment is not.
function tronCalls
(text, handle) {
  return new RegExp('(^|[^\\w$.])' + handle + '\\s*\\(').test(text)
}

// The extension's modules, named, because the line a fault is on can be in a
// file that is not the extension's own name (core's is ext/core/lint.mjs).
function extFiles
(name) {
  let dir

  dir = Path.join(root, 'ext', name)
  return Fs.readdirSync(dir)
    .filter(f => f.endsWith('.mjs'))
    .sort()
    .map(f => ({ file: Path.join('ext', name, f),
                 text: Fs.readFileSync(Path.join(dir, f), 'utf8') }))
}

function tronLeftovers
(name) {
  let bad

  bad = []
  for (let f of extFiles(name)) {
    let regs, handles, uncalled, unnamed

    regs = tronRegisters(f.text)
    handles = tronHandles(f.text)
    // Registrations the module bound to no variable: each one is a listener
    // nothing can delete.
    unnamed = Math.max(0, regs.length - handles.length)
    // Handles it bound but never called.
    uncalled = handles.filter(h => tronCalls(f.text, h) == 0)
    if (unnamed || uncalled.length) {
      let why

      why = []
      if (unnamed)
        why.push('unnamed ' + unnamed)
      if (uncalled.length)
        why.push('never called ' + uncalled.join(', '))
      bad.push(f.file + ':' + regs[ 0 ] + ' (registered ' + regs.length + ', ' + why.join(', ') + ')')
    }
  }
  return bad
}

test('free', 'a Tron.on left registered after free',
     () => {
       let bad

       bad = []
       for (let name of exts)
         bad = bad.concat(tronLeftovers(name))
       deepEqual(bad, [], 'free() does not take back: ' + bad.join('; '))
     })

test('scan', 'a Tron.on with no handle is unnamed and a kept one is reported until it is called',
     () => {
       let text

       text = "function init() {\n  Tron.on('lsp', cb)\n  off = Tron.on('net.change', cb2)\n" +
              "  other = Tron.on('win.maximized', cb3)\n}\n" +
              'function free() {\n  off()\n}\n'
       deepEqual(tronRegisters(text), [ 2, 3, 4 ])
       deepEqual(tronHandles(text), [ 'off', 'other' ])
       equal(tronCalls(text, 'off'), true)
       equal(tronCalls(text, 'other'), false)
     })

function modesAdded
(text) {
  let out

  out = []
  for (let c of calls(text, 'add', 'Mode')) {
    let name

    name = quoted(c.args[ 0 ])
    if (name == undefined)
      continue
    out.push(name)
  }
  return out
}

function modesRemoved
(text) {
  let out

  out = []
  for (let c of calls(text, 'remove', 'Mode')) {
    let name

    name = quoted(c.args[ 0 ])
    if (name == undefined)
      continue
    out.push(name)
  }
  return out
}

function modesNotRemoved
(text) {
  let gone

  gone = modesRemoved(freeBody(text))
  return modesAdded(text).filter(m => gone.includes(m) == 0)
}

function modeLeftovers
(name) {
  let acc

  acc = account(name)
  return acc.modes.filter(m => acc.goneModes.includes(m) == 0)
    .map(m => 'ext/' + name + '/' + name + '.mjs: ' + m)
}

function modeStrays
(name) {
  let acc

  acc = account(name)
  return acc.goneModes.filter(m => acc.modes.includes(m) == 0)
    .map(m => 'ext/' + name + '/' + name + '.mjs: ' + m)
}

function modesExtra
(text) {
  let have

  have = modesAdded(text)
  return modesRemoved(freeBody(text)).filter(m => have.includes(m) == 0)
}

test('free', 'a global command left registered after free',
     () => {
       let bad

       bad = []
       for (let name of exts)
         bad = bad.concat(leftovers(name))
       deepEqual(bad, [], 'free() does not remove: ' + bad.join('; '))
     })

test('free', 'a remove in free names no command the file adds',
     () => {
       let bad

       bad = []
       for (let name of exts)
         bad = bad.concat(strays(name))
       deepEqual(bad, [], 'free() removes a name init() never adds: ' + bad.join('; '))
     })

test('free', 'a mode left registered after free',
     () => {
       let bad

       bad = []
       for (let name of exts)
         bad = bad.concat(modeLeftovers(name))
       deepEqual(bad, [], 'free() does not remove: ' + bad.join('; '))
     })

test('free', 'a Mode.remove in free names no mode the file adds',
     () => {
       let bad

       bad = []
       for (let name of exts)
         bad = bad.concat(modeStrays(name))
       deepEqual(bad, [], 'free() removes a mode init() never adds: ' + bad.join('; '))
     })

test('free', 'a root key binding left in the map after free',
     () => {
       let bad

       bad = []
       for (let name of exts)
         bad = bad.concat(emLeftovers(name))
       deepEqual(bad, [], 'free() does not remove: ' + bad.join('; '))
     })

// The same defect one layer out: a binding into a mode the extension does not
// own is in THAT module's map, which `Cmd.removeOwned` never walks and which the
// extension's own `Mode.remove` cannot reach. Before the rule, ext/ruler's `A-q
// -> fill to ruler` on 'ed' and ext/query's `C-x i -> llm insert` on 'ed'
// outlived their unload; the measurement is in the row's repro.
test('free', 'a foreign key binding left in the map after free',
     () => {
       let bad

       bad = []
       for (let name of exts)
         bad = bad.concat(foreignLeftovers(name))
       deepEqual(bad, [], 'free() does not remove: ' + bad.join('; '))
     })

test('scan', 'a binding into a mode the module owns is not foreign',
     () => {
       let text

       text = "function init() {\n  mo = Mode.add('Chat', { minor: 1 })\n" +
              "  Em.on('Enter', 'enter', mo)\n}\n" +
              'function free() {\n  Mode.remove(\'Chat\')\n}\n'
       deepEqual(bindsWithMode(text), [ { seq: 'Enter', cmd: 'enter', mode: 'chat', raw: 'mo' } ])
       deepEqual(bindsWithMode(text).filter(b => [ 'Chat' ].map(s => s.toLowerCase()).includes(b.mode) == 0), [],
                 'a binding on its own mode is not foreign')
     })

test('scan', 'a binding into a mode the module did not add is foreign, and a literal names it',
     () => {
       let got, text

       text = "function init() {\n  Em.on('A-q', 'fill to ruler', 'ed')\n" +
              "  Em.on('C-x i', 'llm insert', ed)\n}\n" +
              "ed = Mode.get('ed')\n"
       got = bindsWithMode(text)
       deepEqual(got.map(b => b.seq + ' -> ' + b.mode), [ 'A-q -> ed', 'C-x i -> ed' ])
     })

test('scan', 'an Em.remove with a mode clears that foreign binding',
     () => {
       let text

       text = "function init() {\n  ed = Mode.get('ed')\n  Em.on('A-q', 'fill to ruler', ed)\n}\n" +
              "function free() {\n  Em.remove('A-q', 'ed')\n}\n"
       deepEqual(unbindsMode(freeBody(text)), [ { seq: 'A-q', mode: 'ed' } ])
       deepEqual(bindsWithMode(text).filter(b => unbindsMode(freeBody(text)).some(g => (g.seq == b.seq) && (g.mode == b.mode)) == 0),
                 [])
     })

test('scan', 'a root binding and a mode binding are told apart',
     () => {
       let text

       text = 'function init() {\n' +
              "  Em.on('A-$', 'cmd at point')\n" +
              "  Em.on('s', 'stop thing', mo)\n" +
              '}\n'
       deepEqual(bound(text), [ { seq: 'A-$', cmd: 'cmd at point' } ])
     })

test('scan', 'a commented-out binding and one inside a string are not counted',
     () => {
       let text

       text = "// Em.on('A-1', 'dead')\n" +
              "/* Em.on('A-2', 'alsoDead') */\n" +
              'let help = "use Em.on(\'A-3\', \'inAString\')"\n' +
              "function init() {\n  Em.on('A-4', 'live')\n}\n"
       deepEqual(bound(text), [ { seq: 'A-4', cmd: 'live' } ])
     })

test('scan', 'an Em.remove in free clears its sequence',
     () => {
       let text

       text = "function init() {\n  Em.on('A-$', 'one')\n  Em.on('A-%', 'two')\n}\n" +
              "function free() {\n  Em.remove('A-$')\n}\n"
       deepEqual(unbound(freeBody(text)), [ 'A-$' ])
       deepEqual(bound(text).filter(b => unbound(freeBody(text)).includes(b.seq) == 0),
                 [ { seq: 'A-%', cmd: 'two' } ])
     })

// The runtime half: `Em` has to have a removal for free() to call, and it has
// to make the sequence resolve as a miss rather than run the dead command.
// `seqA` answers the key trail, or 0 for a command no map is bound to -- the
// same answer it gives for a sequence that was never bound, which is the point.
//
// These run on a map of their own and import `Em` here, inside the test, for
// two reasons the suite paid for once already: importing it at the top would
// pull the app's module graph in before a co-loaded e2e file installs its
// stubs, and `Em.init()` in a test body wipes the bindings every co-loaded
// suite made at load (ch129, and test/em.mjs says so).
// A map of its own: `remove` and `seqA` are `Em`'s, and `Em.add` would put the
// map in `Em`'s registry (which needs `Em.init()`), so the map comes from
// `em.mjs`, which imports nothing, and is handed in as the third argument both
// functions already take.
async function emMap
() {
  let EmMake

  EmMake = await import('../js/em.mjs')
  return EmMake.make('ExtFreeTest ' + Math.random())
}

test('Em.remove', 'a removed binding no longer resolves',
     async () => {
       let em

       em = await emMap()
       Em.on('A-q', 'ext-free a command that is not registered', em)
       deepEqual(Em.seqA('ext-free a command that is not registered', em), [ 'Alt', 'q' ],
                 'the binding registers before the removal')
       deepEqual(Em.remove('A-q', em), 1, 'and remove says it found one')
       deepEqual(Em.seqA('ext-free a command that is not registered', em), 0,
                 'and is gone from the map after it')
     })

test('Em.remove', 'removing one sequence leaves a longer one that shares it',
     async () => {
       let em

       em = await emMap()
       Em.on('C-c C-c', 'ext-free submit', em)
       Em.on('C-c C-a', 'ext-free submit too', em)
       Em.remove('C-c C-c', em)
       deepEqual(Em.seqA('ext-free submit', em), 0, 'the removed leaf is gone')
       deepEqual(Em.seqA('ext-free submit too', em), [ 'Control', 'c', 'Control', 'a' ],
                 'the shared prefix survives for the binding that still names it')
     })

test('Em.remove', 'a sequence nobody bound is a no-op, not a throw',
     async () => {
       let em

       em = await emMap()
       deepEqual(Em.remove('C-c C-z', em), 0)
       deepEqual(Em.remove('C-c C-z', em), 0, 'and it stays one')
       deepEqual(Object.keys(em.ons), [], 'neither did it leave a map behind')
     })

test('scan', 'a two-argument add is global and a three-argument one is not',
     () => {
       let text

       text = "function init() {\n  Cmd.add('one', fn)\n  Cmd.add('two', fn, mo)\n}\n"
       deepEqual(globals(text), [ 'one' ])
       deepEqual(added(text), [ 'one', 'two' ])
     })

test('scan', 'a leftover is reported and a mode remove does not clear it',
     () => {
       let text, left

       text = "function init() {\n  Cmd.add('one', fn)\n  Cmd.add('two', fn, mo)\n}\n" +
              "function free() {\n  Cmd.remove('two')\n}\n"
       left = globals(text).filter(c => removed(freeBody(text)).includes(c) == 0)
       deepEqual(left, [ 'one' ])
     })

test('scan', 'a commented-out add and one inside a string are not counted',
     () => {
       let text

       text = "// Cmd.add('dead', fn)\n" +
              "/* Cmd.add('alsoDead', fn) */\n" +
              "let help = \"use Cmd.add('inAString', fn)\"\n" +
              "function init() {\n  Cmd.add('live', fn)\n}\n"
       deepEqual(globals(text), [ 'live' ])
     })

test('scan', 'free ends at its own brace, not at the next function',
     () => {
       let text

       text = "function free() {\n  Cmd.remove('one')\n}\n" +
              "function other() {\n  Cmd.remove('two')\n}\n"
       deepEqual(removed(freeBody(text)), [ 'one' ])
     })

test('scan', 'a mode add is undone only by Mode.remove in free',
     () => {
       let text

       text = "function init() {\n  Mode.add('Chat', { minor: 1 })\n}\n" +
              "function free() {\n  Cmd.remove('Chat')\n}\n"
       deepEqual(modesNotRemoved(text), [ 'Chat' ], 'a command remove is not a mode remove')
       text = "function init() {\n  Mode.add('Chat', { minor: 1 })\n}\n" +
              "function free() {\n  Mode.remove('Chat')\n}\n"
       deepEqual(modesNotRemoved(text), [])
     })

test('scan', 'a mode remove in free names a mode the file adds',
     () => {
       let text

       text = "function init() {\n  Mode.add('Dom', { viewInit })\n}\n" +
              "function free() {\n  Mode.remove('Dom')\n  Mode.remove('Gone')\n}\n"
       deepEqual(modesRemoved(freeBody(text)), [ 'Dom', 'Gone' ])
       deepEqual(modesExtra(text), [ 'Gone' ])
     })

test('scan', 'a file with no free still owes its modes',
     () => {
       let text

       text = "function init() {\n  Mode.add('code', { viewInit })\n}\n"
       deepEqual(modesNotRemoved(text), [ 'code' ], 'unload() removes commands, never modes')
       equal(hasFree(text), false)
     })

test('scan', 'every extension is found where the test looks for it',
     () => {
       let dirs, missing

       dirs = Fs.readdirSync(Path.join(root, 'ext'))
         .filter(name => (name == 'init') ? 0 : Fs.statSync(Path.join(root, 'ext', name)).isDirectory())
         .filter(name => Fs.existsSync(Path.join(root, 'ext', name, name + '.mjs')))
         // Skipped by the scanner above, for the reason it gives.
         .filter(name => name == 'init' ? 0 : 1)
         .sort()
       missing = exts.filter(name => Fs.existsSync(extPath(name)) == 0)
       deepEqual(missing, [], 'missing extension sources: ' + missing.join(', '))
       // Not a literal: a hardcoded list of seven names left eighteen of the
       // twenty-five directories unscanned and asserted that the gap was right.
       deepEqual(exts, dirs)
     })

// The runtime half: the Set `js/pane-on.mjs` keeps is module-level, so its
// membership is the observable state a free() has to change. Asserting the Set
// is what the command claims -- "the callback is taken back" -- rather than
// asserting that a `free()` exists, which would pass with the handle freed and
// the callback still registered.
test('Pane.onSetBuf', 'a freed handle comes out of the set',
     async () => {
       let PaneOn, before, h

       PaneOn = await import('../js/pane-on.mjs')
       before = PaneOn.onSetBufs.size
       h = PaneOn.onSetBuf(() => {})
       equal(PaneOn.onSetBufs.size, before + 1, 'the callback registers')
       h.free()
       equal(PaneOn.onSetBufs.size, before, 'and the handle takes it back')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ], () => group[ 1 ].forEach(t => globalThis.it(t.name, t.cb))))
