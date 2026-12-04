import { append, button, create, div, divCl, img } from '../../js/dom.mjs'

import * as Buf from '../../js/Buf.mjs'
import * as Cmd from '../../js/cmd.mjs'
import * as Ed from '../../js/ed.mjs'
import * as Em from '../../js/Em.mjs'
import * as Loc from '../../js/loc.mjs'
import * as Mess from '../../js/mess.mjs'
import * as Mode from '../../js/mode.mjs'
import * as Pane from '../../js/Pane.mjs'
import * as Tron from '../../js/tron.mjs'
import * as WodeWatch from '../../js/wode-watch.mjs'

import * as Marked from './lib/marked.js'
import Purify from './lib/purify.js'

export
let _internals

export
function supports
(mtype) {
  return mtype == 'text/markdown'
}

function target
(id) {
  return id.toLowerCase().replaceAll(' ', '-')
}

function rest
(token) {
  return token.tokens?.map(render)
}

function cell
(token) {
  return create(token.header ? 'th' : 'td',
                rest(token),
                token.header ? 'rich-th' : 'rich-td',
                token.align ? { style: 'text-align: ' + token.align } : undefined)
}

function render
(token) {
  if (token) {
    if (token.type == 'blockquote')
      return divCl('rich-blockquote', rest(token))

    if (token.type == 'br')
      return create('br')

    if (token.type == 'code') {
      let el

      el = divCl('rich-code')
      Ed.code(el, token.lang, token.text)
      return el
    }

    if (token.type == 'codespan')
      return divCl('rich-codespan', token.text)

    if (token.type == 'del')
      return divCl('rich-del', rest(token))

    if (token.type == 'escape')
      return token.text

    if (token.type == 'html') {
      let el

      el = div()
      el.innerHTML = Purify.sanitize(token.text)
      return el
    }

    if (token.type == 'em')
      return divCl('rich-it', rest(token))

    if (token.type == 'heading')
      return divCl('rich-h rich-h' + (token.depth || 0),
                   rest(token),
                   { 'data-target': target(token.text) })

    if (token.type == 'hr')
      return divCl('rich-hr')

    if (token.type == 'image')
      return img(token.href, token.text, 'rich-img')

    if (token.type == 'link')
      return divCl('rich-a',
                   rest(token),
                   { 'data-run': 'open externally',
                     'data-url': token.href })

    if (token.type == 'list')
      return create(token.ordered ? 'ol' : 'ul',
                    token.items?.map(render),
                    token.ordered ? 'rich-ol' : 'rich-ul',
                    // `marked` keeps an ordered list's own number on the token
                    // (`3. c` lexes with `start: 3`), and its renderer writes
                    // `<ol start="3">` for anything but a list from one. Without
                    // it the sheet's counter starts at 1, so a numbered list
                    // part way down a document read as if it began at the top.
                    // The lexer answers `''` for an unordered list, which is
                    // falsy, so only a real start reaches the attribute.
                    token.start ? { start: String(token.start) } : undefined)

    if (token.type == 'list_item') {
      let box

      // A GFM task item's tick is on the token, not in its text: the lexer
      // sets `task` and `checked`, strips `[x] ` from the item's tokens, and
      // `marked`'s own renderer emits a disabled checkbox before the content.
      // Rendering `tokens` alone dropped the marker entirely, so `- [x] done`
      // and `- [ ] done` both drew as `done` and a finished task could not be
      // told from an unfinished one. The box goes inside the item, before its
      // inline content, so the words stay beside it.
      box = token.task
            ? create('input',
                     [],
                     'rich-task',
                     { type: 'checkbox',
                       disabled: 'disabled',
                       ...(token.checked ? { checked: 'checked' } : {}) })
            : 0
      return create('li', [ box, rest(token) ], 'rich-li')
    }

    if (token.type == 'paragraph')
      return divCl('rich-p', rest(token))

    if (token.type == 'space')
      return divCl('rich-spc')

    if (token.type == 'strong')
      return divCl('rich-b', rest(token))

    if (token.type == 'table') {
      let head, body

      head = create('thead', create('tr', token.header.map(cell)))
      body = create('tbody', token.rows.map(row => create('tr', row.map(cell))))
      return create('table', [ head, body ], 'rich-table')
    }

    if (token.type == 'text') {
      if (token.tokens)
        return rest(token)
      return token.text
    }

    return div(rest(token))
  }
  return []
}

function parse
(md) {
  let lexer

  lexer = new Marked.Lexer()
  return lexer.lex(md)
}

function divW
(md, dir, name) {
  let co, tokens

  tokens = parse(md)

  co = tokens?.map(render)

  return divCl('rich-ww',
               [ Ed.divMl(dir, name, { icon: 'markdown' }),
                 divCl('bred-info-www', divCl('bred-info-ww')),
                 divCl('rich-w bred-scroller', co) ])
}

function renderW
(w, md) {
  let co

  co = parse(md)?.map(render)
  w.innerHTML = ''
  append(w, co)
}

export
function open
(path) {
  Tron.cmd('file.get', [ path ], (err, data) => {
                                   let p, buf, loc

                                   if (err) {
                                     Mess.log('path: ' + path)
                                     Mess.toss('Rich.open: ' + err.message)
                                     return
                                   }

                                   path = data.realpath || path
                                   loc = Loc.make(path)
                                   p = Pane.current()
                                   buf = Buf.add('Rich: ' + loc.filename,
                                                 'Rich',
                                                 divW(data.data, loc.dirname, loc.filename),
                                                 loc.dirname,
                                                 { file: loc.filename })
                                   buf.vars('Rich').path = path
                                   buf.stat = data.stat
                                   buf.modifiedOnDisk = 0
                                   WodeWatch.watch(buf, path)
                                   buf.addMode('view')
                                   p.setBuf(buf)
                                 })
}

export
function init
() {
  let mo

  function edit
  () {
    let p, path

    p = Pane.current()
    path = p.buf.vars('Rich').path
    if (path)
      Pane.openFile(path)
    else
      Mess.yell('Missing path')
  }

  function revert
  () {
    let buf, path

    buf = Pane.current().buf
    path = buf.vars('Rich').path
    if (path == null) {
      Mess.yell('Missing path')
      return
    }
    Tron.cmd('file.get', [ path ], (err, data) => {
                                     if (err) {
                                       Mess.yell('Rich revert: ' + err.message)
                                       return
                                     }
                                     buf.stat = data.stat
                                     buf.modifiedOnDisk = 0
                                     buf.views.forEach(view => {
                                                         let w

                                                         w = view.eleOrReserved?.querySelector('.rich-w')
                                                         if (w)
                                                           renderW(w, data.data)
                                                       })
                                   })
  }

  function viewInit
  (view, spec, cb) { // (view)
    if (cb)
      cb(view)
  }

  function rich
  () {
    let p

    p = Pane.current()
    p.buf.path || Mess.toss('Need a buf path')
    open(p.buf.path)
  }

  mo = Mode.add('Rich', { viewInit,
                          icon: { name: 'markdown' },
                          diskButtons: () => [ button('Revert', '', { 'data-run': 'Revert Buffer' }) ] })

  Cmd.add('rich', () => rich())

  Cmd.add('edit', () => edit(), mo)
  Cmd.add('revert buffer', () => revert(), mo)

  Em.on('e', 'edit', mo)
  Em.on('C-c A-r', 'revert buffer', mo)
}

export
function free
() {
  Cmd.remove('rich')
  Mode.remove('Rich')
}

_internals = { parse, render }
