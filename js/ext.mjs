import { append, button, div, divCl } from './dom.mjs'

import * as Buf from './Buf.mjs'
import * as Cmd from './cmd.mjs'
import * as Css from './css.mjs'
import * as Em from './Em.mjs'
import * as Loc from './loc.mjs'
import * as Mess from './mess.mjs'
import * as Mode from './mode.mjs'
import * as Pane from './Pane.mjs'
import * as Style from './style.mjs'
import * as Tron from './tron.mjs'
import * as U from './common-util.mjs'
import * as Win from './win.mjs'

export
let _internals
let exts

export
function load
(dir, name, cb) {
  let loc

  // An `init` that throws did not load the extension: the module imported, but
  // half of it never ran. It is registered first so its commands have an owner,
  // and leaving it registered then made `Ext.get` answer a broken module and
  // `unload` unable to take it out cleanly; the throw also escaped the import's
  // success handler, so the reason reached the window as an unhandled rejection
  // and the caller's "loaded, carry on" callback never ran (bred's assist hook
  // is one). Take it back out, say why, and leave `cb` alone: a failed load is
  // not a loaded one.
  function onFail
  (extName, err) {
    try {
      unload(extName)
    }
    catch (freeErr) {
      // A secondary failure: the init failure below is what the user is told
      // about, and console rather than Mess because this must not become a throw
      // (`core.throwOnWarn.enabled`) out of a cleanup path that is already failing.
      console.warn('Extension ' + extName + ': free after a failed init: ' + freeErr.message)
    }
    Mess.yell('Extension: ' + extName + ': init failed: ' + (err?.message || err))
  }

  function onLoad
  (extName, ext) {
    exts[extName] = ext
    // Everything `init` registers belongs to the extension, so unloading it can
    // take it all back. `free` is the extension's own account of what it added
    // and it drifts, so what it forgets is dropped by the registry instead
    // (`Cmd.removeOwned`).
    Cmd.setOwner(extName)
    try {
      if (ext.init)
        ext.init()
    }
    catch (err) {
      onFail(extName, err)
      return
    }
    finally {
      Cmd.setOwner(0)
    }
    if (cb)
      cb(extName)
  }

  loc = Loc.make(dir)
  loc.join(name)
  loc.join(name + '.mjs')
  import(loc.path).then(ext => onLoad(name, ext),
                        err => Mess.yell('Extension: ' + name + ': ' + err.message))

  loc = Loc.make(dir)
  loc.join(name)
  loc.join(name + '.css')
  Tron.cmd('file.exists', loc.path, (err, data) => {
                                      if (err)
                                        return
                                      if (data.exists)
                                        Style.initCss1(loc.path, Mess.yell)
                                    })
}

export
function loadAll
(loadExtCb) { // (name)
  let dir

  function ok
  (name) {
    if ((name == 'core')
        || (name == 'ed')) {
      Mess.log('Skipping extension that uses reserved name: ' + name)
      return 0
    }
    return 1
  }

  function isDir
  (f) {
    if (f && (U.modeType(f.stat.mode) == 'd'))
      return 1
    return 0
  }

  setTimeout(() => load(dir, 'core', loadExtCb))

  dir = Loc.appDir()
  dir.join('ext')
  dir.ensureSlash()
  Tron.cmd('dir.get', dir.path, (err, data) => {
                                  if (err) {
                                    Mess.yell('dir.get: ' + err.message)
                                    return
                                  }

                                  data.data.filter(f => (f && f.name && isDir(f) && ok(f.name))).forEach(f => {
                                                                                                           let loc

                                                                                                           loc = Loc.make(dir)
                                                                                                           loc.join(f.name)
                                                                                                           loc.join('.ADDED')
                                                                                                           Tron.cmd('file.exists', loc.path, (existsErr, existsData) => {
                                                                                                                                               if (existsErr)
                                                                                                                                                 return
                                                                                                                                               if (existsData.exists)
                                                                                                                                                 load(dir, f.name, loadExtCb)
                                                                                                                                             })
                                                                                                         })
                                })
}

function canon
(name) {
  // 'blank-lines' => 'blankLines'
  //return name.split('-').map((w,i) => i ? U.capitalize(w) : w).join('')

  // 'blankLines' => 'blank-lines'
  return name.split(/(?=[A-Z])/).map(w => w.toLowerCase()).join('-')
}

export
function get
(name) {
  return exts[canon(name)]
}

// Take an extension out: its `free` first, so it can undo what it made outside
// the registry (timers, watchers), then every command it added while it was
// loading. The mode goes with `free` in practice (Mode.remove), but a command it
// added globally is in neither place, which is how 'spell check word at click'
// survived the spell checker being disabled.
//
// No `export`: both callers are this module's own (`onFail`, undoing a failed
// `init`, and the 'remove extension' command), and no `Ext.unload` exists in
// js/, ext/, bin/ or test/ (ch360). Unloading an extension from outside is what
// the command is for, and it also has to drop the file on disk; an export said
// a caller could reach in and run half of that.
function unload
(name) {
  let ext

  ext = exts[name]
  if (ext == undefined)
    return 0
  delete exts[name]
  try {
    if (ext.free)
      ext.free()
  }
  finally {
    Cmd.removeOwned(name)
  }
  return 1
}

export
function init
() {
  let mo

  function divW
  () {
    return divCl('bred-exts-ww', divCl('bred-exts-w bred-surface', ''))
  }

  function viewInit
  (view, spec, cb) { // (view)
    let w

    w = view.ele.firstElementChild.firstElementChild
    w.innerHTML = ''

    Tron.cmd('ext.all', [], (err, data) => {
                              let all

                              if (err)
                                Mess.toss('Error getting extensions')

                              all = data.exts?.map(ext => {
                                                     let attrs, b

                                                     if (ext.mandatory) {
                                                       attrs = {}
                                                       b = []
                                                     }
                                                     else {
                                                       attrs = { 'data-run': ext.added ? 'Remove Extension' : 'Add Extension',
                                                                 'data-name': ext.name }
                                                       b = button(ext.added ? 'Remove' : 'Add', '', attrs)
                                                     }

                                                     return [ divCl('bred-exts-name', ext.name, attrs),
                                                              div(b, '', attrs) ]
                                                   })
                              append(w,
                                     divCl('bred-exts-h', 'Extensions'),
                                     divCl('bred-exts-all', all))
                              if (cb)
                                cb(view)
                            })
  }

  // A row is one flat grid: the name cell, then the cell holding its button, as
  // siblings. Whichever cell was clicked, the command reads the row's name and
  // disables its button without overwriting the extension's own name.
  function rowOf
  (target) {
    let nameEl, wrap

    if (target.tagName == 'BUTTON') {
      wrap = target.parentNode
      nameEl = wrap.previousElementSibling
    }
    else if (Css.has(target, 'bred-exts-name')) {
      nameEl = target
      wrap = target.nextElementSibling
    }
    else {
      wrap = target
      nameEl = target.previousElementSibling
    }
    return { nameEl,
             wrap,
             button: wrap?.querySelector('button') }
  }

  function setRowCommand
  (row, cmd) {
    let els, i

    els = [ row.nameEl, row.wrap, row.button ]
    i = 0
    while (i < els.length) {
      if (els[ i ])
        els[ i ].dataset.run = cmd
      i++
    }
  }

  function add
  (u, we) {
    let name, target

    if (we?.e && (we.e.button == 0)) {
      target = we.e.target
      name = target.dataset.name
    }
    else
      Mess.toss('Need an extension')

    if (name) {
      let row

      row = rowOf(target)
      Css.disable(row.wrap)
      Tron.cmd('ext.add', [ name ], err => {
                                      let dir

                                      Css.enable(row.wrap)
                                      if (err)
                                        Mess.toss('Error: ' + err.message)

                                      dir = Loc.appDir()
                                      dir.join('ext')
                                      dir.ensureSlash()
                                      load(dir, name, () => {
                                                        row.button.innerText = 'Remove'
                                                        setRowCommand(row, 'Remove Extension')
                                                      })
                                    })
    }
  }

  function remove
  (u, we) {
    let name, target

    if (we?.e && (we.e.button == 0)) {
      target = we.e.target
      name = target.dataset.name
    }
    else
      Mess.toss('Need an extension')

    if (name) {
      let row

      row = rowOf(target)
      Css.disable(row.wrap)
      Tron.cmd('ext.remove', [ name ], err => {
                                         Css.enable(row.wrap)
                                         if (err)
                                           Mess.toss('Error removing extension: ' + err.message)

                                         unload(name)

                                         row.button.innerText = 'Add'
                                         setRowCommand(row, 'Add Extension')
                                       })
    }
  }

  if (Win.root())
    Win.shared().exts = {}

  reset()

  mo = Mode.add('Exts', { viewInit })

  Cmd.add('add extension', add, mo)
  Cmd.add('remove extension', remove, mo)

  Cmd.add('extensions', () => {
                          let p, buf

                          buf = Win.shared().exts.buf
                          p = Pane.current()
                          if (buf)
                            p.setBuf(buf, {}, view => viewInit(view))
                          else {
                            buf = Buf.add('Extensions', 'Exts', divW(), p.dir)
                            Win.shared().exts.buf = buf
                            buf.icon = 'clipboard'
                            buf.addMode('view')
                            p.setBuf(buf)
                          }
                        })

  Cmd.add('refresh', () => {
                       let p

                       p = Pane.current()
                       viewInit(p.view)
                     },
          mo)

  Em.on('g', 'refresh', mo)
}

// The registry a load writes into. A test needs a fresh one without running
// `init`, which also registers commands, a mode and a key binding in registries
// that belong to the whole app (and, in one mocha process, to other test files).
// `put` stands an extension in without importing one: js/bred.mjs asks the live
// registry on the way out (`Ext.get('code')`), and a fake there is how the quit
// confirm is driven without loading the real module.
function reset
() {
  exts = {}
}

// `unload` is not exported (see its note): the 'remove extension' command is the
// only caller. A test that wants to check what `free` takes back needs it here.
_internals = { canon,
               reset,
               unload,
               put: (name, ext) => exts[name] = ext }
