import { append, button, divCl, img, span } from './dom.mjs'

import * as Area from './Area.mjs'
import * as Buf from './Buf.mjs'
import * as Cmd from './cmd.mjs'
import * as Css from './css.mjs'
import * as Ed from './ed.mjs'
import * as Em from './Em.mjs'
import * as Icon from './icon.mjs'
import * as Mess from './mess.mjs'
import * as Mode from './mode.mjs'
import * as Pane from './Pane.mjs'
import * as Tab from './tab.mjs'
import * as Win from './win.mjs'

import * as PromptFile from './prompt-file.mjs'

let $callerView, ynEm, ynCb, chooseEm, chooseCb, open

export
function callerView
() {
  return $callerView
}

export
function yn
(content,
 spec, // { icon, under, nest }
 cb) { // (yes)
  spec = spec || {}
  ynCb = cb
  if (spec.nest) {
    nestYn(content, spec, cb)
    return
  }
  demand(ynEm,
         [ divCl('float-ww',
                 divCl('float-w',
                       [ divCl('float-h',
                               [ divCl('float-icon' + (spec.icon ? '' : ' retracted'),
                                       img(Icon.path(spec.icon || 'blank'),
                                           Icon.alt(spec.icon),
                                           'filter-clr-nb3')),
                                 divCl('float-text', content),
                                 button([ span('y', 'key'), 'es' ], '', { 'data-run': 'yes' }),
                                 button([ span('n', 'key'), 'o' ], '', { 'data-run': 'no' }),
                                 button([ span('c', 'key'), 'ancel' ], '', { 'data-run': 'close demand' }) ]),
                         spec.under ])),
           divCl('float-shade') ])
}

// A choice is a plain string, or { name, enable, value } to allow greying out
// and to report a value other than the displayed text. Name may be nodes.
function choiceEl
(choice) {
  let attrs, enable, name, value

  enable = 1
  name = choice
  value = choice
  if (choice?.name) {
    name = choice.name
    enable = Object.hasOwn(choice, 'enable') ? choice.enable : 1
    value = Object.hasOwn(choice, 'value') ? choice.value : name
  }
  attrs = {}
  if (enable) {
    attrs['data-run'] = 'choose'
    if (typeof value == 'string')
      attrs['data-choice'] = value
  }
  return divCl('float-choice' + (enable ? '' : ' disabled'), name, attrs)
}

export
function choose
(content,
 choices,
 spec, // { icon, under }
 cb) { // (choice)
  let list

  spec = spec || {}
  chooseCb = cb
  list = divCl('float-choices',
               choices?.map(choice => choiceEl(choice)))
  demand(chooseEm,
         [ divCl('float-ww',
                 divCl('float-w',
                       [ divCl('float-h',
                               [ divCl('float-icon' + (spec.icon ? '' : ' retracted'),
                                       img(Icon.path(spec.icon || 'blank'),
                                           Icon.alt(spec.icon),
                                           'filter-clr-nb3')),
                                 divCl('float-text', content),
                                 button([ span('c', 'key'), 'ancel' ], '', { 'data-run': 'close choice' }) ]),
                         list,
                         spec.under ])),
           divCl('float-shade') ])
}

export
function demand
(em, co) {
  let p, area

  Ed.cancelActiveSearch()
  p = Pane.current()
  $callerView = p.view
  Area.getByName(p.win, 'bred-float')?.close()
  area = Area.add(p.win, 'bred-float')
  if (em)
    Em.replace(() => [ em ])
  append(area.el, co)
  area.show()
  return
}

export
function demandBuf
(w, spec) {
  let win, p, b, area, ml

  spec = spec || {}
  win = Win.current()
  Area.getByName(win, 'bred-float')?.close()
  area = Area.add(win, 'bred-float')
  Tab.add(area, { singleFrame: 1 })

  p = Pane.current()
  ml = w.querySelector('.edMl')
  if (ml)
    ml.innerText = 'Query replace'
  b = Buf.make({ name: 'QR',
                 modeKey: 'qr',
                 content: w,
                 dir: p.dir,
                 placeholder: spec.placeholder })
  b.vars('ed').fillParent = 0
  b.opts.set('core.autocomplete.enabled', 0)
  b.opts.set('core.brackets.close.enabled', 0)
  b.opts.set('core.folding.enabled', 0)
  b.opts.set('core.line.numbers.show', 0)
  b.opts.set('core.lint.enabled', 0)
  b.opts.set('minimap.enabled', 0)
  b.icon = 'prompt'
  area.tab.frame.pane.setBuf(b,
                             {},
                             () => {
                               area.show()
                               area.tab.frame.pane.focus()
                             })
  return p
}

export
function close
() {
  let win, p, b, vars

  p = Pane.current()
  b = p?.buf
  if (b?.vars('prompt')?.parent)
    b = b.vars('prompt').parent
  vars = b?.vars('prompt')
  if (vars?.nest && nestedActive(b)) {
    retractNest(b)
    clearSuggest(b, vars)
    p?.focus()
    return
  }

  win = Win.current()
  Area.hide(win, 'bred-float')
  Em.replace()
  Area.show(win, 'bred-main')
}

function ensurePromptBuf
(parent, co, placeholder) {
  let vars, buf

  vars = parent.vars('prompt')
  if (vars.nest?.promptBuf) {
    let seen

    // The prompt buffer is reused, so each prompt gets its own placeholder
    // (the last history item) and the suggestion list starts empty.
    vars.nest.promptBuf.placeholder = placeholder
    seen = 0
    parent.views.forEach(view => {
                           if (view.ele.querySelector('.bred-prompt-ask-nest-w'))
                             return
                           view.ele.prepend(divCl('bred-prompt-ask-nest-w retracted',
                                                  [ divCl('bred-nested-pane-w',
                                                          [],
                                                          { 'data-bred-nested-buf-id': vars.nest.promptBuf.id }) ]))
                           seen = 1
                         })
    if (seen)
      parent.nest(vars.nest.promptBuf)
    return vars
  }

  buf = Buf.make({ name: 'Nested Prompt',
                   modeKey: 'nested prompt',
                   content: Ed.divW(parent.dir,
                                    0,
                                    { ml: divCl('ml edMl', co),
                                      extraCo: divCl('bred-prompt-under') }),
                   dir: parent.dir,
                   placeholder })
  buf.vars('ed').fillParent = 0
  buf.opts.set('blankLines.enabled', 0)
  buf.opts.set('core.autocomplete.enabled', 0)
  buf.opts.set('core.brackets.close.enabled', 0)
  buf.opts.set('core.folding.enabled', 0)
  buf.opts.set('core.highlight.activeLine.enabled', 0)
  buf.opts.set('core.head.enabled', 0)
  buf.opts.set('core.line.numbers.show', 0)
  buf.opts.set('core.lint.enabled', 0)
  buf.opts.set('minimap.enabled', 0)
  buf.opts.set('ruler.enabled', 0)
  buf.icon = 'prompt'
  buf.vars('prompt').parent = parent

  parent.views.forEach(view => {
                         if (view.ele.querySelector('.bred-prompt-ask-nest-w'))
                           return
                         view.ele.prepend(divCl('bred-prompt-ask-nest-w retracted',
                                                [ divCl('bred-nested-pane-w',
                                                        [],
                                                        { 'data-bred-nested-buf-id': buf.id }) ]))
                       })

  parent.nest(buf)

  vars.nest = { promptBuf: buf }
  return vars
}

// expand/reuse the nested prompt container in each parent view, update its
// label, and focus it
function showNest
(p, parent, vars, text, icon) {
  let shown

  parent.views.forEach(view => {
                         let container

                         container = view.ele.querySelector('.bred-prompt-ask-nest-w')
                         if (container) {
                           let nestedView

                           Css.expand(container)
                           nestedView = view.nestedViews?.find(nv => nv.buf == vars.nest.promptBuf)
                           if (nestedView?.ele) {
                             let mlIcon, mlText

                             mlText = nestedView.ele.querySelector('.bred-prompt-ask-nest-ml-text')
                             if (mlText)
                               mlText.innerText = text || ''
                             mlIcon = nestedView.ele.querySelector('.bred-prompt-ask-nest-ml-icon')
                             if (mlIcon)
                               if (icon) {
                                 mlIcon.src = Icon.path(icon)
                                 mlIcon.alt = Icon.alt(icon)
                                 Css.expand(mlIcon)
                               }
                               else
                                 Css.retract(mlIcon)
                           }
                           if ((view == p.view) && nestedView?.ele) {
                             shown = nestedView
                             p.focusViewAt(nestedView.ele)
                           }
                         }
                       })
  return shown
}

function retractNest
(parent) {
  parent.views.forEach(view => {
                         let container

                         container = view.ele.querySelector('.bred-prompt-ask-nest-w')
                         if (container) {
                           let nestedPane

                           Css.retract(container)
                           nestedPane = container.querySelector('.pane.bred-nested.current')
                           if (nestedPane)
                             Css.remove(nestedPane, 'current')
                         }
                       })
}

function nestedActive
(parent) {
  return parent.views.some(view => {
                             let w

                             w = view.ele?.querySelector('.bred-prompt-ask-nest-w')
                             return w && (Css.has(w, 'retracted') == 0)
                           })
}

function clearSuggest
(parent, vars) {
  if (vars.nest?.onChange) {
    vars.nest.promptBuf.off('change', vars.nest.onChange)
    vars.nest.onChange = 0
  }
  parent.views.forEach(view => {
                         let under

                         under = view.ele.querySelector('.bred-prompt-under')
                         if (under)
                           under.innerHTML = ''
                       })
}

// A nested prompt's editor is made after an async peer read, so the view exists
// before there is anything to type in. onReady is where a caller fills the
// prompt -- Shell Command on File appends the file path and moves to the start
// of it -- so it has to wait: run early, the append finds no editor and is
// dropped, and a command aimed through View.current() reaches a view whose
// `ed` is undefined (wode-bep's vgetBep threw on exactly that).
function whenEd
(view, cb) {
  if (view?.ed)
    cb()
  else if (view?.ele)
    setTimeout(() => whenEd(view, cb), 10)
}

// The highlighted suggestion, set by next/previous suggestion, is what Enter
// opens. An untouched list leaves the typed text in charge.
function pickedSuggestion
(p) {
  let under, sug0

  under = p.view.ele.querySelector('.bred-prompt-under')
  sug0 = under?.querySelector('.bred-prompt-sug0')
  return sug0?.dataset.href
}

// The list a prompt shows under its line. The float appends `spec.under` below
// the row, the confirm below its buttons, and the nested ask -- which has no
// row of its own -- puts it in the prompt buffer's `.bred-prompt-under`.
//
// It may be a node or a function returning a fresh one per view, like the
// confirm's: the prompt buffer has a view in each of the parent's, and one node
// cannot be in two panes at once.
function fillUnder
(promptBuf,
 spec) {
  promptBuf.views.forEach(view => {
                            let under

                            under = view.ele?.querySelector('.bred-prompt-under')
                            if (under == undefined)
                              return
                            under.innerHTML = ''
                            if (spec.under)
                              append(under,
                                     (typeof spec.under == 'function') ? spec.under() : spec.under)
                          })
}

// a yes/no confirm shown as a row inside the pane (no text entry) instead of
// a float; the parent buf gets a minor mode so y/n/c work from the keyboard
//
// `spec.under` is appended below the row, the way the float prompt appends it
// (`demand`/`ask`), so a confirm that has something to show -- the mounts grid
// the session dialog asks about -- can nest without losing it. Ignoring it left
// that dialog the one prompt with an `under` list that could not nest.
//
// It may be a node or a function returning a fresh one per view: the parent can
// have several views, and one node cannot be in two panes at once.
function nestYn
(content,
 spec,
 cb) {
  let p, parent, vars

  p = Pane.current()
  parent = p.buf
  vars = parent.vars('prompt')
  vars.confirm = { cb }
  parent.addMode('Nested Confirm')
  parent.views.forEach(view => {
                         let w

                         w = view.ele.querySelector('.bred-confirm-w')
                         if (w)
                           w.remove()
                         view.ele.prepend(divCl('bred-confirm-w',
                                                [ divCl('bred-confirm-text', content),
                                                  button([ span('y', 'key'), 'es' ], 'onfill', { 'data-run': 'nested yes' }),
                                                  button([ span('n', 'key'), 'o' ], 'onfill', { 'data-run': 'nested no' }),
                                                  button([ span('c', 'key'), 'ancel' ], 'onfill', { 'data-run': 'nested cancel' }),
                                                  spec.under && divCl('bred-confirm-under',
                                                                      (typeof spec.under == 'function') ? spec.under() : spec.under) ]))
                       })
  p.focus()
  if (spec.onReady)
    spec.onReady(parent)
}

export
function ask
(spec, // { hist, text, onReady, placeholder, suggest, under, w }
 cb) { // (text)
  let win, p, buffer, area, tab, ml, under, placeholder

  function refresh
  (text) {
    if (spec.suggest) {
      Css.disable(under)
      spec.suggest(under, (text == undefined) ? buffer.text() : text, placeholder)
    }
  }

  function onChange
  () {
    refresh()
  }

  function nest
  () {
    let parent, vars, ph, nestedView, setup, seq

    p = Pane.current()
    parent = p.buf
    spec.hist?.reset()
    ph = spec.placeholder ?? spec.hist?.nth(0)?.toString()

    vars = ensurePromptBuf(parent,
                           [ img('', '', 'filter-clr-text bred-prompt-ask-nest-ml-icon retracted'),
                             divCl('bred-prompt-ask-nest-ml-text', spec.text || '') ],
                           ph)

    vars.nest.cb = cb
    vars.nest.hist = spec.hist
    vars.nest.seq = (vars.nest.seq || 0) + 1
    seq = vars.nest.seq

    nestedView = showNest(p, parent, vars, spec.text || '', spec.icon)

    buffer = vars.nest.promptBuf
    placeholder = ph

    setup = () => {
              if (vars.nest.seq == seq) {
                let w

                w = p.view.ele.querySelector('.bred-prompt-ask-nest-w')
                if ((w == undefined) || (Css.has(w, 'retracted') == 0)) {
                  vars.nest.promptBuf.off('change', vars.nest.onChange)
                  vars.nest.onChange = 0
                  under = p.view.ele.querySelector('.bred-prompt-under')
                  if (spec.suggest && under) {
                    vars.nest.onChange = onChange
                    vars.nest.promptBuf.on('change', onChange)
                    refresh('')
                  }
                  else
                    fillUnder(vars.nest.promptBuf, spec)
                }
              }
            }

    // The nested editor may still be starting; its text needs a live view.
    if (nestedView?.ready)
      setup()
    else if (nestedView?.deferReady)
      nestedView.deferReady(setup)
    else
      setup()

    if (spec.onReady)
      if (nestedView)
        whenEd(nestedView,
               () => {
                 // A prompt cancelled during the wait must not fill the next
                 // one, which reuses this buffer and its view.
                 if (vars.nest.seq == seq)
                   spec.onReady(vars.nest.promptBuf)
               })
  }

  spec = spec || {}

  if (spec.nest)
    return nest()

  if (spec.under && spec.suggest)
    Mess.toss('under and suggest both given')

  if (spec.suggest)
    spec.under = divCl('bred-prompt-under')

  spec.w = spec.w || Ed.divW(0, 0, { extraWWCss: 'bred-prompt-buf-ww bred-prompt-attract',
                                     extraCo: [ spec.under,
                                                divCl('bred-prompt-icons',
                                                      [ divCl('bred-prompt-icon',
                                                              img(Icon.path('arrow-up'),
                                                                  '↑',
                                                                  'filter-clr-text'),
                                                              { 'data-run': 'previous history item' }),
                                                        divCl('bred-prompt-icon',
                                                              img(Icon.path('arrow-down'),
                                                                  '↓',
                                                                  'filter-clr-text'),
                                                              { 'data-run': 'next history item' }),
                                                        divCl('bred-prompt-icon',
                                                              img(Icon.path('arrow-right'),
                                                                  '→',
                                                                  'filter-clr-text'),
                                                              { 'data-run': 'ok' }) ]) ] })
  win = Win.current()
  Area.getByName(win, 'bred-float')?.close()
  area = Area.add(win, 'bred-float')

  p = Pane.current()
  ml = spec.w.querySelector('.edMl')
  if (ml)
    ml.innerText = spec.text || 'Enter text'
  placeholder = spec.placeholder ?? spec.hist?.nth(0)?.toString()
  buffer = Buf.make({ name: 'Prompt2',
                      modeKey: 'prompt2',
                      content: spec.w,
                      dir: p.dir,
                      placeholder,
                      single: 1 })
  buffer.vars('ed').fillParent = 0
  buffer.opts.set('blankLines.enabled', 0)
  buffer.opts.set('core.autocomplete.enabled', 0)
  buffer.opts.set('core.brackets.close.enabled', 0)
  buffer.opts.set('core.folding.enabled', 0)
  buffer.opts.set('core.highlight.activeLine.enabled', 0)
  buffer.opts.set('core.head.enabled', 0)
  buffer.opts.set('core.line.numbers.show', 0)
  buffer.opts.set('core.lint.enabled', 0)
  buffer.opts.set('minimap.enabled', 0)
  buffer.opts.set('ruler.enabled', 0)
  buffer.icon = 'prompt'
  buffer.vars('prompt').run = cb
  buffer.vars('prompt').orig = p.buf
  spec.hist?.reset()
  buffer.vars('prompt').hist = spec.hist
  buffer.off('change', onChange)
  tab = Tab.add(area,
                { singleFrame: 1,
                  buf: buffer,
                  setBufCb: view => {
                    area.show()
                    tab.frame.pane.focus()
                    spec.onReady && spec.onReady(tab.frame.pane)
                    setTimeout(() => {
                      buffer.views.forEach(v => {
                        let w

                        w = v.ele?.querySelector('.bred-prompt-buf-ww')
                        // the prompt can be closed before the timer fires
                        if (w)
                          Css.remove(w, 'bred-prompt-attract')
                      })
                    },
                               0.35 * 1000)
                    if (spec.suggest) {
                      under = view.ele.querySelector('.bred-prompt-under') || Mess.toss('under missing')
                      refresh()
                      buffer.on('change', onChange)
                    }
                  } })
  return p
}

export
function dir
(spec) {
  spec.dirsOnly = 1
  open(spec)
}

export
function file
(spec) {
  spec.dirsOnly = 0
  open(spec)
}

// A suggestion is more than a file path: man topics carry data-topic and
// other suggesters may carry only text. Fall back rather than assuming a
// path, which used to throw on a man suggestion.
function suggValue
(sug) {
  if (sug.dataset.path)
    return sug.dataset.path
  if (sug.dataset.topic)
    return sug.dataset.topic
  return sug.textContent || ''
}

function prevSugg
(nth) {
  let p, under

  p = Pane.current()
  under = p.view.ele.querySelector('.bred-prompt-under')
  if (under) {
    let sug0

    sug0 = under.querySelector('.bred-prompt-sug0')
    if (sug0) {
      let sugs

      sugs = under.querySelectorAll('.bred-prompt-sug')
      if (sugs && sugs.length) {
        let el, index, sug, elImg, href

        index = sug0.dataset.index
        if (index == null)
          // Starting fresh: C-n goes to the first suggestion, C-p to the
          // last, so either direction reaches the near end first.
          index = nth < 0 ? 0 : sugs.length - 1
        else if (nth < 0)
          index++
        else
          index--
        if (index >= sugs.length)
          index = sugs.length - 1
        if (index < 0)
          index = 0
        sug = sugs[index]
        el = sug0.firstElementChild.nextElementSibling
        href = suggValue(sug)
        sug0.dataset.index = index
        sug0.dataset.href = href

        sugs.forEach(s => Css.remove(s, 'bred-prompt-candidate'))
        Css.add(sug, 'bred-prompt-candidate')

        elImg = sug0.firstElementChild.firstElementChild
        if (href.startsWith('search://')) {
          el.innerText = href.slice('search://'.length)
          elImg.alt = '🔍'
          elImg.src = Icon.path('search')
        }
        else {
          el.innerText = href
          elImg.alt = '→'
          elImg.src = Icon.path('arrow-right')
        }
      }
      else
        Mess.say("That's all")
    }
    else
      Mess.say("That's all")
  }
}

function initPrompt2
() {
  let mo

  function prevHist
  (nth) {
    let p, hist

    p = Pane.current()
    hist = p.buf.vars('prompt').hist
    if (hist) {
      let prev

      // `hist` moves the buffer itself, the way the nested prompt's keys do
      // (`vars.nest.hist.prev(vars.nest.promptBuf)`). Handing it the buffer is
      // what saves the line being typed before the first Up and puts it back on
      // the way down: called with no buffer, `hist` never read that line into
      // `current`, so Down at the newest entry emptied the prompt and Down
      // before any Up cleared it outright. It reports the ends itself too
      // ('Start of history', 'End of history'), so there is nothing left to
      // clear or say here.
      prev = nth < 0 ? hist.next(p.buf) : hist.prev(p.buf)
      if (prev)
        p.view.bufEnd()
    }
  }

  function ok
  () {
    let p, cb, under, term

    p = Pane.current()
    under = p.view.ele.querySelector('.bred-prompt-under')
    if (under) {
      let sug0

      sug0 = under.querySelector('.bred-prompt-sug0')
      if (sug0)
        term = sug0.dataset.href
    }
    term = term || p.text()
    if (term.length == 0)
      term = p.buf.placeholder
    cb = p.buf.vars('prompt').run
    close()
    if (cb)
      cb(term)
  }

  mo = Mode.add('Prompt2', { hidePoint: 1,
                             viewInit: Ed.viewInit,
                             viewCopy: Ed.viewCopy,
                             initFns: Ed.initModeFns,
                             parentsForEm: 'ed' })

  Cmd.add('close buffer', () => close(), mo)
  Cmd.add('next history item', () => prevHist(-1), mo)
  Cmd.add('previous history item', () => prevHist(), mo)
  Cmd.add('next suggestion', () => prevSugg(-1), mo)
  Cmd.add('previous suggestion', () => prevSugg(), mo)
  Cmd.add('ok', () => ok(), mo)

  Em.on('ArrowUp', 'previous history item', mo)
  Em.on('ArrowDown', 'next history item', mo)
  Em.on('A-p', 'previous history item', mo)
  Em.on('A-n', 'next history item', mo)
  Em.on('C-c C-c', 'ok', mo)
  Em.on('C-g', 'close demand', mo)
  Em.on('C-n', 'next suggestion', mo)
  Em.on('C-p', 'previous suggestion', mo)
  Em.on('Escape', 'close demand', mo)
  Em.on('Enter', 'ok', mo)
}

function initNest
() {
  let mo, moConfirm

  function submit
  () {
    let p, parent, vars, promptBuf, text, cb

    p = Pane.current()
    parent = p.buf
    vars = parent.vars('prompt')
    if (vars.nest == null)
      return
    promptBuf = vars.nest.promptBuf
    text = pickedSuggestion(p) || promptBuf.text()
    if (text.length)
      text = text.trim()
    else
      text = promptBuf.placeholder || ''
    cb = vars.nest.cb
    vars.nest.hist?.add(text)
    promptBuf.clear()

    clearSuggest(parent, vars)
    retractNest(parent)

    p.focus()
    if (cb)
      cb(text)
  }

  function cancel
  () {
    let p, parent, vars

    p = Pane.current()
    parent = p.buf
    vars = parent.vars('prompt')
    if (vars.nest == null)
      return
    clearSuggest(parent, vars)
    retractNest(parent)
    vars.nest.promptBuf.clear()
    p.focus()
  }

  function answerConfirm
  (kind) {
    let p, parent, vars, cb

    p = Pane.current()
    parent = p.buf
    vars = parent.vars('prompt')
    if (vars.confirm == null)
      return
    cb = vars.confirm.cb
    vars.confirm = undefined
    parent.views.forEach(view => {
                           let w

                           w = view.ele.querySelector('.bred-confirm-w')
                           if (w)
                             w.remove()
                         })
    parent.rmMode('Nested Confirm')
    p.focus()
    if (kind == 'yes')
      cb && cb(1)
    else if (kind == 'no')
      cb && cb(0)
  }

  function prevHist
  () {
    let p, parent, vars

    p = Pane.current()
    parent = p.buf
    vars = parent.vars('prompt')
    if (vars.nest?.hist)
      vars.nest.hist.prev(vars.nest.promptBuf)
  }

  function nextHist
  () {
    let p, parent, vars

    p = Pane.current()
    parent = p.buf
    vars = parent.vars('prompt')
    if (vars.nest?.hist)
      vars.nest.hist.next(vars.nest.promptBuf)
  }

  mo = Mode.add('Nested Prompt', { viewInit: Ed.viewInit,
                                   viewCopy: Ed.viewCopy,
                                   initFns: Ed.initModeFns,
                                   parentsForEm: 'ed' })

  Cmd.add('submit', () => submit(), mo)
  Cmd.add('cancel', () => cancel(), mo)
  Cmd.add('next history item', () => nextHist(), mo)
  Cmd.add('previous history item', () => prevHist(), mo)
  Cmd.add('next suggestion', () => prevSugg(-1), mo)
  Cmd.add('previous suggestion', () => prevSugg(), mo)

  Em.on('Enter', 'submit', mo)
  // The float prompt binds C-c C-c to its `ok` as the Emacs submit key, and
  // the two prompts are supposed to agree about those keys; without it the key
  // does nothing in every prompt the nesting sweep moved into the pane.
  Em.on('C-c C-c', 'submit', mo)
  Em.on('C-g', 'cancel', mo)
  Em.on('Escape', 'cancel', mo)
  // The float prompt binds both spellings of history movement (`initPrompt2`),
  // and most prompts now nest instead of opening there. A-p/A-n alone left Up
  // and Down to the ed map's `previous line`/`next line`, which do nothing in a
  // single-line prompt, so the ordinary keys stopped recalling history.
  Em.on('A-p', 'previous history item', mo)
  Em.on('A-n', 'next history item', mo)
  Em.on('ArrowUp', 'previous history item', mo)
  Em.on('ArrowDown', 'next history item', mo)
  Em.on('C-n', 'next suggestion', mo)
  Em.on('C-p', 'previous suggestion', mo)

  moConfirm = Mode.add('Nested Confirm', { minor: 1 })
  Cmd.add('nested yes', () => answerConfirm('yes'), moConfirm)
  Cmd.add('nested no', () => answerConfirm('no'), moConfirm)
  Cmd.add('nested cancel', () => answerConfirm('cancel'), moConfirm)
  Em.on('y', 'nested yes', moConfirm)
  Em.on('n', 'nested no', moConfirm)
  Em.on('c', 'nested cancel', moConfirm)
  Em.on('C-g', 'nested cancel', moConfirm)
  Em.on('Escape', 'nested cancel', moConfirm)
}

export
function init
() {
  // A callback answers once: clear it before running it, so a fired answer is
  // not left armed for whatever prompt opens next (this is the state the
  // chooser's map used to reach with a stray y).
  Cmd.add('yes', () => {
                   let cb

                   cb = ynCb
                   ynCb = null
                   Cmd.run('close demand')
                   cb && cb(1)
                 })
  Cmd.add('no', () => {
                  let cb

                  cb = ynCb
                  ynCb = null
                  Cmd.run('close demand')
                  cb && cb(0)
                })
  Cmd.add('close yes/no', () => {
                            ynCb = null
                            Cmd.run('close demand')
                          })
  Cmd.add('close choice', () => {
                            chooseCb = null
                            Cmd.run('close demand')
                          })
  Cmd.add('choose', (u, we) => {
                      let cb

                      if (we?.e == undefined)
                        return
                      Cmd.run('close demand')
                      cb = chooseCb
                      chooseCb = null
                      if (cb) {
                        let el, choice

                        el = we.e?.target?.closest?.('.float-choice')
                        choice = el?.dataset.choice || el?.innerText
                        cb(choice)
                      }
                    })

  ynEm = Em.make('YN')
  ynEm.on('y', 'yes')
  ynEm.on('n', 'no')
  ynEm.on('c', 'close yes/no')
  Em.on('C-g', 'close yes/no', ynEm)
  Em.on('Escape', 'close yes/no', ynEm)

  // A chooser answers a list, not a yes/no question, so it has no y or n: those
  // were copied from the map above and ran the yes/no commands, which take the
  // module-level `ynCb` of some earlier confirm. `c` cancels the choice itself.
  chooseEm = Em.make('Choose')
  chooseEm.on('c', 'close choice')
  Em.on('C-g', 'close choice', chooseEm)
  Em.on('Escape', 'close choice', chooseEm)

  initPrompt2()
  open = PromptFile.init()

  initNest()
}
