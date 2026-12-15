import { append, divCl, img } from './dom.mjs'

import * as Buf from './Buf.mjs'
import * as Cmd from './cmd.mjs'
import * as Css from './css.mjs'
import * as Dir from './dir.mjs'
import * as Ed from './ed.mjs'
import * as Em from './Em.mjs'
import * as Loc from './loc.mjs'
import * as Mess from './mess.mjs'
import * as Mode from './mode.mjs'
import * as Pane from './Pane.mjs'
import * as Tron from './tron.mjs'
import * as U from './common-util.mjs'

// The common prefix of the listing's names, and therefore the most completion
// may insert. Every name has to agree, not only the last one: `dir.get` answers
// in `readdir` order, which is not sorted, so the first and last name can agree
// past a name in the middle -- `Mail/`, `Music/`, `Maps/` share only `M`, and
// reading the prefix off the first and last inserted `Ma`, which is no name in
// the directory.
function prefix
(files) {
  let i

  if (files.length == 0)
    return ''

  if (files.length == 1)
    return files[0]

  i = 0
  while (files[0][i]) {
    if (files[0][i] == '/')
      break
    if (files.every(f => f[i] == files[0][i]))
      i++
    else
      break
  }
  return files[0].slice(0, i)
}

// The text's home scheme, or 0. `~` is not one of these: Loc expands `:` and
// `home:` to home too, and `~` has its own rule in each caller because it is a
// directory without a separator (`~/src`, not `~src`).
function homeLead
(text) {
  if (text.startsWith('home:'))
    return 'home:'
  if (text.startsWith(':'))
    return ':'
  return 0
}

// The partial name the listing filters by: the last segment of a typed path,
// with a home scheme removed. `:` and `home:` name the directory being listed,
// so they filter nothing -- but `Loc.make(':').filename` is `:`, which kept no
// row of the home listing the prompt had just asked for. `~` is the same case,
// and a trailing `/` is a directory too.
export
function partialName
(text) {
  let lead, rest

  text = text || ''
  if ((text == '~') || text.endsWith('/'))
    return 0
  lead = homeLead(text)
  rest = lead ? text.slice(lead.length) : text
  rest = rest.slice(rest.lastIndexOf('/') + 1)
  return rest.length ? rest : 0
}

// The text completion inserts, or 0 when the listing adds nothing to the name
// being typed. The listing's names are bare (`project/`), while the text is
// whatever the user has typed, which may be a path: comparing the bare prefix
// with the whole path made `Tab` insert nothing for `/tmp/pro` and replace
// `~/pro` with `project`, dropping the `~/`. The name being completed is the
// last segment of the path, so everything in front of it is kept as typed.
//
// That applies to every path form, not only `/` and `~/`: a relative path may
// name a directory too (`../pro`, `./pro`, `src/pro`), and reading it as a bare
// name replaced it with `project`, so the prompt listed the current directory
// instead of the one that was typed. A home scheme is a prefix, not part of
// the name (`:pro` is home's `pro`), so it stays in front like `~/` does.
export
function completionText
(text, files) {
  let pre, typed, lead

  text = text || ''
  if (files.length == 0)
    return 0
  pre = prefix(files)
  if (pre.length == 0)
    return 0

  if (text == '~') {
    // `~` names home itself, so the whole thing is the directory.
    typed = ''
    lead = '~/'
  }
  else {
    typed = partialName(text)
    lead = text.slice(0, text.length - (typed || '').length)
  }

  if (pre.length <= (typed || '').length)
    return 0
  return lead + pre
}

// The prompt's text after the user enters a directory row.
//
// A row's name is bare and ends in `/` (`src/`), so the text it is joined onto
// has to end in one too. `~` and a trailing `/` name the directory being
// listed, so what was typed is kept -- but `~` is a directory without its
// separator, and joining `src/` onto it gave `~src/`, which `Loc` reads as a
// user tilde: `listDir` answered 0 (the listing went empty) and `expand` threw
// "Please use full path instead of ~user". `~/src/` is the path the row names.
// Any other text may end in a partial name, which has to come off first.
//
// `:` and `home:` are home too, but they keep the name's slash off the prefix:
// `:src/` expands to home's `src/`, while `:/src/` would leave a doubled
// separator. Reading them as bare names made the row relative instead, so
// entering home's `src/` from `:` listed `./src/`.
export
function descendText
(text, name) {
  text = text || ''
  if (text == '~')
    return text + '/' + name
  if (text.endsWith('/'))
    return text + name
  if (homeLead(text)) {
    let typed

    typed = partialName(text)
    return text.slice(0, text.length - (typed || '').length) + name
  }
  return Loc.make(text).dirname + name
}

export
function init
() {
  let mo, buffer, under, ml, refreshSeq
  let cbCreate, cbOpen, dirsOnly, hist

  function divW
  () {
    return Ed.divW(0, 0, { extraWWCss: 'bred-open-ww bred-opener-ww',
                           extraWCss: 'bred-open-w bred-opener-w',
                           extraCo: [ divCl('bred-open-under'),
                                      divCl('bred-open-under-icon', img('img/prompt.svg', '>', 'filter-clr-nb0')) ] })
  }

  function complete
  () {
    let p, files, full

    p = Pane.current()
    files = []
    files = [ ...p.view.ele.querySelectorAll('.bred-open-under-f') ].map(el => el.dataset.name)
    full = completionText(buffer.text(), files)
    if (full) {
      p.buf.clear()
      p.buf.insert(full)
      p.view.bufEnd()
    }
  }

  function nextSel
  () {
    let p, el

    p = Pane.current()
    el = p.view.ele.querySelector('.bred-open-under-f.selected')
    if (el)
      if (el.nextElementSibling) {
        Css.remove(el, 'selected')
        Css.add(el.nextElementSibling, 'selected')
      }

  }

  function prevSel
  () {
    let p, el

    p = Pane.current()
    el = p.view.ele.querySelector('.bred-open-under-f.selected')
    if (el)
      if (el.previousElementSibling) {
        Css.remove(el, 'selected')
        Css.add(el.previousElementSibling, 'selected')
      }

  }

  function createFile
  (p) {
    let text

    text = buffer.text().trim()
    if (text.length)
      cbCreate && cbCreate(p, text)
  }

  function select
  (we) {
    if (dirsOnly) {
      let path, p, el

      // Open
      p = Pane.current()
      if (we?.e && (we.e.button == 0))
        el = we.e.target
      else {
        el = p.view.ele.querySelector('.bred-open-under-f.selected')
        el = el || p.view.ele.querySelector('.bred-open-under-f')
      }
      path = el?.dataset.path
      if (path && path.length) {
        if (p.buf.text().length)
          hist?.add(p.buf.text())
        cbOpen && cbOpen(path)
      }
      else if (typeof path == 'string')
        Mess.say('Empty')
      else
        Mess.yell('Error, path was ' + (typeof path))
    }
    else
      selectFile(we)
  }

  function selectFile
  (we) {
    let p, el

    p = Pane.current()
    if (we?.e && (we.e.button == 0))
      el = we.e.target
    else {
      el = p.view.ele.querySelector('.bred-open-under-f.selected')
      el = el || p.view.ele.querySelector('.bred-open-under-f')
    }
    if (el) {
      let path

      // Open
      path = el?.dataset.path
      if (path && path.length) {
        if (el.dataset.name.endsWith('/')) {
          let text

          text = p.buf.text()
          p.buf.clear()
          p.view.insert(descendText(text, el.dataset.name))
          p.view.bufEnd()
          return
        }
        if (p.buf.text().length)
          hist?.add(p.buf.text())
        cbOpen && cbOpen(path)
      }
      else if (typeof path == 'string')
        Mess.say('Empty')
      else
        Mess.yell('Error, path was ' + (typeof path))
      return
    }

    createFile(p)
  }

  function selectDir
  (we) {
    let p, el

    p = Pane.current()
    if (we?.e && (we.e.button == 0))
      el = we.e.target
    else {
      el = p.view.ele.querySelector('.bred-open-under-f.selected')
      el = el || p.view.ele.querySelector('.bred-open-under-f')
    }
    if (el) {
      let path

      path = el?.dataset.path
      if (path && path.length) {
        p.buf.clear()
        p.buf.append(Loc.make(el.dataset.path).ensureSlash())
      }
      else if (typeof path == 'string')
        Mess.say('Empty')
      else
        Mess.say('Error')
      return
    }
    Mess.say('Missing dir')
  }

  function makeF
  (dir, f) {
    return divCl('bred-open-under-f onfill',
                 (f.name || '') + (isDir(f) ? '/' : ''),
                 { 'data-name': (f.name || '') + (isDir(f) ? '/' : ''),
                   'data-run': 'select',
                   'data-path': dir + (f.name || '') })
  }

  function isDir
  (f) {
    if (f?.stat) {
      if (f.stat.link && f.stat.linkDir)
        return 1
      if (U.modeType(f.stat.mode) == 'd')
        return 1
      return 0
    }
    return 0
  }

  function refresh
  () {
    let dir, text, path, seq

    refreshSeq = (refreshSeq || 0) + 1
    seq = refreshSeq
    text = buffer.text() || ''
    under.innerHTML = ''
    // `~user` is a path the user is typing past `~`, not a name in this dir, so
    // it must not be joined onto one: listDir reports it as unsupported instead.
    if (Loc.isAbsoluteish(text) || Loc.unsupportedTilde(text))
      path = Loc.make(text)
    else {
      path = Loc.make(buffer.dir)
      path.ensureSlash()
      path.join(text)
    }
    dir = Loc.listDir(path.path)
    if (dir == 0) {
      // `~user` and the like: nothing to list, nothing to yell about mid-typing
      if (ml)
        ml.innerText = 'Open ' + (dirsOnly ? 'dir' : 'file')
      return
    }
    Tron.cmd('dir.get', dir, (err, data) => {
                               let co, textFile

                               // A newer refresh was started while this reply
                               // was in flight, so this listing is stale.
                               if (seq < refreshSeq)
                                 return
                               if (err) {
                                 Mess.yell('open: ' + err.message)
                                 return
                               }

                               under.innerHTML = ''
                               if (ml) {
                                 ml.innerHTML = ''
                                 append(ml, [ 'Open ' + (dirsOnly ? 'dir' : 'file') + ' in ',
                                              divCl('nav-dir', Dir.nav(dir, 'select dir')) ])
                               }

                               // `~`, `:` and `home:` name the directory that
                               // is listed, so the listing should not filter to
                               // a name; see `partialName`.
                               textFile = partialName(text)
                               if (textFile)
                                 textFile = textFile.toLowerCase()

                               co = data.data
                               co = co.filter(f => (f && f.name && f.name.endsWith('~')) == 0) // use Dir for backups
                               if (dirsOnly)
                                 co = co.filter(isDir)

                               co = co.map(f => makeF(dir, f))
                               co = co.filter(f => {
                                                if (f && f.dataset.name && f.dataset.name.length) {
                                                  if (text.length == 0) {
                                                    if (f.dataset.name[0] == '.')
                                                      return 0
                                                    return 1
                                                  }
                                                  if (textFile) {
                                                    if (f.dataset.name.toLowerCase().startsWith(textFile))
                                                      return 1
                                                  }
                                                  else
                                                    return 1
                                                }
                                                return 0
                                              })
                               if (co.length)
                                 Css.add(co[0], 'selected')
                               else if (ml)
                                 ml.innerText = 'Create file in ' + dir

                               append(under, co)
                             })
  }

  function onChange
  () {
    refresh()
  }

  function open
  (spec) {
    let p, w, dir, ph

    cbCreate = spec.create
    cbOpen = spec.open
    hist = spec.hist
    dirsOnly = spec.dirsOnly
    p = Pane.current()

    w = divW()
    ml = w.querySelector('.edMl')
    if (ml)
      ml.innerText = 'Open file'

    if (spec.atPoint && p.view.ed) {
      let l

      l = p.line()
      if (l) {
        let pos, url

        pos = p.pos()
        pos = pos.col
        url = U.urlAt(l, pos)
        if (url?.protocol == 'file:')
          ph = Loc.make(url.href).expand()
      }
    }

    if (buffer)
      buffer.placeholder = ph
    else {
      buffer = Buf.make({ name: 'Open',
                          modeKey: 'open',
                          content: w,
                          dir: p.dir,
                          placeholder: ph })
      buffer.icon = 'prompt'
    }

    buffer.vars('ed').fillParent = 0
    buffer.opts.set('core.autocomplete.enabled', 0)
    buffer.opts.set('core.folding.enabled', 0)
    buffer.opts.set('core.line.numbers.show', 0)
    buffer.opts.set('core.lint.enabled', 0)
    buffer.opts.set('minimap.enabled', 0)
    spec.hist?.reset()
    buffer.off('change', onChange)
    buffer.file = 0
    //buffer.dir = 0
    dir = p.dir
    p.setBuf(buffer, {}, () => {
                           buffer.clear()
                           buffer.dir = dir

                           ml = p.view.ele.querySelector('.edMl')
                           under = p.view.ele.querySelector('.bred-open-under') || Mess.toss('under missing')
                           if (under) {
                             refresh()
                             buffer.on('change', onChange)
                           }
                         })
  }

  mo = Mode.add('Open', { hidePoint: 1,
                          viewInit: Ed.viewInit,
                          viewCopy: Ed.viewCopy,
                          initFns: Ed.initModeFns,
                          parentsForEm: 'ed' })

  Cmd.add('complete', () => complete(), mo)
  Cmd.add('next', () => hist?.next(buffer), mo)
  Cmd.add('previous', () => hist?.prev(buffer), mo)
  Cmd.add('next selection', () => nextSel(), mo)
  Cmd.add('previous selection', () => prevSel(), mo)
  Cmd.add('select', (u, we) => select(we), mo)
  Cmd.add('select dir', (u, we) => selectDir(we), mo)

  Em.on('Enter', 'select', mo)
  Em.on('Tab', 'complete', mo)

  Em.on('A-n', 'Next', mo)
  Em.on('A-p', 'Previous', mo)

  Em.on('C-g', 'Close Buffer', mo)
  Em.on('Escape', 'close buffer', mo)
  Em.on('C-n', 'Next Selection', mo)
  Em.on('C-p', 'Previous Selection', mo)
  Em.on('ArrowDown', 'Next Selection', mo)
  Em.on('ArrowUp', 'Previous Selection', mo)
  Em.on('C-s', 'Idle', mo)
  Em.on('C-r', 'Idle', mo)

  Cmd.add('idle', () => {})
  Cmd.add('shrug', () => Mess.say(U.shrug))

  return open
}
