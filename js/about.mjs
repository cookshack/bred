import { append, div, divCl, span, img } from './dom.mjs'

import * as Buf from './Buf.mjs'
import * as Bred from './bred.mjs'
import * as Browse from './browse.mjs'
import * as Cmd from './cmd.mjs'
import * as Css from './css.mjs'
import * as Ed from './ed.mjs'
import * as Exec from './exec.mjs'
import * as Em from './Em.mjs'
import * as Ev from './ev.mjs'
import * as Hist from './hist.mjs'
import * as Icon from './icon.mjs'
import * as Loc from './loc.mjs'
import * as Man from './man.mjs'
import * as Mess from './mess.mjs'
import * as Mode from './mode.mjs'
import * as Opt from './opt.mjs'
import * as Pane from './Pane.mjs'
import * as Prompt from './prompt.mjs'
import * as Scroll from './scroll.mjs'
import * as U from './common-util.mjs'
import * as View from './view.mjs'
import Vode from '../lib/@codemirror/version.json' with { type: 'json' }
import Vqlite from '../lib/sqlite.json' with { type: 'json' }
import * as Win from './win.mjs'

import * as Welcome from './welcome.mjs'

// `d()` is not silent: it pushes a 'debug' message that this file draws like any
// other. The option-change handlers below run on every Opt.set, and each opened
// with `d('ABOUT opt ' + name ...)`, so changing one option -- an editor option
// click, the welcome page re-applying its defaults, the font-size zoom -- filled
// the user's Messages log with 30-odd lines before anything was wrong. Stub it
// locally, as js/menu.mjs and js/lsp.mjs do, so the calls stay for manual
// debugging and push nothing.
let d

d = () => {}
//d = Mess.d

function initAbout
() {
  function divW
  () {
    let v

    function ver
    (name, version) {
      return [ div(name), div(version || '') ]
    }

    function dir
    (name, path) {
      if (path)
        return [ div(name),
                 div(path, '',
                     { 'data-run': 'open link',
                       'data-path': path }) ]
      return []
    }

    v = Bred.version() || {}

    return divCl('bred-about-ww',
                 divCl('bred-about-w bred-surface',
                       [ divCl('bred-about-h',
                               [ div('Bred'),
                                 divCl('bred-about-i',
                                       img('img/logo.svg', 'Bred')) ]),
                         div([ span('Br', 'bold'), 'owser ', span('ed', 'bold'), 'itor thing.' ]),
                         divCl('bred-about-vw',
                               [ ver('Version', span(v.bred, 'bold')),
                                 ver('Node', v.node),
                                 ver('Electron', v.electron),
                                 ver('Chrome', v.chrome),
                                 ver('V8', v.v8),
                                 ver('CodeMirror', Vode.version),
                                 ver('SQLite', Vqlite.version),
                                 ver('Backend', Ed.backend),
                                 ver('Profile', Loc.profile()),
                                 ver('Display', v.display) ]),
                         divCl('bred-about-dw',
                               [ divCl('bred-about-lic-2 bred-about-w-h', 'Locations'),
                                 dir('Home', Loc.home()),
                                 dir('Init File', Loc.make(Loc.configDir()).join('init.js')),
                                 dir('Config Dir', Loc.configDir().path),
                                 dir('Initial Working Dir', Loc.iwd().path),
                                 dir('App Dir', Loc.appDir().path),
                                 dir('Profile Dir', Loc.make(Loc.configDir()).join('profile/' + Loc.profile())) ]),
                         divCl('bred-about-lic',
                               [ divCl('bred-about-lic-2 bred-about-w-h', 'Licence'),
                                 divCl('bred-about-lic-2', 'To the extent possible under law, the author(s) have dedicated all copyright and related and neighboring rights to this software to the public domain worldwide. This software is distributed without any warranty.'),
                                 dir('CC0 Dedication:', Loc.make(Loc.appDir()).join('COPYING')) ]) ]))
  }

  function addBuf
  (p) {
    let buf

    buf = Buf.add('About', 0, divW(), p.dir)
    Win.shared().about.buf = buf
    buf.addMode('view')
    buf.icon = 'bred'
    return buf
  }

  if (Win.root())
    Win.shared().about = {}

  Cmd.add('about', () => {
                     let p

                     p = Pane.current()
                     p.setBuf(Win.shared().about.buf || addBuf(p))
                   })
  Em.on('C-h C-a', 'about')
  Em.on('C-h a', 'about')
}

function initHelp
() {
  let mo

  function clean
  (bufVal, val, type) {
    val = U.isDefined(bufVal) ? bufVal : val
    if (type == 'bool')
      val = val ? 'true' : 'false'
    else
      val = String(val)
    return val + (U.isDefined(bufVal) ? '' : ' (inherited)')
  }

  function divW
  (p) {
    let mode, minor

    function descr
    (val) {
      let type, json

      type = typeof val
      if (type == 'number')
        return div(type + ': ' + String(val))
      if (type == 'string')
        return div(type + ': ' + val)
      if (Array.isArray(val))
        return div('Array of ' + val.length)
      if (val instanceof Set)
        return div('Set of ' + val.size)
      try {
        json = JSON.stringify(val)
      }
      catch {
        json = '??'
      }
      return div(type + ': ' + json)
    }

    function opts
    () {
      let callerBuf

      callerBuf = Win.shared().helpBuffer.callerBuf
      return [ divCl('bold twoCol', 'Options'),
               Opt.sort().map(([ name, value ]) => {
                                let type, run

                                type = Opt.type(name)
                                run = {}
                                if (type == 'bool')
                                  run = { 'data-run': 'toggle option' }
                                value = clean(callerBuf?.opts.get(name), value, type)
                                return [ divCl('options-name', name),
                                         divCl('bred-help-option',
                                               [ divCl('options-val',
                                                       value,
                                                       { 'data-name': name, ...run }),
                                                 divCl('options-type', type) ]) ]
                              }) ]
    }

    function vars
    (v) {
      return Object.entries(v).map(kv => [ div(kv[0]), descr(kv[1]) ])
    }

    function modeVars
    () {
      let all, ret

      ret = [ divCl('bold twoCol', 'Vars') ]
      all = Object.entries(p.buf.vars()).map(kv => [ divCl('bred-help-space'),
                                                     divCl('bold twoCol', kv[0]),
                                                     vars(kv[1]) ])
      if (all.length)
        ret.push(all)
      else
        ret.push(divCl('twoCol', 'empty'))

      return ret
    }

    function path
    (fileOrDir) {
      if (fileOrDir)
        return div(Ed.makeMlDir(fileOrDir))
      return div()
    }

    function commentBlock
    (block) {
      if (block)
        return (block?.open || '') + ' ... ' + (block.close || '')
      return ''
    }

    function icon
    () {
      return mode.icon?.name && span(img(Icon.path(mode.icon.name),
                                         Icon.alt(mode.icon.name),
                                         'filter-clr-text'),
                                     'bred-help-heading-icon')
    }

    mode = p.buf?.mode
    minor = []
    if (p.buf) {
      minor.push(div('Minor Modes'))
      if (p.buf.minors)
        minor.push(div(p.buf.minors.map(m => ' ' + m.key)))
    }
    return divCl('bred-help-ww',
                 divCl('bred-help-w bred-surface',
                       [ divCl('bred-help-buf',
                               [ divCl('twoCol bred-help-heading',
                                       [ icon(),
                                         'Buffer Details' ]),
                                 divCl('bred-help-space'),
                                 div('Buffer Name'), div(p.buf?.name),
                                 div('Buffer File'), div(p.buf?.file),
                                 div('Buffer File Type'), div(p.buf?.fileType),
                                 div('Buffer Dir'), path(p.buf?.dir),
                                 div('Buffer Path'), path(p.buf?.path),
                                 div('Mode Name'), div(div(mode?.name, 'bred-help-mode-name')),
                                 mode && div('Mode Key'),
                                 mode && div(mode.key),
                                 mode && p.view?.lang && div('Mode Backend Lang'),
                                 mode && p.view?.lang && div(p.view.lang, '', { 'data-run': 'Lang',
                                                                                'data-id': p.view.lang }),
                                 mode && p.view?.langData && div('Comment Token: Line'),
                                 mode && p.view?.langData && divCl('bred-help-comment', p.view.langData?.comment?.line || ''),
                                 mode && p.view?.langData && div('Comment Token: Block'),
                                 mode && p.view?.langData && divCl('bred-help-comment', commentBlock(p.view.langData?.comment?.block)),
                                 mode && div('Mode Icon Name'),
                                 mode && div(mode.icon?.name || ''),
                                 minor,
                                 divCl('bred-help-space'),
                                 opts(),
                                 divCl('bred-help-space'),
                                 modeVars() ]) ]))
  }

  function addBuf
  () {
    let p, buf

    p = Pane.current()
    buf = Buf.add('Help: Buffer', 'Help: Buffer', divW(p), p.dir)
    Win.shared().helpBuffer.buf = buf
    buf.icon = 'help'
    buf.addMode('view')
    return buf
  }

  function toggle
  (u, we) {
    if (we.e.target.dataset.name) {
      let name, callerBuf

      name = we.e.target.dataset.name
      callerBuf = Win.shared().helpBuffer.callerBuf
      callerBuf?.opts.set(name,
                          callerBuf.opt(name) ? 0 : 1)
    }
    else
      Mess.toss('missing name')
  }

  if (Win.root())
    Win.shared().helpBuffer = {}

  mo = Mode.add('Help: Buffer')

  Cmd.add('toggle option', toggle, mo)

  Cmd.add('describe buffer', () => {
                               let p, buf

                               p = Pane.current()
                               Win.shared().helpBuffer.callerBuf = View.current().buf
                               buf = Win.shared().helpBuffer.buf
                               if (buf) {
                                 buf.clear()
                                 buf.content = divW(p)
                               }
                               else {
                                 buf = addBuf(p)
                                 buf.icon = 'help'
                               }
                               p.setBuf(buf)
                             })

  Opt.onSet(0, (val, name) => {
                 let buf, callerBuf

                 d('ABOUT opt ' + name + ' changed to "' + val + '"')

                 callerBuf = Win.shared().helpBuffer.callerBuf

                 buf = Win.shared().helpBuffer.buf
                 buf?.views.forEach(view => {
                                      if (view.ele) {
                                        let w, el

                                        w = view.ele.firstElementChild.firstElementChild
                                        el = w.querySelector('.options-val[data-name="' + name + '"]')
                                        if (el)
                                          el.innerText = clean(callerBuf?.opts.get(name), val, Opt.type(name))
                                      }
                                    })
               })

  Opt.onSetBuf(0, (buf, val, name) => {
                    let callerBuf

                    d('ABOUT opt ' + name + ' changed to "' + val + '" on buf "' + buf.name + '"')

                    callerBuf = Win.shared().helpBuffer.callerBuf

                    if (buf == callerBuf)
                      Win.shared().helpBuffer.buf?.views.forEach(view => {
                                                                   if (view.ele) {
                                                                     let w, el

                                                                     w = view.ele.firstElementChild.firstElementChild
                                                                     el = w.querySelector('.options-val[data-name="' + name + '"]')
                                                                     if (el)
                                                                       el.innerText = clean(val, Opt.get(name), Opt.type(name))
                                                                   }
                                                                 })
                  })

  Em.on('C-h b', 'describe buffer')
}

export
function initDescribeKey
() {
  let mo, mapDescribeKey, st, buf

  function source
  () {
    let p, file, line

    p = Pane.current()
    file = p.view.ele.querySelector('.describe_key-file').innerText
    line = p.view.ele.querySelector('.describe_key-line').innerText
    Pane.open(file, line)
  }

  function describeKey
  () {
    function cancel
    () {
      Css.show(st.win.echo)
      st.mini.remove()
      Css.remove(st.win.mini, 'active')
      globalThis.onkeydown = st.oldOnKeyDown
    }

    function divW
    () {
      return divCl('describe_key-ww', divCl('describe_key-w bred-surface', ''))
    }

    function wesToStr
    (wes) {
      function keyStr
      (e) {
        let str

        str = ' '
        if (e.ctrlKey)
          str += 'C-'
        if (e.altKey)
          str += 'A-'
        str += (e.key || '')
        return str
      }
      return wes.reduce((acc,cur) => acc += keyStr(cur.e), '')
    }

    function refresh
    (view, to, wes) {
      let w, cmd, file, line

      w = view.ele.firstElementChild.firstElementChild
      w.innerHTML = ''
      cmd = Cmd.get(to, st.view?.buf)
      file = cmd?.source.file
      line = cmd?.source.line
      append(w,
             div('Key: '), div(wesToStr(wes)),
             div('Command: '), divCl('bold', Cmd.canon(to)),
             div('File: '), divCl('describe_key-file', file, { 'data-run': 'open link', 'data-path': file, 'data-line': line }),
             div('Line: '), divCl('describe_key-line', line))
    }

    function describe
    (to, wes) {
      let p, w

      d(to)

      p = Pane.current()

      w = divW()

      if (buf) {
        //buf.vars('SC').hist.reset()
      }
      else {
        buf = Buf.make({ name: 'Describe Key',
                         modeKey: 'describe key',
                         content: w,
                         dir: p.dir })
        //buf.vars('SC').hist = compileHist
        buf.addMode('view')
      }
      p.setBuf(buf, {}, view => refresh(view, to, wes))
    }

    {
      let p

      p = Pane.current()

      if (Css.has(p.win.mini, 'active'))
        return

      st = {}
      st.win = p.win
      st.view = p.view
    }

    Css.add(st.win.mini, 'active')
    st.echo = divCl('mini-echo')
    Css.hide(st.win.echo)
    st.mini = divCl('mini-search-w',
                    [ divCl('mini-icon icon-ed-search',
                            img('img/up.svg', 'Previous', 'filter-clr-nb0'),
                            { 'data-run': 'search backward again' }),
                      divCl('mini-icon icon-ed-search',
                            img('img/down.svg', 'Next', 'filter-clr-nb0'),
                            { 'data-run': 'search forward again' }),
                      divCl('mini-icon',
                            img('img/x.svg', 'X', 'filter-clr-nb0'),
                            { 'data-run': 'search cancel' }),
                      divCl('mini-icon',
                            img('img/search.svg', 'Search', 'filter-clr-nb0'),
                            { 'data-run': 'search done' }),
                      st.echo ])
    st.win.mini.firstElementChild.after(st.mini)

    st.oldOnKeyDown = globalThis.onkeydown

    {
      let wes

      wes = []
      globalThis.onkeydown = e => {
                               let we

                               if ([ 'Alt', 'Control', 'CapsLock', 'Shift' ].includes(e.key))
                               // see note at top of em.look1
                                 return

                               we = { mouse: 0, e }
                               // if in search em then do that
                               // else if in old em then describe key and exit
                               wes.push(we)
                               mapDescribeKey.look(wes, to => {
                                                          e.preventDefault()

                                                          if (to) {
                                                            if (to.ons)
                                                            // map
                                                              return

                                                            // cmd
                                                            Cmd.run(to, st.view?.buf, 1, we)
                                                            wes = []
                                                            return
                                                          }

                                                          // if in regular em then exit and run the original handler
                                                          Em.look(wes, 0, st.view?.buf, (map, to2) => {
                                                                                          if (to2) {
                                                                                            if (to2.ons)
                                                                                            // map
                                                                                              return
                                                                                            cancel()
                                                                                            d('KEY')
                                                                                            describe(to2, wes)
                                                                                          }
                                                                                          else {
                                                                                            cancel()
                                                                                            Mess.say('key empty')
                                                                                          }
                                                                                        })
                                                        })
                             }
    }
  }

  mo = Mode.add('Describe Key')

  mapDescribeKey = Em.make('Describe Key:')

  Cmd.add('source', () => source(), mo)
  Em.on('s', 'source', mo)

  Cmd.add('describe key', () => describeKey())
  Em.on('C-h k', 'describe key')
}

export
function initDescribeCmd
() {
  let mo, buf, callerBuf

  function source
  () {
    let p, file, line

    p = Pane.current()
    file = p.view.ele.querySelector('.describe_cmd-file').innerText
    line = p.view.ele.querySelector('.describe_cmd-line').innerText
    Pane.open(file, line)
  }

  function refresh
  (view, name) {
    let w, cmd, file, line, mode

    w = view.ele.firstElementChild.firstElementChild
    w.innerHTML = ''
    cmd = Cmd.get(name, callerBuf)
    file = cmd?.source.file
    mode = cmd?.mode
    line = cmd?.source.line
    append(w,
           div('Command: '), divCl('bold', Cmd.canon(name)),
           div('Mode: '), div(mode?.name || 'any'),
           div('File: '), divCl('describe_cmd-file', file, { 'data-run': 'open link', 'data-path': file, 'data-line': line }),
           div('Line: '), divCl('describe_cmd-line', line))
  }

  function divW
  () {
    return divCl('describe_cmd-ww', divCl('describe_cmd-w bred-surface', ''))
  }

  function describe
  (name, mode) {
    let p, w

    d(name)

    p = Pane.current()

    w = divW()

    if (buf) {
      //buf.vars('SC').hist.reset()
    }
    else {
      buf = Buf.make({ name: 'Describe Cmd',
                       modeKey: 'describe cmd',
                       content: w,
                       dir: p.dir })
      //buf.vars('SC').hist = compileHist
      buf.addMode('view')
    }
    p.setBuf(buf, {}, view => refresh(view, name, mode))
  }

  function describeCmd
  () {
    let p, b

    p = Pane.current()
    callerBuf = p.buf
    b = Buf.make({ name: 'Command to Describe',
                   modeKey: 'execute',
                   content: Exec.divW(),
                   dir: p.dir })
    b.vars('execute').cb = name => describe(name)
    p.setBuf(b)
  }

  mo = Mode.add('Describe Cmd')

  Cmd.add('source', () => source(), mo)
  Em.on('s', 'source', mo)

  Cmd.add('describe command', () => describeCmd())
  Em.on('C-h c', 'describe command')
}

export
function initDescribeWord
() {
  let hist

  function run
  (word) {
    hist.add(word)
    Browse.browse('https://en.wiktionary.org/wiki/' + word)
  }

  function describeWord
  () {
    Prompt.ask({ text: 'Describe word',
                 hist },
               run)
  }
  hist = Hist.ensure('describe word')

  Cmd.add('describe word', () => describeWord())
  Em.on('C-h w', 'describe word')
}

function initLang
() {
  let mo

  function source
  () {
    let p, file, line

    p = Pane.current()
    file = p.view.ele.querySelector('.describe_cmd-file').innerText
    line = p.view.ele.querySelector('.describe_cmd-line').innerText
    Pane.open(file, line)
  }

  function refresh
  (view) {
    let w, frag, id, lang

    id = view.buf.vars('lang').id
    w = view.ele.firstElementChild.firstElementChild
    w.innerHTML = ''
    frag = new globalThis.DocumentFragment()
    append(frag,
           divCl('lang-h',
                 [ divCl('lang-title', 'Lang'),
                   div() ]))

    append(frag,
           div('Id'),
           div(id || '??'))

    lang = Ed.langs().find(l => l.id == id)
    if (lang)
      append(frag,
             div('Name'),
             div(lang.name),
             div('Module'),
             div(lang.module
                 && div(lang.module,
                        { 'data-run': 'open link',
                          'data-path': 'http://npmjs.com/package/' + lang.module })),
             div('Extensions'),
             div(lang.extensions.join(' ')),
             div('Matches Filenames'),
             div(lang.filenames?.join(', ')),
             div('Matches Path Regex'),
             div(lang.filename?.toString()),
             div('Type'),
             div(lang.legacy ? 'legacy' : 'lezer'),
             div('Mode'),
             div(lang.mode ? lang.mode.name : '??'),
             div('Mode Mime Types'),
             div(lang.mode?.mime ? [ ...new Set(lang.mode.mime.map(m => m.type)) ].join(' ') : ''))

    append(frag, divCl('lang-end'))
    append(w, frag)
  }

  function divW
  () {
    return divCl('lang-ww', divCl('lang-w bred-surface', ''))
  }

  function cmdLang
  (u, we) {
    if (we?.e && (we.e.button == 0)) {
      let p, w, buf, id

      id = we.e.target.dataset.id || Mess.toss('Missing lang id')
      p = Pane.current()
      w = divW()

      buf = Win.shared().lang.buf
      if (buf) {
        //buf.vars('SC').hist.reset()
      }
      else {
        buf = Buf.make({ name: 'Lang',
                         modeKey: 'lang',
                         content: w,
                         dir: p.dir })
        Win.shared().lang.buf = buf
        buf.addMode('view')
      }
      buf.vars('lang').id = id
      p.setBuf(buf, {}, view => refresh(view))
    }
  }

  if (Win.root())
    Win.shared().lang = {}

  mo = Mode.add('Lang')

  Cmd.add('source', () => source(), mo)
  Em.on('s', 'source', mo)

  Cmd.add('lang', cmdLang)
}

function initLangs
() {
  let mo

  function source
  () {
    let p, file, line

    p = Pane.current()
    file = p.view.ele.querySelector('.describe_cmd-file').innerText
    line = p.view.ele.querySelector('.describe_cmd-line').innerText
    Pane.open(file, line)
  }

  function refresh
  (view) {
    let w, frag, langs

    w = view.ele.firstElementChild.firstElementChild
    w.innerHTML = ''
    frag = new globalThis.DocumentFragment()
    langs = Ed.langs().slice(0) // copy
    langs = langs.sort((a,b) => ('' + a.id).localeCompare(b.id))
    append(frag,
           divCl('langs-h',
                 [ divCl('langs-title', 'Langs'),
                   div(String(langs.length + ' languages (' + Ed.langs().filter(l => l.legacy).length + ' legacy)')) ]))
    langs.forEach(lang =>
      append(frag,
             lang.name ? div(lang.name, { 'data-run': 'lang', 'data-id': lang.id }) : div('ERR'),
             div(lang.module
                 && div(lang.module,
                        { 'data-run': 'open externally',
                          'data-url': 'http://npmjs.com/package/' + lang.module }))))
    append(frag, divCl('langs-end'))
    append(w, frag)
  }

  function divW
  () {
    return divCl('langs-ww', divCl('langs-w bred-surface', ''))
  }

  function cmdLangs
  () {
    let p, w, buf

    p = Pane.current()

    w = divW()

    buf = Win.shared().langs.buf
    if (buf) {
      //buf.vars('SC').hist.reset()
    }
    else {
      buf = Buf.make({ name: 'Langs',
                       modeKey: 'Langs',
                       content: w,
                       dir: p.dir })
      Win.shared().langs.buf = buf
      //buf.vars('SC').hist = compileHist
      buf.addMode('view')
    }
    p.setBuf(buf, {}, view => refresh(view))
  }

  if (Win.root())
    Win.shared().langs = {}

  mo = Mode.add('Langs')

  Cmd.add('source', () => source(), mo)
  Em.on('s', 'source', mo)

  Cmd.add('langs', () => cmdLangs())

  initLang()
}

export
function init
() {
  let mo

  function divW
  () {
    return divCl('mess-ww',
                 [ divCl('mess-h', ''),
                   divCl('mess-w bred-surface', '') ])
  }

  function appendM
  (frag, m) {
    if (m) {
      let date, loc, locDiv

      date = new Date(m.time * 1000)
      loc = Loc.make(m.file)
      if (loc.filename)
        locDiv = divCl('mess-loc',
                       loc.filename + ':' + m.line,
                       { 'data-run': 'open link',
                         'data-path': loc.path,
                         'data-line': m.line })
      else
        locDiv = divCl('mess-loc')
      append(frag,
             divCl('mess-date', String(date.getHours()).padStart(2, ' ') + 'h' + String(date.getMinutes()).padStart(2, '0')),
             locDiv,
             div(m.type[0].toUpperCase()),
             divCl('mess-text mess-' + m.type, m.text))
    }
  }

  function add
  (messs) {
    if (messs?.length)
      Win.shared().messages.buf?.views.forEach(view => {
                                                 if (view.ele) {
                                                   let w

                                                   w = view.ele.firstElementChild?.firstElementChild?.nextElementSibling
                                                   if (w && Css.has(w, 'mess-w')) {
                                                     let scroll, wasAtEnd, paneW

                                                     paneW = view.ele.parentNode

                                                     if (paneW.scrollHeight == paneW.clientHeight)
                                                       wasAtEnd = 0
                                                     else
                                                       wasAtEnd = Math.abs((paneW.scrollHeight - Math.ceil(paneW.scrollTop)) - paneW.clientHeight)
                                                     wasAtEnd = (wasAtEnd < 10)

                                                     scroll = view.buf.vars('messages')?.scroll
                                                     if (scroll) {
                                                       scroll.updateItemCount(Mess.messages().length)
                                                       scroll.render()

                                                       if (wasAtEnd)
                                                         scroll.scrollTo(Mess.messages().length - 1)
                                                     }
                                                   }
                                                 }
                                               })
  }

  function redraw
  (view) {
    let messages, scroll

    messages = Mess.messages()
    scroll = view.buf.vars('messages').scroll
    scroll.updateItemCount(messages.length)
    scroll.render()
  }

  function viewInit
  (view, spec, cb) { // (view)
    let surf, messages, scroll

    view.ele.innerHTML = ''
    append(view.ele, divW())

    surf = view.ele.firstElementChild.firstElementChild.nextElementSibling // mess-ww > mess-h,mess-w
    messages = Mess.messages()

    scroll = Scroll.make(surf, { itemCount: messages.length })
    scroll.renderItem = (el, i) => appendM(el, messages[i])
    view.buf.vars('messages').scroll = scroll
    scroll.onScroll = () => redraw(view)
    scroll.render()

    if (cb)
      cb(view)
  }

  function addBuf
  (p) {
    let buf

    buf = Buf.add('Messages', 'Messages', divW(), p.dir)
    Win.shared().messages.buf = buf
    buf.icon = 'log'
    buf.addMode('view')
    return buf
  }

  if (Win.root())
    Win.shared().messages = {}

  {
    let queue

    queue = []

    Ev.on('Mess.push', e => {

                         function addFromQueue
                         () {
                           add(queue)
                           queue = []
                         }

                         queue.length || setTimeout(addFromQueue, 100)
                         queue.push(e.detail)
                       })
  }

  mo = Mode.add('Messages', { viewInit })

  Cmd.add('messages', () => {
                        let p, buf

                        p = Pane.current()
                        buf = Win.shared().messages.buf
                        if (buf)
                          p.setBuf(buf, {}, () => viewInit(p.view))
                        else
                          p.setBuf(addBuf(p))
                      })

  Em.on('C-h s', 'messages')
  Em.on('C-h u', 'man')

  Cmd.add('refresh', () => viewInit(View.current()), mo)

  Em.on('g', 'refresh', mo)

  initAbout()
  initHelp()
  initDescribeCmd()
  initDescribeKey()
  initDescribeWord()
  initLangs()
  Welcome.init()
  Man.init()
}
