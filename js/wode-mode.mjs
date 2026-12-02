import * as Cmd from './cmd.mjs'
import * as Ed from './ed.mjs'
import * as Em from './Em.mjs'
import * as Icon from './icon.mjs'
import * as Loc from './loc.mjs'
import Mk from './mk.mjs'
import * as Mode from './mode.mjs'
import * as U from './common-util.mjs'
import * as Wode from './wode.mjs'
import * as WodeDecor from './wode-decor.mjs'

let d

d = () => {}
//d = Mess.d

export let wexts

// Registered from init(), not here. js/mode.mjs sits at the bottom of the import
// graph on purpose (doc/Dependencies.md: "Mode → Em → Cmd"), but its own imports
// lead back here through cmd -> hist -> mess -> win -> Area -> tab -> Pane -> Buf
// -> ed -> bred -> ... -> wode -> wode-lang -> wode-mode. When something imports
// js/mode.mjs first, this module is evaluated while mode.mjs's body is still
// pending, so a call here reaches setOnSeize before `let _onSeize` is initialised
// and throws a TDZ ReferenceError out of the importing file. The hook is only
// read by Buf.setMode, and the modes are added after WodeMode.init(), so init()
// is the right time and needs nothing from mode.mjs at load time.
function onSeize
(buf) {
  buf.views.forEach(v => {
                      v.ed && WodeDecor.decorate(v, buf.mode)
                    })
}

export
function modeFromLang
(id) {
  if (id == 'plaintext')
    return 'text'
  return id
}

export
function modeLang
(id) {
  return id
}

export
function modeFor
(path) {
  // these must be ed modes
  if (path) {
    let lang, filename

    d('modeFor path: ' + path)
    path = U.stripCompressedExt(path)
    d('modeFor real: ' + path)
    filename = Loc.make(path).filename
    lang = Wode.langs.find(l => l.path && l.path.test(path))
      || Wode.langs.find(l => l.filename && l.filename.test(filename))
      || Wode.langs.find(l => l.filenames?.some(fn => filename == fn))
      || Wode.langs.find(l => l.extensions?.some(e => path.toLowerCase().endsWith(e.toLowerCase())))
    d('modeFor lang: ' + lang?.id)
    return modeFromLang(lang?.id)
  }
  return 'Ed'
}

export
function makeExtsMode
(view) {
  if (view.wode.wextsMode)
    return view.wode.wextsMode.filter(b => b.make).map(b => b.make(view))
  return []
}

// Make cm extensions for the wexts of every minor mode.
//
export
function makeExtsMinors
(view) {
  let exts

  exts = []
  view.buf?.minors.forEach(mode => mode.wexts?.filter(w => w.make).forEach(w => exts.push(w.make(view))))
  return exts
}

export
function seize
(b, mode) {
  d('ed seizing ' + b.name + ' for ' + mode.key)
  b.views.forEach(v => {
                    let effects, exts

                    // remove old mode specific extensions, add new ones
                    v.wode.wextsMode = v.buf.mode.wexts
                    exts = makeExtsMode(v)
                    effects = v.wode.comp.extsMode.reconfigure(exts)
                    v.ed.dispatch({ effects })
                  })
}

function cTopLevelStart
() {
  Wode.topLevelStart([ '#if', '#else', '#end' ])
}

function cTopLevelEnd
() {
  Wode.topLevelEnd([ '#if', '#else', '#end' ])
}

export
function addMode
(lang, spec) {
  let mode, exts, mime, key

  function seizeLang
  (b) {
    d('WODE ' + lang.id + ' seizing ' + b.name)
    seize(b, mode)
    b.opts.set('core.lang', lang.id)
  }

  function minfo
  () {
    if (exts)
      return exts.map(e => Ed.mimeByExt[e]).filter(mi => mi)

    return []
  }

  spec = spec || {}
  exts = lang.extensions?.map(e => e.slice(1))
  mime = minfo()
  key = modeFromLang(lang.id)
  d('adding mode for ' + lang.id + ' with exts: ' + exts)
  mode = Mode.add(key,
                  { assist: spec.assist,
                    name: key,
                    viewInit: Wode.viewInit,
                    viewCopy: Wode.viewCopy,
                    initFns: Ed.initModeFns,
                    parentsForEm: 'ed',
                    exts,
                    wexts: spec.wexts,
                    mime,
                    //
                    onRemove: Wode.onBufRemove,
                    seize: seizeLang })
  lang.mode = mode

  if (lang.id == 'css') {
    //Cmd.add('insert }', (u,we) => insertClose(u, we, mode), mode)
    //Em.on('}', 'insert }', mode)
  }
  else if (lang.id == 'markdown')
    Em.on('C-c C-c', 'rich', 'markdown')
  else if (lang.id == 'c') {
    Cmd.add('top level start', () => cTopLevelStart(), mode)
    Cmd.add('top level end', () => cTopLevelEnd(), mode)
  }

  if ([ 'javascript', 'css', 'cpp' ].includes(lang.id))
    Em.on('}', 'self insert and indent', mode)
  mode.icon = Icon.mode(mode.key)

  if (spec?.onAddMode)
    spec.onAddMode(mode)
}

export
function init
() {
  wexts = Mk.array
  Mode.setOnSeize(onSeize)
}
