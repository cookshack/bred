import * as Hist from './hist.mjs'
import * as Mess from './mess.mjs'
import * as Mode from './mode.mjs'
import * as U from './common-util.mjs'
//import { d } from './mess.mjs'

import getCurrentLine from '../lib/get-current-line.js'

let cmds, $universal, $last, lastFlags, flaggedDuringCmd, cmdOwner

export let hist

export
function init
() {
  cmds = []
  lastFlags = {}
  flaggedDuringCmd = {}
  hist = Hist.ensure('cmd')
  $universal = 1
}

export
function last
() {
  return $last
}

export
function lastFlag
(name) {
  return lastFlags[name]
}

export
function flagLast
(name, val) {
  return flaggedDuringCmd[name] = val
}

export
function universal
(cmd) {
  let u

  if ((last() == 'Universal Argument') && (canon(cmd) == 'Universal Argument'))
    // let it multiply
    return $universal
  u = $universal
  $universal = 1
  return u
}

export
function setUniversal
() {
  $universal *= 4
}

export
function getMo
(name, modeKey) {
  name = canon(name)
  if (modeKey) {
    let mode

    mode = Mode.get(modeKey)
    if (mode?.cmds && mode.cmds[name])
      return mode.cmds[name]
    // A mode inherits its commands through `parentsForEm`, the same way it
    // inherits its key bindings (doc/Em.md), so `runMo` has to look there too:
    // a command bound only on a parent was found by `get` and listed by
    // `getAll` and missed here, so the key fired and the command `runMo` looked
    // up did not. Last listed parent first, the order `get`, `getAll` and
    // `Em.mainGetActive` all search in -- `Mode.getParentEms` unshifts, so that
    // is the parent the em stack reaches first.
    if (mode?.parentsForEm)
      for (let i = mode.parentsForEm.length - 1; i >= 0; i--) {
        let pmo

        pmo = Mode.get(mode.parentsForEm[i])
        if (pmo?.cmds && pmo.cmds[name])
          return pmo.cmds[name]
      }
  }
  return 0
}

export
function get
(name, buf) {
  let mo

  name = canon(name)
  mo = buf?.mode
  //d('GET ' + name)
  //d(mo)
  if (mo) {
    //d(buf.minors)
    // Last added minor first, like Em.mainGetActive's stack and Cmd.getAll
    if (buf.minors)
      for (let mi = buf.minors.length - 1; mi >= 0; mi--)
        if (buf.minors[mi].cmds && buf.minors[mi].cmds[name])
          return buf.minors[mi].cmds[name]
    //d(mo.cmds)
    if (mo.cmds && mo.cmds[name])
      return mo.cmds[name]
    //d(mo.parentsForEm)
    // Last listed parent first, the order Mode.getParentEms and Cmd.getAll use:
    // getParentEms unshifts each parent's em and getAll prepends each one's cmds,
    // so both put the last listed parent at the front of the search.
    if (mo.parentsForEm)
      for (let i = mo.parentsForEm.length - 1; i >= 0; i--) {
        let pmo

        pmo = Mode.get(mo.parentsForEm[i])
        if (pmo?.cmds && pmo.cmds[name])
          return pmo.cmds[name]
      }
  }
  return cmds[name]
}

export
function getAll
(buf) {
  let all, mo

  all = Object.values(cmds)

  mo = buf?.mode
  if (mo) {
    if (buf.minors)
      for (let mi = 0; mi < buf.minors.length; mi++)
        if (buf.minors[mi].cmds)
          all = [ ...Object.values(buf.minors[mi].cmds), ...all ]
    if (mo.cmds)
      all = [ ...Object.values(mo.cmds), ...all ]
    if (mo.parentsForEm)
      for (let i = 0; i < mo.parentsForEm.length; i++) {
        let pmo

        pmo = Mode.get(mo.parentsForEm[i])
        if (pmo?.cmds)
          all = [ ...Object.values(pmo.cmds), ...all ]
      }
  }
  return all
}

function execOrRun
(toHist, name, buf, universalArg, we, ...args) {
  let cmd

  cmd = get(name, buf)
  if (cmd) {
    if (cmd.cb) {
      flaggedDuringCmd = {}
      cmd.cb(universalArg, we, ...args)
      lastFlags = flaggedDuringCmd
      $last = cmd.name
      if (toHist)
        hist.add(cmd.name)
      return
    }
    Mess.warn('run ' + name + ': cmd missing cb (buf ' + buf?.name + ')')
    return
  }
  Mess.warn('run missing: ' + name + ' (buf ' + buf?.name + ')')
}

export
function exec
(name, buf, universalArg, we, ...args) {
  execOrRun(1, name, buf, universalArg, we, ...args)
}

export
function run
(name, buf, universalArg, we, ...args) {
  execOrRun(0, name, buf, universalArg, we, ...args)
}

export
function runMo
(name, mo, universalArg, we, ...args) {
  let cmd

  cmd = getMo(name, mo)
  if (cmd) {
    if (cmd.cb) {
      flaggedDuringCmd = {}
      cmd.cb(universalArg, we, ...args)
      lastFlags = flaggedDuringCmd
      $last = cmd.name
      return
    }
    Mess.warn('runMo ' + name + ": cmd '" + name + "' missing cb")
    return
  }
  Mess.warn('runMo missing: ' + name + '(' + mo + ')')
}

function fName
(name) {
  return name.trim().split(' ').map((w,i) => i == 0 ? w : U.capitalize(w)).join('')
}

export
function canon
(name) {
  // buffer end => Buffer End
  if (name)
    return name.trim().split(' ').map(w => U.capitalize(w)).join(' ')
  return ''
}

export
function add
(name, cb, mo) {
  let commands, fCmds, fname

  name = canon(name)

  if (mo) {
    mo.cmds = mo.cmds || []
    commands = mo.cmds
    globalThis.modes = globalThis.modes || []
    globalThis.modes[mo] = globalThis.modes[mo] || {}
    globalThis.modes[mo].cmds = globalThis.modes[mo].cmds || []
    fCmds = globalThis.modes[mo].cmds
  }
  else {
    commands = cmds
    globalThis.cmds = globalThis.cmds || []
    fCmds = globalThis.cmds
  }

  if (commands[name])
    commands[name].cb = cb
  else
    commands[name] = { name,
                       mode: mo,
                       cb }

  commands[name].source = getCurrentLine({ frames: 2 })
  // Which extension added it, if any. Undefined for the app's own commands,
  // which no unload touches.
  commands[name].owner = cmdOwner

  fname = fName(name)
  //d("cmd.add: " + (mo ? (mo.key + ": ") : "") + fname + (cb ? "" : " (to be defined)"))
  if (cb)
    //Object.defineProperty(cb, 'name', {value: fname, writable: false})
    fCmds[fname] = cb

  return commands[name]
}

// A command lives in exactly one place: the global registry when `add` got no
// mode, or the owning mode's `cmds` when it did. Removing only the global map
// left a mode command reachable through `get` and `getMo`, so an extension's
// `free()` (docker's 'stop container', query's 'go') unregistered the mode and
// kept the command live: every Em binding to it still fired. Walk the modes for
// the command instead of assuming where it was added, and take the same name off
// the console buckets `add` wrote it to.
export
function remove
(name) {
  let fname

  name = canon(name)
  fname = fName(name)
  delete cmds[name]
  // The console bucket `add` writes the callback into, keyed by the mode object
  // (so its key is the same '[object Object]' for every mode). Nothing reads it
  // back, but leaving a dead callback there is the same lie as leaving the
  // command in a mode.
  if (globalThis.cmds)
    delete globalThis.cmds[fname]
  if (globalThis.modes)
    Object.values(globalThis.modes).forEach(bucket => {
                                              if (bucket?.cmds)
                                                delete bucket.cmds[fname]
                                            })
  // Where the command actually lives, when it was added on a mode. `add` put it
  // only in `mo.cmds`, so deleting from the global registry alone left it
  // reachable through `get` and `getMo` and every Em binding to it still fired.
  Mode.forEach(m => {
                 if (m.cmds)
                   delete m.cmds[name]
               })
}

// The extension whose `init` is running, if any. `Cmd.remove` answers "drop this
// name" by walking every mode, which is right for a command the app itself added
// and wrong for an extension: hex and rich both put 'edit' and 'save' on their own
// modes, so removing one extension by name would take the other's commands with
// it. Ownership is recorded per entry instead, so an unload drops exactly what
// that extension added.
export
function setOwner
(name) {
  cmdOwner = name || 0
}

// Everything the owner added, wherever it lives. This is what makes an
// extension's `free` advisory rather than load-bearing: the lists drift (spell
// removes two of its three commands, query three of its seventeen), and a command
// left behind is a binding that still fires against nothing.
export
function removeOwned
(who) {
  if (who == undefined)
    return
  dropOwned(cmds, who)
  Mode.forEach(mo => dropOwned(mo.cmds, who))
}

// One map of commands -- the global registry, or one mode's `cmds`: drop every
// entry the owner added. A mode may have no commands at all.
function dropOwned
(commands, who) {
  let names, i

  if (commands == undefined)
    return
  names = Object.keys(commands)
  i = 0
  while (i < names.length) {
    if (commands[ names[ i ] ]?.owner == who)
      drop(commands, names[ i ])
    i += 1
  }
}

// One entry out of the map it lives in, and its callback out of the console
// buckets, which are keyed by the camel-case name.
function drop
(commands, name) {
  let fname

  fname = fName(name)
  delete commands[ name ]
  if (globalThis.cmds)
    delete globalThis.cmds[ fname ]
  if (globalThis.modes)
    Object.values(globalThis.modes).forEach(bucket => dropBucket(bucket, fname))
}

function dropBucket
(bucket, fname) {
  if (bucket?.cmds)
    delete bucket.cmds[ fname ]
}
