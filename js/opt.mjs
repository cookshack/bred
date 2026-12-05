import * as Tron from './tron.mjs'
import * as Timing from './timing.mjs'
import * as Mess from './mess.mjs'
import * as U from './common-util.mjs'

import * as OptUtil from './opt-util.mjs'

export { buf } from './opt-buf.mjs'
export { mode } from './opt-mode.mjs'

export
function load
(cb) { // (err)

  function load1
  (prefix, data) {
    let values

    values = OptUtil.shared().values
    Object.entries(data).forEach(kv => {
                                   // A stored profile is JSON, so a value nobody
                                   // chose arrives as null. It is a value, not a
                                   // group: `typeof null == 'object'` and
                                   // Object.entries(null) throws, and this runs
                                   // inside Opt.load's callback, so the throw
                                   // skips `cb()` and the window never starts.
                                   // null is stored like any other scalar, the
                                   // same way a top-level null already was.
                                   if (kv[1] && (Array.isArray(kv[1]) == 0) && (typeof kv[1] == 'object')) {
                                     load1(prefix + kv[0] + '.', kv[1])
                                     return
                                   }
                                   values[prefix + kv[0]] = kv[1]
                                 })
  }

  Timing.start('opt.load')

  Tron.cmd('profile.load', 'opt', (err, data) => {
                                    if (err) {
                                      console.warn('Error loading options: ' + err.message)
                                      console.warn('Error loading options: (continuing anyway)')
                                    }
                                    // A response can arrive without a payload (a
                                    // foreign fake on the same channel, or a
                                    // failed read); no options is not an error.
                                    if (data && data.data)
                                      load1('', data.data)
                                    cb()
                                  })
  Timing.stop('opt.load')
}

export
function check
(name) {
  if (name.includes(' '))
    throw new Error('Opt name contains space')
}

export
function declare
(name,
 typeName, // array, bool, decimal, float, int, str, struct
 value) {
  check(name)
  OptUtil.shared().types[name] = typeName
  if (U.isDefined(get(name)))
    return get(name)
  return setMem(name, OptUtil.clean(name, value))
}

export
function get
(name) {
  return OptUtil.shared().values[name]
}

function setMem
(name,
 value) { // must be clean
  check(name)
  OptUtil.shared().values[name] = value
  OptUtil.shared().onSets[name]?.forEach(cb => cb(value, name))
  OptUtil.shared().onSetAlls.forEach(cb => cb(value, name))
  return value
}

export
function set
(name, value) {
  value = OptUtil.clean(name, value)
  // The write can fail and the value is already in memory, so report it rather
  // than drop it. console.warn, not Mess.warn, for the reason js/hist.mjs and
  // js/recent.mjs give: a profile write that failed is not fatal, and
  // core.throwOnWarn.enabled must not turn it into a throw.
  Tron.cmd1('profile.set', [ 'opt', name, value ], err => {
                                                     if (err)
                                                       console.warn('Error saving option ' + name + ': ' + (err?.message || err))
                                                   })
  return setMem(name, value)
}

// Apply values nobody is expected to edit in the UI: the user's secrets file.
//
// `set` writes through to the profile (`profile.set`) so a change from Options
// survives a restart. A secret loaded from `secrets.json` must not be copied
// there -- the profile is a plain JSON file the user may sync or share, and the
// point of the secrets file is that it is the one place they live. So this is
// `set` without the write: clean the value the same way (a `struct` or `str` is
// checked identically) and keep it in memory, which is where the reader looks.
//
// A name the tree never declared is a typo in the file, and it is not applied.
// The message names the option and not the value, so a mis-typed secret does not
// end up in the Messages buffer. `yell` rather than `warn`, because warn throws
// once the user's own init has turned `core.throwOnWarn.enabled` on, and a typo
// in a secrets file must not take the start down.
//
// An empty value is not a secret. The keys are usually parked with `""` so the
// file can be read as a list, and setting one would override the option's own
// default with an empty string -- `core.vc.github.token` would then be "" rather
// than unset, and its "not set" check would fire on the wrong value. Skipped,
// silently: a file that is all placeholders must behave like no file at all.
export
function apply
(values) {
  let applied

  applied = []
  Object.keys(values).sort().forEach(name => {
                                       let value

                                       value = values[ name ]
                                       if ((value == undefined) || (value == ''))
                                         return
                                       if (OptUtil.shared().types[ name ] == undefined) {
                                         Mess.yell('secret ' + name + ': no such option, ignored')
                                         return
                                       }
                                       setMem(name, OptUtil.clean(name, value))
                                       applied.push(name)
                                     })
  return applied
}

export
function toggle
(name) {
  if (type(name) == 'bool') {
    set(name, get(name) ? 0 : 1)
    return
  }
  throw new Error('Type of opt must be boolean')
}

export
function type
(name) {
  return OptUtil.shared().types[name]
}

export
function onSet1
(name, cb) { // (val, name)
  if (name) {
    OptUtil.shared().onSets[name] = OptUtil.shared().onSets[name] ?? []
    OptUtil.shared().onSets[name].push(cb)
    return
  }
  OptUtil.shared().onSetAlls.push(cb)
}

// for example, the Options page auto updates when the global opt value changes
export
function onSet
(nameOrArray, cb) { // (val, name)
  if (Array.isArray(nameOrArray))
    nameOrArray.forEach(name => onSet1(name, cb))
  else
    onSet1(nameOrArray, cb)
}

function onSetBuf1
(name, cb) { // (buf, val, name)
  if (name) {
    OptUtil.shared().onSetBufs[name] = OptUtil.shared().onSetBufs[name] ?? []
    OptUtil.shared().onSetBufs[name].push(cb)
    return
  }
  OptUtil.shared().onSetBufAlls.push(cb)
}

// for example, you have a mode that wants to update the buf's ext when the opt is changed on any buf.
// or you're displaying a list of opts for a buffer, and the list must update when a buf opt changes.
export
function onSetBuf
(nameOrArray, cb) { // (buf, val, name)
  if (Array.isArray(nameOrArray))
    nameOrArray.forEach(name => onSetBuf1(name, cb))
  else
    onSetBuf1(nameOrArray, cb)
}

export
function sort
() {
  return Object.entries(OptUtil.shared().values).sort((kv1, kv2) => kv1[0].localeCompare(kv2[0]))
}

export
function init
() {
  // runs too early for Win.root()
  if (globalThis.opener)
    return

  // Root window

  globalThis.bred._shared().opt = {}
  OptUtil.shared().values = {}
  OptUtil.shared().types = {}
  OptUtil.shared().onSets = {}
  OptUtil.shared().onSetAlls = []
  OptUtil.shared().onSetBufs = {}
  OptUtil.shared().onSetBufAlls = []

  declare('core.brackets.close.enabled', 'bool', 1)
  declare('core.fontSize', 'float', undefined)
  declare('core.search.files.recurse', 'bool', 0)
  declare('core.throwOnWarn.enabled', 'bool', 0)
  declare('core.welcome.enabled', 'bool', 1)
}
