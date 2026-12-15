import { append, divCl } from './dom.mjs'

import * as Buf from './Buf.mjs'
import * as Cmd from './cmd.mjs'
import * as Css from './css.mjs'
import * as Em from './Em.mjs'
import * as Mode from './mode.mjs'
import * as Pane from './Pane.mjs'
import * as U from './common-util.mjs'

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

// Which command word each needle word lands on, or 0 when they cannot all be
// placed. Words are consumed in order, each against the next word it prefixes,
// so `lisp` lands on the `lisp` of `Common Lisp Mode` rather than on `common`.
// Both the filter and the overlay ask this, so they cannot disagree about which
// word a needle word is matching.
function alignWords
(name, needle) {
  let s, sn, at, hits

  sn = needleWords(needle)
  s = words(name)
  if (sn.length == 0)
    return []
  at = 0
  hits = []
  for (let i = 0; i < sn.length; i++) {
    let found

    found = -1
    while (at < s.length) {
      let word

      word = s[at]
      if (word.startsWith(sn[i])) {
        found = at
        at++
        break
      }
      at++
    }
    if (found < 0)
      return 0
    hits.push(found)
  }
  return hits
}

// A needle matches when its words are found, in order, as the start of the
// command's words. Doing it in order against the next word (rather than each
// needle word against the same position) is what lets `lisp` find
// `Common Lisp Mode`, while `l m` still finds `List Matching Lines`.
export
function matches
(name, needle) {
  return alignWords(name, needle) ? 1 : 0
}

// The needle text laid over the current result's name, so the typed words sit
// above the command words they matched. Each needle word goes over the word it
// actually matched, which for `add to` and `Add Char To Search` is the first and
// third word -- not the first and second, or `to` would be drawn over `char`.
// Returns '' when there is nothing to draw.
export
function overlay
(name, needle) {
  let hits, ns

  ns = needle.trim().split(' ').filter(w => w.length)
  hits = alignWords(name, needle)
  if ((hits == 0) || (ns.length == 0))
    return ''
  return name.split(' ').map((word, i) => {
                               let at, want

                               at = hits.indexOf(i)
                               if (at < 0)
                                 return ' '.repeat(word.length + 1)
                               want = U.capitalize(ns[at])
                               // a word that is exactly the needle word still
                               // needs the gap to the next word
                               return want + ' '.repeat(Math.max(1, word.length - want.length + 1))
                             }).join('')
}

// The list as shown: leading matches before later ones, alphabetical inside
// each, with recent commands floated up. `hist` is newest first, and a recent
// command only moves within its own rank group, so using `Common Lisp Mode` does
// not lift it above a command that a needle actually starts.
export
function order
(names, needle, hist) {
  let all, recent

  function rankOf
  (name) {
    return rank(name, needle)
  }

  // Move a recent command up, but no further than the start of its own rank
  // group, so it cannot pass a command whose leading words the needle matches.
  function promote
  (name) {
    let i, at, r

    i = all.indexOf(name)
    if (i < 0)
      return
    r = rankOf(name)
    at = i
    while ((at > 0) && (rankOf(all[at - 1]) == r))
      at--
    all.splice(at, 0, all.splice(i, 1)[0])
  }

  all = names.slice()
  all.sort((a, b) => {
             let ra, rb

             ra = rankOf(a)
             rb = rankOf(b)
             if (ra == rb) {
               if (a == b)
                 return 0
               return a < b ? -1 : 1
             }
             return ra - rb
           })
  recent = (hist || []).slice().reverse()
  recent.forEach(hi => promote(hi))
  return all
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

    all = Cmd.getAll(callerBuf)
    if (needle.length)
      all = all.filter(cmd => matches(cmd.name, needle))
    all = order(all.map(co => co.name), needle, Cmd.hist.items)

    w.innerHTML = ''

    needles = needle
    // Draw the typed words over the words of the first result that they matched.
    if (needle.length && all.length && all[0].length)
      needles = overlay(all[0], needle) || needle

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
  () {
    let p, w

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

    if (we?.e?.key == undefined)
      return
    p = Pane.current()
    w = p.view.ele.querySelector('.execute-w')
    if (Css.has(w, 'execute-w')) {
      needle += we.e.key
      refresh(w)
    }
  }

  // Step the highlight to the next or previous command result. The list's first
  // child is the needle line, not a result, so a step that would leave the
  // results must not move: Enter reads `dataset.name` off the highlighted line,
  // and the needle line has none, so C-p on the first result used to highlight
  // it and then run nothing.
  function move
  (dir) {
    let p, w, current

    p = Pane.current()
    w = p.view.ele.querySelector('.execute-w')
    current = w.querySelector('.execute-cmd-current')
    if (current) {
      let el

      el = (dir == 'next') ? current.nextElementSibling : current.previousElementSibling
      while (el && (Css.has(el, 'execute-cmd') == 0))
        el = (dir == 'next') ? el.nextElementSibling : el.previousElementSibling
      if (el) {
        Css.remove(current, 'execute-cmd-current')
        Css.add(el, 'execute-cmd-current')
      }
    }
  }

  function next
  () {
    move('next')
  }

  function previous
  () {
    move('previous')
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
  // `we` is the event that named the row: `Em.originalHandle` passes it to
  // every `data-run` command, and dropping it made a click on any result but
  // the highlighted one run the highlighted one instead.
  Cmd.add('select', (u, we) => select(u, we), mo)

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
