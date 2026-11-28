import { append, divCl } from './dom.mjs'

import * as Buf from './Buf.mjs'
import * as Cmd from './cmd.mjs'
import * as Css from './css.mjs'
import * as Em from './Em.mjs'
import * as Mode from './mode.mjs'
import * as Pane from './Pane.mjs'
import * as U from './common-util.mjs'
import { d } from './mess.mjs'

export
function divW
() {
  return divCl('execute-ww', divCl('execute-w', ''))
}

// Words of a command name, lowercased, for matching a needle against them.
function words
(name) {
  return name.toLowerCase().split(' ')
}

function needleWords
(needle) {
  return needle.trim().toLowerCase().split(' ').filter(w => w.length)
}

// A needle matches when its words are found, in order, as the start of the
// command's words. Doing it in order against the next word (rather than each
// needle word against the same position) is what lets `lisp` find
// `Common Lisp Mode`, while `l m` still finds `List Matching Lines`.
export
function matches
(name, needle) {
  let s, sn, at

  sn = needleWords(needle)
  if (sn.length == 0)
    return 1
  s = words(name)
  at = 0
  for (let i = 0; i < sn.length; i++) {
    let found

    found = 0
    while (at < s.length) {
      let word

      word = s[at]
      at++
      // prefix only: the needle word has to start the command word
      if (word.startsWith(sn[i])) {
        found = 1
        break
      }
    }
    if (found == 0)
      return 0
  }
  return 1
}

// 0 when the needle words match the first words of the name, so an exact
// leading match sorts ahead of one found further into the name. `lisp` matching
// `Common Lisp Mode` is a 1, and comes after a command that starts with `Lisp`.
export
function rank
(name, needle) {
  let s, sn

  sn = needleWords(needle)
  if (sn.length == 0)
    return 0
  s = words(name)
  for (let i = 0; i < sn.length; i++)
    if ((s[i] == undefined) || (s[i].startsWith(sn[i]) == 0))
      return 1
  return 0
}

export
function init
() {
  let mo, needle, callerBuf

  function refresh
  (w) {
    let all, needles

    //d('needle: ' + needle)
    //d(callerBuf)

    all = Cmd.getAll(callerBuf)
    if (needle.length)
      all = all.filter(cmd => matches(cmd.name, needle))
    all = all.map(co => co.name)
    // An exact leading match sorts ahead of one found later in the name, so
    // typing `lisp` puts `Lisp Mode` before `Common Lisp Mode`.
    all.sort((a, b) => {
               let ra, rb

               ra = rank(a, needle)
               rb = rank(b, needle)
               if (ra == rb) {
                 if (a == b)
                   return 0
                 return a < b ? -1 : 1
               }
               return ra - rb
             })
    Cmd.hist.items.slice().reverse().forEach(hi => {
                                               let i

                                               i = all.indexOf(hi)
                                               if (i >= 0)
                                                 all.unshift(all.splice(i, 1)[0])
                                             })
    //all.forEach(co => d(co.name))

    w.innerHTML = ''

    needles = needle
    // The overlay lines the typed words up with the words of the first result,
    // so it only makes sense when that result starts with them. A match found
    // further into the name would paint over the wrong word.
    if (needle.length && all.length && all[0].length && (rank(all[0], needle) == 0)) {
      let ns

      // eg if first is "list matching lines"
      // "l m l" =>     "l    m        l    "
      ns = needle.trim().split(' ')
      //d(all[0])
      needles = all[0].split(' ').map((word, i) => {
                                        //d({word})
                                        if (ns[i])
                                          return U.capitalize(ns[i]) + ' '.repeat(word.length - ns[i].length + 1 /* for space between */)
                                        return ''
                                      })
      //d(needles)
      needles = needles.join('')
    }

    append(w,
           [ divCl('execute-needle', needles),
             ...all.map((name, i) => divCl('execute-cmd'
                                           + (i == 0 ? ' execute-cmd-current' : ''),
                                           name,
                                           { 'data-name': name,
                                             'data-run': 'select' })) ])
  }

  function viewInit
  (view, spec, cb) { // (view)
    let w

    w = view.ele.querySelector('.execute-w')
    w.innerHTML = ''
    needle = ''
    refresh(w)

    if (cb)
      cb(view)
  }

  function delPrev
  (u, we) {
    let p, w

    0 && d('delPrev ' + we.e.key)
    p = Pane.current()
    w = p.view.ele.querySelector('.execute-w')
    if (Css.has(w, 'execute-w')) {
      needle = needle.slice(0, needle.length - 1)
      refresh(w)
    }
  }

  function selfIns
  (u, we) {
    let p, w

    //d('adding ' + we.e.key)
    p = Pane.current()
    w = p.view.ele.querySelector('.execute-w')
    if (Css.has(w, 'execute-w')) {
      needle += we.e.key
      refresh(w)
    }
  }

  function next
  () {
    let p, w, current

    p = Pane.current()
    w = p.view.ele.querySelector('.execute-w')
    current = w.querySelector('.execute-cmd-current')
    if (current?.nextElementSibling) {
      Css.remove(current, 'execute-cmd-current')
      Css.add(current?.nextElementSibling, 'execute-cmd-current')
    }
  }

  function previous
  () {
    let p, w, current

    p = Pane.current()
    w = p.view.ele.querySelector('.execute-w')
    current = w.querySelector('.execute-cmd-current')
    if (current?.previousElementSibling) {
      Css.remove(current, 'execute-cmd-current')
      Css.add(current?.previousElementSibling, 'execute-cmd-current')
    }
  }

  function select
  (u, we) {
    let p, w, cb

    p = Pane.current()
    cb = p.buf.vars('execute').cb
    if (we?.e && (we.e.button == 0)) {
      let name

      name = we.e.target.dataset.name
      p.setBuf(callerBuf, {}, () => {
                                if (cb)
                                  cb(name, callerBuf)
                              })
      return
    }

    w = p.view.ele.querySelector('.execute-w')
    if (Css.has(w, 'execute-w')) {
      let current

      current = w.querySelector('.execute-cmd-current')
      if (current)
        p.setBuf(callerBuf, {}, () => {
                                  if (cb)
                                    cb(current.dataset.name, callerBuf)
                                })
    }
  }

  needle = ''

  mo = Mode.add('Execute', { viewInit })

  Cmd.add('execute', u => {
                       let p, buf

                       p = Pane.current1()
                       callerBuf = p?.buf
                       buf = Buf.make({ name: 'Execute',
                                        modeKey: 'execute',
                                        content: divW(),
                                        dir: p.dir })
                       buf.vars('execute').cb = (name, b) => Cmd.exec(name, b, u)
                       p.focus()
                       p.setBuf(buf)
                     })

  Cmd.add('next line', () => next(), mo)
  Cmd.add('previous line', () => previous(), mo)
  Cmd.add('select', () => select(), mo)

  Cmd.add('self insert', selfIns, mo)
  Cmd.add('delete previous char', delPrev, mo)

  Em.on('Enter', 'select', mo)
  Em.on('Backspace', 'delete previous char', mo)
  for (let code = 32; code <= 126; code++)
    Em.on(String.fromCharCode(code), 'self insert', mo)

  Em.on('C-n', 'next line', mo)
  Em.on('C-p', 'previous line', mo)

  Em.on('C-g', 'bury', mo)
  Em.on('Escape', 'bury', mo)

  Em.on('A-x', 'execute')
}
