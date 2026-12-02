import { append, divCl } from '../../js/dom.mjs'

import * as Buf from '../../js/Buf.mjs'
import * as Cmd from '../../js/cmd.mjs'
import * as Css from '../../js/css.mjs'
import * as Ed from '../../js/ed.mjs'
import * as Em from '../../js/Em.mjs'
import * as Loc from '../../js/loc.mjs'
import * as Mess from '../../js/mess.mjs'
import * as Mode from '../../js/mode.mjs'
import * as Pane from '../../js/Pane.mjs'
import * as Scroll from '../../js/scroll.mjs'
import * as Tron from '../../js/tron.mjs'
import { d } from '../../js/mess.mjs'

let encoder

// The bytes a `file.get` reply holds. `open` asks for the raw read, so the reply
// is a Uint8Array (or its ArrayBuffer) and is used as it is: re-encoding a byte
// array stringifies it. A main that answers text is still UTF-8, and no reply is
// no bytes.
export
function toU8s
(data) {
  if (data instanceof Uint8Array)
    return data
  if (data instanceof ArrayBuffer)
    return new Uint8Array(data)
  encoder = encoder || new TextEncoder()
  return encoder.encode(data == undefined ? '' : String(data))
}

function asc
(u8) {
  if (u8 == 32) // space
    return '\u00A0' // &nbsp;
  if ((u8 >= 33) // !
      && (u8 <= 126)) // ~
    return String.fromCharCode(u8)
  return '.'
}

function hex
(u4) {
  if (u4 < 0)
    return ''
  if (u4 > 16)
    return ''
  if (u4 >= 10)
    return String.fromCharCode('A'.charCodeAt(0) + (u4 - 10))
  return String.fromCharCode('0'.charCodeAt(0) + u4)
}

function u8Hex
(u8) {
  return hex(u8 >> 4) + hex(u8 & 0b1111)
}

function appendLine
(frag, u8s, index, current) {
  let ascii, hexs, addr, end, curLine, i

  0 && d('appendLine ' + index)

  addr = 16 * index

  ascii = []
  hexs = []
  end = Math.min(addr + 16, u8s.byteLength)
  hexs.push(divCl('hex-addr hex-addr-h',
                  addr.toString(16).padStart(8, '0')))
  for (i = addr; i < end; i++) {
    let cur

    cur = (i == current ? ' hex-cur' : '')
    if (cur)
      curLine = 1
    ascii.push(divCl('hex-a' + cur,
                     asc(u8s[i]),
                     { 'data-run': 'select char' }))
    hexs.push(divCl('hex-u8 hex-col-' + (i % 16) + cur,
                    u8Hex(u8s[i]),
                    { 'data-addr': i,
                      'data-run': 'select byte' }))
  }

  if (u8s.byteLength - addr < 16)
    for (; i < addr + 16; i++) {
      ascii.push(divCl('hex-a hex-a-h hex-u8-fill', '_'))
      hexs.push(divCl('hex-u8 hex-u8-fill hex-col-' + (i % 16),
                      '00'))
    }

  append(frag, divCl('hex-line' + (curLine ? ' hex-cur' : ''),
                     [ divCl('hex-hexs', hexs),
                       divCl('hex-ascii', ascii) ],
                     { 'data-addr': addr }))
}

function divW
(dir, name, lineCount) {
  let addr, hascii, hhexs

  addr = 0
  hascii = []
  hhexs = []
  hhexs.push(divCl('hex-addr hex-addr-h hidden',
                   addr.toString(16).padStart(8, '0')))
  for (let i = 0; i < 16; i++) {
    hascii.push(divCl('hex-a hex-a-h',
                      hex(i)))
    hhexs.push(divCl('hex-u8 hex-u8-h hex-col-' + (i % 16),
                     hex(i).repeat(2)))
  }
  return divCl('hex-ww',
               [ Ed.divMl(dir, name, { icon: 'binary' }),
                 divCl('hex-w',
                       [ divCl('hex-main',
                               [ divCl('hex-main-h',
                                       [ divCl('hex-hexs', hhexs),
                                         divCl('hex-ascii', hascii) ]),
                                 divCl('hex-main-body',
                                       [ divCl('bred-gap', [], { style: 'height: calc(0 * var(--line-height));' }),
                                         divCl('bred-gap', [], { style: 'height: calc(' + lineCount + ' * var(--line-height));' }) ]) ]) ]) ])
}

export
function open
(path) {
  Tron.cmd('file.get', [ path, 1 ], (err, data) => {
                                      let p, buf, loc, u8s, lineCount

                                      if (err) {
                                        Mess.log('path: ' + path)
                                        Mess.toss('Hex.open: ' + err.message)
                                        return
                                      }

                                      path = data.realpath || path
                                      loc = Loc.make(path)
                                      p = Pane.current()
                                      u8s = toU8s(data.data)
                                      lineCount = Math.floor(u8s.byteLength / 16) + ((u8s.byteLength % 16) ? 1 : 0)
                                      buf = Buf.add('Hex: ' + loc.filename,
                                                    'Hex',
                                                    divW(loc.dirname, loc.filename, lineCount),
                                                    loc.dirname,
                                                    { file: loc.filename,
                                                      vars: { hex: { u8s,
                                                                     lineCount } } })
                                      buf.stat = data.stat
                                      buf.vars('Hex').path = path
                                      p.setBuf(buf)
                                    })
}

export
function init
() {
  let mo

  function currentLine
  (surf) {
    if (surf)
      surf = surf
    else {
      let p

      p = Pane.current()
      surf = p.view.ele.querySelector('.hex-main-body')
    }
    return surf?.querySelector('.hex-line.hex-cur')
  }

  function lineFirst
  (surf) {
    return surf?.querySelector('.hex-line')
  }

  function lineLast
  (surf) {
    let lines

    lines = surf?.querySelectorAll('.hex-line')
    if (lines)
      return lines[lines.length - 1]
  }

  function select
  (u, we, char) {
    if (we?.e && (we.e.button == 0)) {
      let line, u8s, u8, i, other

      line = currentLine()
      Css.remove(line, 'hex-cur')
      u8s = line?.querySelectorAll('.hex-cur')
      u8s?.forEach(el => Css.remove(el, 'hex-cur'))

      u8 = we.e.target
      Css.add(u8, 'hex-cur')
      line = u8.parentNode.parentNode
      Css.add(line, 'hex-cur')
      i = char ? 0 : -1 // for address el
      while ((u8 = u8?.previousElementSibling))
        i++
      if (char)
        other = line.firstElementChild
      else
        other = line.firstElementChild.nextElementSibling
      u8 = other?.children[char ? i + 1 : i]
      Css.add(u8, 'hex-cur')
    }
  }

  function insert
  (u, we) {
    let char, p, line, u8es

    if ([ 'Alt', 'Control', 'CapsLock', 'Shift' ].includes(we.key))
      return

    char = Ed.charForInsert(we)

    p = Pane.current()
    u = u || 1
    line = currentLine()
    u8es = line?.querySelectorAll('.hex-cur') || Mess.toss('Missing u8')
    if (u8es) {
      let addr, u8s

      u8es[0].innerText = u8Hex(char.charCodeAt(0))
      u8es[1].innerText = char
      u8s = p.view.buf.vars('hex').u8s || Mess.toss('missing u8s')
      addr = u8es[0].dataset.addr
      u8s[addr] = char.charCodeAt(0)
      forward(1)
    }
  }

  function forward
  (n) {
    let line, u8s

    n = n || 0
    line = currentLine()
    u8s = line?.querySelectorAll('.hex-cur')
    if (u8s?.length)
      if ((n < 0) && Css.has(u8s[0], 'hex-col-0')) {
        lineNext(-1) && lineEnd()
        return
      }
      else if ((n >= 0) && Css.has(u8s[0], 'hex-col-15')) {
        lineNext() && lineStart()
        return
      }
    u8s?.forEach(u8 => {
                   let next

                   next = u8.nextElementSibling
                   if (n < 0) {
                     next = u8.previousElementSibling
                     if (Css.has(next, 'hex-addr'))
                       next = 0
                   }
                   if (next) {
                     Css.remove(u8, 'hex-cur')
                     Css.add(next, 'hex-cur')
                   }
                 })
  }

  function bufStart
  () {
    let p, line, u8s, u8

    line = currentLine()
    Css.remove(line, 'hex-cur')
    u8s = line?.querySelectorAll('.hex-cur')
    u8s?.forEach(el => Css.remove(el, 'hex-cur'))

    p = Pane.current()
    u8 = p.view.ele.querySelector('.hex-main-body > .hex-line > .hex-hexs > .hex-u8')
    Css.add(u8, 'hex-cur')
    Css.add(u8?.parentNode?.parentNode, 'hex-cur')
    u8 = p.view.ele.querySelector('.hex-main-body > .hex-line > .hex-ascii > .hex-a')
    Css.add(u8, 'hex-cur')
  }

  function bufEnd
  () {
    let p, line, u8s, u8

    line = currentLine()
    Css.remove(line, 'hex-cur')
    u8s = line?.querySelectorAll('.hex-cur')
    u8s?.forEach(el => Css.remove(el, 'hex-cur'))

    p = Pane.current()
    u8s = p.view.ele.querySelectorAll('.hex-main-body > :nth-last-child(2) > .hex-hexs > :not(.hex-u8-fill)')
    u8 = u8s && u8s[u8s.length - 1]
    Css.add(u8, 'hex-cur')
    Css.add(u8?.parentNode?.parentNode, 'hex-cur')
    u8s = p.view.ele.querySelectorAll('.hex-main-body > :nth-last-child(2) > .hex-ascii > :not(.hex-u8-fill)')
    u8 = u8s && u8s[u8s.length - 1]
    Css.add(u8, 'hex-cur')
  }

  function lineNext
  (n) {
    let line, next

    line = currentLine()

    if (n < 0)
      next = line.previousElementSibling
    else
      next = line.nextElementSibling

    if (next && Css.has(next, 'hex-line')) {
      let i, u8s

      u8s = line?.querySelectorAll('.hex-cur')
      i = 0
      if (u8s?.length) {
        let u8

        u8 = u8s[0]
        while ((u8 = u8?.previousElementSibling))
          i++
      }
      Css.remove(line, 'hex-cur')
      u8s?.forEach(u8 => Css.remove(u8, 'hex-cur'))

      Css.add(next, 'hex-cur')
      if (i < 1)
        i = 1
      Css.add(next.firstElementChild?.children[i], 'hex-cur')
      Css.add(next.firstElementChild?.nextElementSibling?.children[i - 1], 'hex-cur')
      return 1
    }

    return 0
  }

  function lineNextOrEnd
  (n) {
    if (lineNext(n))
      return

    if (n < 0)
      lineStart()
    else
      lineEnd()
  }

  function lineStart
  () {
    let line, u8s

    line = currentLine()
    u8s = line?.querySelectorAll('.hex-cur') || Mess.toss('Missing u8')
    u8s?.forEach(u8 => {
                   let first

                   if (Css.has(u8, 'hex-a'))
                     first = u8.parentNode.firstElementChild
                   else
                     first = u8.parentNode.firstElementChild.nextElementSibling
                   if (first) {
                     Css.remove(u8, 'hex-cur')
                     Css.add(first, 'hex-cur')
                   }
                 })
  }

  function lineEnd
  () {
    let line, u8s

    line = currentLine()
    u8s = line?.querySelectorAll('.hex-cur') || Mess.toss('Missing u8')
    u8s?.forEach(u8 => {
                   let last

                   last = u8.parentNode.lastElementChild
                   if (last) {
                     Css.remove(u8, 'hex-cur')
                     Css.add(last, 'hex-cur')
                   }
                 })
  }

  function edit
  () {
    let p, path

    p = Pane.current()
    path = p.buf.vars('Hex').path
    if (path)
      Pane.openFile(path)
    else
      Mess.yell('Missing path')
  }

  function vsave
  (view, cb) {
    if (view.buf.path) {
      let u8s

      Css.disable(view.ele)
      u8s = view.buf.vars('hex').u8s || Mess.toss('missing u8s')
      // The buffer holds the file's bytes, so save bytes. Decoding to text and
      // letting the saver encode it again turned every byte that is not UTF-8
      // into U+FFFD, so opening a binary file and saving it changed it.
      Tron.cmd('file.save', [ Loc.make(view.buf.path).expand(), u8s ], (err, data) => {
                                                                         Css.enable(view.ele)
                                                                         if (err) {
                                                                           if (cb)
                                                                             cb(err)
                                                                           else
                                                                             Mess.yell(err.message)
                                                                           return
                                                                         }
                                                                         view.buf.modified = 0
                                                                         view.buf.modifiedOnDisk = 0
                                                                         view.buf.stat = data.stat
                                                                         Ed.setIcon(view.buf, '.edMl-mod', 'blank')
                                                                         if (cb)
                                                                           cb()
                                                                         else
                                                                           Mess.say('Saved')
                                                                       })
    }
    else if (cb)
      cb(new Error('Buf needs path'))
    else
      Mess.toss('Buf needs path')
  }

  function save
  () {
    Ed.cmdSave(vsave, err => {
                        if (err)
                          Mess.yell(err.message)
                      })
  }

  function redraw
  (view) {
    let lineCount, line, u8s, first, last, addr, surf, scroll

    surf = view.ele.querySelector('.hex-main-body')
    lineCount = view.buf.vars('hex').lineCount
    u8s = view.buf.vars('hex').u8s
    line = currentLine(surf)
    scroll = view.buf.vars('hex').scroll
    scroll.updateItemCount(lineCount)
    scroll.render()
    u8s = line?.querySelectorAll('.hex-cur')
    addr = u8s?.length && u8s[0].dataset.addr
    first = lineFirst(surf)
    last = lineLast(surf)
    if (addr && first && last
        && ((addr < first.dataset.addr) || (addr > last.dataset.addr))) {
      let mid

      Css.remove(line, 'hex-cur')
      u8s.forEach(u8 => Css.remove(u8, 'hex-cur'))

      addr = parseInt(first.dataset.addr)
      addr += (parseInt(last.dataset.addr) - parseInt(first.dataset.addr)) / 2
      addr = addr - (addr %= 16)
      mid = surf.querySelector('.hex-line[data-addr="' + addr + '"]')
      mid = mid || first
      Css.add(mid, 'hex-cur')
      Css.add(mid.firstElementChild?.children[1], 'hex-cur')
      Css.add(mid.firstElementChild?.nextElementSibling.children[0], 'hex-cur')
    }
  }

  function viewInit
  (view, spec, cb) { // (view)
    let surf, lineCount, u8s, scroll

    lineCount = view.buf.vars('hex').lineCount
    u8s = view.buf.vars('hex').u8s

    surf = view.ele.querySelector('.hex-main-body')

    scroll = Scroll.make(surf, { itemCount: lineCount })
    scroll.renderItem = (el, i) => appendLine(el, u8s, i, 0)
    view.buf.vars('hex').scroll = scroll
    scroll.onScroll = () => redraw(view)
    scroll.render()

    if (cb)
      cb(view)
  }

  function cmdHex
  () {
    let p

    p = Pane.current()
    p.buf.path || Mess.toss('Need a buf path')
    open(p.buf.path)
  }

  mo = Mode.add('Hex', { viewInit,
                         icon: { name: 'binary' } })

  Cmd.add('hex', () => cmdHex())

  Cmd.add('edit', () => edit(), mo)
  Cmd.add('save', () => save(), mo)
  Cmd.add('select byte', select, mo)
  Cmd.add('select char', (u, we) => select(u, we, 1), mo)
  Cmd.add('self insert', insert, mo)
  Cmd.add('forward character', forward, mo)
  Cmd.add('backward character', () => forward(-1), mo)
  Cmd.add('buffer start', () => bufStart(), mo)
  Cmd.add('buffer end', () => bufEnd(), mo)
  Cmd.add('line start', () => lineStart(), mo)
  Cmd.add('line end', () => lineEnd(), mo)
  Cmd.add('next line', () => lineNextOrEnd(), mo)
  Cmd.add('previous line', () => lineNext(-1), mo)

  Em.on('C-c C-c', 'edit', mo)
  Em.on('C-x C-s', 'save', mo)
  for (let int = 32; int <= 127; int++)
    Em.on(String.fromCharCode(int), 'self insert', mo)
}

export
function free
() {
  // A command added without a mode outlives Mode.remove, so it is removed by
  // name; the ones added on the mode go with it.
  Cmd.remove('hex')
  Mode.remove('Hex')
}
