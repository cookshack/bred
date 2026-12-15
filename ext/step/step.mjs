import { append, button, div, divCl } from '../../js/dom.mjs'

import * as Bred from '../../js/bred.mjs'
import * as Buf from '../../js/Buf.mjs'
import * as Cmd from '../../js/cmd.mjs'
import * as Css from '../../js/css.mjs'
import * as Dom from '../../js/dom.mjs'
import * as Em from '../../js/Em.mjs'
import * as Loc from '../../js/loc.mjs'
import * as Mess from '../../js/mess.mjs'
import * as Mode from '../../js/mode.mjs'
import * as Pane from '../../js/Pane.mjs'
import * as Tab from '../../js/tab.mjs'
import * as Tron from '../../js/tron.mjs'
import * as Win from '../../js/win.mjs'

let Comp

function send
(method, args, cb) {
  Tron.cmd('step.send', [ method, args ], (err, data) => {
                                            if (err) {
                                              Mess.yell(method + ': ' + err.message)
                                              return
                                            }
                                            if (cb)
                                              cb(data)
                                          })
}

function xyEl
(we) {
  let x, y

  if (we?.e) {
    let win

    win = Win.current()
    x = win.lastContextClick?.x ?? 0
    y = win.lastContextClick?.y ?? 0
  }
  else {
    x = Bred.mouse.x
    y = Bred.mouse.y
  }

  return globalThis.document.elementFromPoint(x, y)
}

function initCssComp
() {

  function divW
  () {
    return divCl('css-comp-ww', divCl('css-comp-w bred-surface'))
  }

  function render
  (el) {
    let ret, decl

    ret = new globalThis.DocumentFragment()
    decl = globalThis.getComputedStyle(el)
    for (let i = 0; i < decl.length; i++) {
      let name

      name = decl.item(i)
      if (name)
        append(ret,
               divCl('css-comp-name', name),
               // The computed value beside its name: the grid's second column
               // places it, as it does for `.css-comp-name`; no rule ever named
               // `css-comp-val`.
               div(decl.getPropertyValue(name)))
    }

    return ret
  }

  function viewInit
  (view, spec, cb) { // (view)
    let w, el

    el = view.buf.vars('css comp').el
    w = view.ele.firstElementChild.firstElementChild
    w.innerHTML = ''

    append(w, render(el))

    if (cb)
      cb(view)
  }

  function comp
  (el, far) {
    let b, p, tab

    el || Mess.toss('missing el')

    p = Pane.current()
    if (Css.has(p.frame?.tab?.frameRight?.el, 'retracted'))
      Cmd.run('toggle frame right')

    b = Buf.add('Css Comp', 'Css Comp', divW(), p.dir,
                { vars: { 'css comp': { el } } })
    b.icon = 'css'
    b.addMode('view')

    tab = Tab.current()
    if (far)
      p = Pane.current(tab.framesRight[1] || tab.frameRight)
    else
      p = Pane.current(tab.frameRight)
    p.setBuf(b)
  }

  Cmd.add('Css Computed', (u, we) => {
                            comp(xyEl(we))
                          })

  Mode.add('Css Comp', { viewInit })

  return { comp }
}

function initCssRules
() {
  let mo

  function divW
  () {
    return divCl('css-rules-ww', divCl('css-rules-w bred-surface'))
  }

  function idInParent
  (el) {
    let id

    for (id = 0; id < el.parentNode.children.length; id++)
      if (el.parentNode.children[id] == el)
        break
    return (id || 0) + 1
  }

  function selector
  (el) {
    if (el.parentNode)
      return selector(el.parentNode) + ' :nth-child(' + idInParent(el) + ')'
    return ''
  }

  function speci
  (s) {
    return s.a + ',' + s.b + ',' + s.c
  }

  function selDiv
  (sel, i, src, matching) {
    let off

    off = ' css-rules-off'
    if (matching.includes(i))
      off = ''

    return divCl('css-rules-sel',
                 [ divCl('css-rules-sel-text' + off,
                         sel.text),
                   divCl('css-rules-sel-rest',
                         [ divCl('css-rules-src', src),
                           // The specificity's `a,b,c` triple. `.css-rules-src`
                           // and `.css-rules-sel-rest` place it; no rule ever
                           // named `css-rules-speci`.
                           div(speci(sel.specificity)) ]) ])
  }

  function sels
  (rule, matching) {
    let src

    src = ''
    if (rule.origin == 'user-agent')
      src = 'ua'
    else if (rule.origin == 'regular')
      src = rule.styleSheetId || ''

    return rule.selectorList.selectors.map((sel, i) => selDiv(sel, i, src, matching))
  }

  function cmpSpeci
  (sp1, sp2) {
    // ID
    if (sp1.a > sp2.a)
      return -1
    if (sp1.a < sp2.a)
      return 1

    // Class
    if (sp1.b > sp2.b)
      return -1
    if (sp1.b < sp2.b)
      return 1

    // Type
    if (sp1.c > sp2.c)
      return -1
    if (sp1.c < sp2.c)
      return 1

    return 0
  }

  function cmpSel
  (sels1, sels2) {
    let hi1, hi2

    if (sels1.length == 0) {
      if (sels2.length == 0)
        return 0
      else
        return 1
      return -1
    }

    sels1.forEach(sel => {
                    let sp

                    sp = sel.specificity
                    if (hi1) {
                      if (cmpSpeci(sp, hi1) < 0)
                        hi1 = sp
                    }
                    else
                      hi1 = sp
                  })

    sels2.forEach(sel => {
                    let sp

                    sp = sel.specificity
                    if (hi2) {
                      if (cmpSpeci(sp, hi2) < 0)
                        hi2 = sp
                    }
                    else
                      hi2 = sp
                  })

    return cmpSpeci(hi1, hi2)
  }

  function sort
  (rules) {
    return rules.sort((r1,r2) => cmpSel(r1.rule.selectorList.selectors,
                                        r2.rule.selectorList.selectors))
  }

  function props
  (rule, seen) {
    let ret, got

    ret = []
    got = new Set()
    rule.style.cssProperties.forEach(p => {
                                       let s

                                       if (got.has(p.name))
                                         return
                                       got.add(p.name)
                                       s = seen.has(p.name) ? ' css-rules-seen' : ''
                                       ret.push([ divCl('css-rules-name' + s, p.name),
                                                  divCl('css-rules-val' + s, p.value) ])
                                       seen.add(p.name)
                                     })
    return ret
  }

  function render
  (w, el) {

    send('DOM.enable', {}, () => {
                             send('CSS.enable', {}, () => {
                                                      let sel

                                                      sel = selector(el)
                                                      send('DOM.getDocument', {}, data => {
                                                                                    data || Mess.toss('DOM.getDocument empty')
                                                                                    send('DOM.querySelector', { nodeId: data.root.nodeId, selector: sel }, data2 => {
                                                                                                                                                             data2.nodeId || Mess.toss('DOM.querySelector empty')
                                                                                                                                                             send('CSS.getMatchedStylesForNode', { nodeId: data2.nodeId }, data3 => {
                                                                                                                                                                                                                             let ret, rs, seen

                                                                                                                                                                                                                             seen = new Set()
                                                                                                                                                                                                                             ret = new globalThis.DocumentFragment()
                                                                                                                                                                                                                             sort(data3.matchedCSSRules).forEach(r =>
                                                                                                                                                                                                                               append(ret,
                                                                                                                                                                                                                                      divCl('css-rules-rule',
                                                                                                                                                                                                                                            [ divCl('css-rules-sels',
                                                                                                                                                                                                                                                    sels(r.rule, r.matchingSelectors)),
                                                                                                                                                                                                                                              divCl('css-rules-props',
                                                                                                                                                                                                                                                    props(r.rule, seen)) ])))
                                                                                                                                                                                                                             append(ret, divCl('css-rules-head', 'Inherited'))
                                                                                                                                                                                                                             rs = []
                                                                                                                                                                                                                             data3.inherited.forEach(rules => {
                                                                                                                                                                                                                                                       if (rules.matchedCSSRules.length) {
                                                                                                                                                                                                                                                         let r

                                                                                                                                                                                                                                                         r = rules.matchedCSSRules[rules.matchedCSSRules.length - 1]
                                                                                                                                                                                                                                                         rs.push(r)
                                                                                                                                                                                                                                                       }
                                                                                                                                                                                                                                                     })
                                                                                                                                                                                                                             sort(rs).forEach(r => {
                                                                                                                                                                                                                                                append(ret,
                                                                                                                                                                                                                                                       divCl('css-rules-rule',
                                                                                                                                                                                                                                                             [ divCl('css-rules-sels',
                                                                                                                                                                                                                                                                     sels(r.rule, r.matchingSelectors)),
                                                                                                                                                                                                                                                               divCl('css-rules-props',
                                                                                                                                                                                                                                                                     props(r.rule, seen)) ]))
                                                                                                                                                                                                                                              })
                                                                                                                                                                                                                             append(ret, divCl('css-rules-end'))
                                                                                                                                                                                                                             append(w, ret)
                                                                                                                                                                                                                           })
                                                                                                                                                           })
                                                                                  })
                                                    })
                           })
  }

  function computed
  (u, we) {
    let p, el

    if (we?.e)
      p = Pane.holding(we.e.target)
    else
      p = Pane.current()
    el = p.view.buf.vars('css rules').el
    Comp.comp(el, 1)
  }

  function viewInit
  (view, spec, cb) { // (view)
    let w, el

    el = view.buf.vars('css rules').el
    w = view.ele.firstElementChild.firstElementChild
    w.innerHTML = ''
    append(w, divCl('css-rules-hw',
                    divCl('css-rules-h',
                          [ divCl('css-rules-m0 css-rules-m0-active', 'Rules'),
                            divCl('css-rules-m0', 'Computed', { 'data-run': 'Computed' }) ])))
    render(w, el)

    if (cb)
      cb(view)
  }

  function rulesRight
  (el, far) {
    let b, p, tab

    p = Pane.current(Win.current().frame1)
    tab = p.frame?.tab || Mess.toss('Tab missing')
    if (Css.has(tab.frameRight?.el, 'retracted'))
      Cmd.run('toggle frame right')

    b = Buf.add('Css Rules', 'Css Rules', divW(), p.dir,
                { vars: { 'css rules': { el } } })
    b.icon = 'css'
    b.addMode('view')

    if (far) {
      if (Css.has(tab.framesRight[2]?.el, 'retracted'))
        tab.framesRight[2]?.expand()
      p = Pane.current(tab.framesRight[2] || tab.frameRight)
    }
    else
      p = Pane.current(tab.frameRight)
    p.setBuf(b)
  }

  Cmd.add('Css Rules', (u, we) => {
                         let el

                         el = xyEl(we)
                         el || Mess.toss('missing el')

                         rulesRight(el)
                       })

  Cmd.add('Css Rules Right2', (u, we) => {
                                let el

                                el = xyEl(we)
                                el || Mess.toss('missing el')

                                rulesRight(el, 1)
                              })

  mo = Mode.add('Css Rules', { viewInit })

  Cmd.add('Computed', computed, mo)

  return { right: rulesRight }
}

function initDom
(Rules) {
  let mo, dom

  function divW
  () {
    return divCl('dom-ww', divCl('dom-w bred-surface'))
  }

  function getEl
  (id) {
    let el

    // 3.11.2
    // first num is nth child of html (vs domId first num is 1 == html)
    el = dom
    id.split('.').forEach(i => {
                            if (i.length)
                              el = el.childNodes[parseInt(i)] || Mess.toss('failed to parse: ' + id)
                          })

    return el
  }

  function toggleEl
  (id, pm, origEl, // el being inspected
   fromSelect) {
    let ch, el

    el = pm.parentNode.parentNode // el in Dom buffer with class 'dom-el'

    el.closest('.dom-w').querySelectorAll('.dom-active').forEach(e => Css.remove(e, 'dom-active'))
    Css.add(el, 'dom-active')

    ch = el.querySelector('.dom-el-ch')
    if (ch)
      // has children div
      if (Css.has(ch, 'retracted')) {
        pm.innerText = '\u2212'
        Css.expand(ch)
      }
      else {
        if (fromSelect)
          return
        pm.innerText = '+'
        Css.retract(ch)
      }
    else {
      // needs children div
      pm.innerText = '\u2212'
      append(el, divCl('dom-el-ch', render(origEl || getEl(id), id)))
    }
  }

  // The plus/minus cell for the row the point is over, the way a div buffer
  // finds its current row. A click names its cell directly (`data-run="expand"`
  // carries `data-id`), but a keydown's target is the focused pane and has
  // none: `Enter` is bound to this command, so it has to find the row itself.
  function pmUnderPoint
  () {
    let over, row

    over = Pane.current()?.view?.point?.over()
    row = over?.closest?.('.dom-el')
    return row?.querySelector('.dom-el-pm')
  }

  function expand
  (u, we) {
    let id, pm, clicked

    clicked = (we?.e?.target?.dataset?.id == undefined) ? 0 : 1
    pm = clicked ? we.e.target : pmUnderPoint()
    if (pm == undefined) {
      Mess.say('Move to a row first')
      return
    }
    id = pm.dataset.id ?? Mess.toss('Missing id')
    toggleEl(id, pm)
  }

  function select
  (u, we) {
    let target, id, el

    target = we?.e?.target?.closest?.('.dom-el-line')?.querySelector('.dom-el-pm') || pmUnderPoint()
    if (target == undefined) {
      Mess.say('Move to a row first')
      return
    }
    id = target.dataset.id ?? Mess.toss('Missing id')
    //domRight('1.' + id, 1)
    el = getEl(id)
    Rules.right(el, 1)
    toggleEl(id, target, el, 1)
  }

  function attrs
  (el) {
    let all, ret

    all = el.getAttributeNames()
    ret = []
    for (let i = 0; i < all.length; i++)
      if (all[i] == 'class')
        continue
      else
        ret.push(divCl('dom-el-attr',
                       [ divCl('dom-el-attr-name', all[i]),
                         '=',
                         divCl('dom-el-attr-val', el.getAttribute(all[i])) ]))
    return ret
  }

  function render
  (el, id, open) {
    let ret

    if (id)
      id = id + '.'
    else {
      id = ''
      if (open)
        // skip HTML node
        open = open.slice(1)
    }
    ret = new globalThis.DocumentFragment()
    for (let i = 0; i < el.childNodes.length; i++) {
      let ch, chel, hi

      ch = el.childNodes[i]
      if (open && (open[0] == i)) {
        if (open.length == 1)
          hi = 1
        chel = divCl('dom-el-ch',
                     render(ch, id + i, open.slice(1)))
      }

      if (ch.nodeType == globalThis.Node.TEXT_NODE)
        append(ret,
               divCl('dom-el' + (hi ? ' dom-active' : ''),
                     // `.dom-el` is the column, `.dom-el-ch` the indented
                     // children; a text node needs neither a plus/minus nor a
                     // row, so it is just a cell. No rule named `dom-el-text`.
                     [ div(ch.textContent) ]))
      else
        append(ret,
               divCl('dom-el' + (hi ? ' dom-active' : ''),
                     [ divCl('dom-el-line',
                             [ divCl('dom-el-pm',
                                     chel ? '\u2212' : (ch.childNodes.length ? '+' : ''),
                                     { 'data-run': 'expand',
                                       'data-id': id + i }),
                               divCl('dom-el-name', ch.tagName,
                                     { 'data-run': 'select' }),
                               divCl('dom-el-css', ch.className,
                                     { 'data-run': 'select' }),
                               divCl('dom-el-attrs', attrs(ch),
                                     { 'data-run': 'select' }) ]),
                       chel ]))
    }

    return ret
  }

  function viewInit
  (view, spec, cb) { // (view)
    let w, id, open

    // `Dom` means the whole document and `Dom Right` names the node the click
    // landed in. Only the second sets this var, and `Buf.vars(key)` answers a
    // fresh {} for a key nobody set, so splitting it unguarded threw a
    // TypeError out of View.make and the command showed nothing at all. No id
    // is no node to open on the way down, which is the whole tree collapsed.
    id = view.buf.vars('dom').id
    open = id ? id.split('.').map(s => parseInt(s)) : []
    w = view.ele.firstElementChild.firstElementChild
    w.innerHTML = ''

    dom = globalThis.document.documentElement.cloneNode(true)
    append(w, render(dom, 0, open))

    if (cb)
      cb(view)
  }

  function domId
  (el, id) {
    if (el.parentNode) {
      let index

      index = [ ...el.parentNode.childNodes ].indexOf(el)
      if (index == -1)
        index = 0
      id = String(index) + (id ? ('.' + id) : '')
      return domId(el.parentNode, id)
    }
    return id
  }

  function domRight
  (id) {
    let b, p, tab

    p = Pane.current(Win.current().frame1)
    tab = p.frame?.tab || Mess.toss('Tab missing')
    if (Css.has(tab.framesRight[1]?.el, 'retracted'))
      tab.framesRight[1]?.expand()

    b = Buf.add('Dom', 'Dom', divW(), p.dir,
                { vars: { dom: { id } } })
    b.icon = 'dom'
    b.addMode('view')

    p = Pane.current(tab.framesRight[1])
    p.setBuf(b)
  }

  Cmd.add('Dom', () => {
                   let b, p

                   p = Pane.current()
                   b = Buf.add('Dom', 'Dom', divW(), p.dir)
                   b.icon = 'dom'
                   b.addMode('view')
                   p.setBuf(b)
                 })

  Cmd.add('Dom Right', (u, we) => {
                         let el, id

                         el = xyEl(we)
                         if (el)
                           id = domId(el)

                         domRight(id)
                       })

  Cmd.add('Dom And Css Right', (u, we) => {
                                 let el, id

                                 el = xyEl(we)
                                 if (el)
                                   id = domId(el)

                                 domRight(id)
                                 Rules.right(el, 1)
                               })

  mo = Mode.add('Dom', { viewInit })

  Cmd.add('Expand', expand, mo)
  Cmd.add('Select', select, mo)

  Em.on('Enter', 'expand', mo)
}

export
function init
() {
  let Rules
  let webview

  function divW
  () {
    return divCl('step-ww', divCl('step-w bred-surface'))
  }

  function viewInit
  (view, spec, cb) { // (view)
    let w, wv, preload

    w = view.ele.firstElementChild.firstElementChild
    w.innerHTML = ''
    // The preload that installs `globalThis.tron`, which is what this page's
    // stepper.mjs reaches the main process through. It lives in js/, beside the
    // entry scripts and the other preload (js/preload-web.js): `f41faafb`
    // moved it there from the app root, and js/main.mjs builds the same path
    // with `import.meta.dirname`, so only this copy was left naming the old
    // root -- a `file://` the webview could not load, which meant no preload,
    // no bridge, and every `Tron.*` call in the page undefined.
    preload = 'file://' + Loc.appDir().join('js/preload.js')
    wv = Dom.create('webview', [], '',
                    { src: 'file://' + Loc.appDir().join('ext/step/step.html'),
                      preload })

    append(w,
           // The devtools control strip above the webview. `.step-w` stacks its
           // children and the button carries its own `button` rule; the name
           // never had a rule.
           div(button('devtools', '', { 'data-run': 'Webview Devtools' })),
           wv)
    webview = wv
    wv.addEventListener('context-menu', e => {
                                          e.clientX = e.params.x
                                          e.clientY = e.params.y
                                          e.x = e.params.x
                                          e.y = e.params.y
                                          Cmd.run('context menu', 0, 1, { mouse: 1, name: 'context', e })
                                        })
    wv.addEventListener('dom-ready', () => {
                                       //wv.openDevTools() // or inspect webview in console, store as global, temp1.openDevTools()
                                       //wv.executeJavascript('console.log("OK")')

                                     })
    //wv.executeJavascript('console.log("OK")')

    if (cb)
      cb(view)
  }

  Mode.add('Step', { viewInit })

  Cmd.add('Webview Devtools', () => {
                                webview?.openDevTools()
                              })

  Cmd.add('stepper', () => {
                       let b, p

                       p = Pane.current()
                       b = Buf.add('Step', 'Step', divW(), p.dir)
                       b.icon = 'help'
                       b.addMode('view')
                       p.setBuf(b)
                     })

  Cmd.add('pause', () => {
                     Tron.cmd('step.send', [ 'Debugger.enable' ], err => {
                                                                    if (err) {
                                                                      Mess.yell('enable: ' + err.message)
                                                                      return
                                                                    }
                                                                    Tron.cmd('step.send', [ 'Debugger.pause' ], err2 => {
                                                                                                                  if (err2) {
                                                                                                                    Mess.yell('pause: ' + err2.message)
                                                                                                                    return
                                                                                                                  }
                                                                                                                  Mess.say('paused')
                                                                                                                })
                                                                  })
                   })

  Rules = initCssRules()
  initDom(Rules)
  Comp = initCssComp()
}

export
function free
() {
  Cmd.remove('stepper')
  Cmd.remove('pause')
  Cmd.remove('Css Computed')
  Cmd.remove('Css Rules')
  Cmd.remove('Css Rules Right2')
  Cmd.remove('Dom')
  Cmd.remove('Dom Right')
  Cmd.remove('Dom And Css Right')
  Cmd.remove('Webview Devtools')
  Mode.remove('Step')
  Mode.remove('Css Comp')
  Mode.remove('Css Rules')
  Mode.remove('Dom')
}
