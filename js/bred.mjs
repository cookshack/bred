import { append, button, div, divCl, span, img } from './dom.mjs'

import * as About from './about.mjs'
import * as Area from './Area.mjs'
import * as Apt from './apt.mjs'
import * as Browse from './browse.mjs'
import * as Buf from './Buf.mjs'
import * as Cmd from './cmd.mjs'
import * as Compare from './compare.mjs'
import * as Cut from './cut.mjs'
import * as Css from './css.mjs'
import * as Dir from './dir.mjs'
import * as Dom from './dom.mjs'
import * as Exec from './exec.mjs'
import * as Ed from './ed.mjs'
import * as Em from './Em.mjs'
import * as Ext from './ext.mjs'
import * as Frame from './frame.mjs'
import * as Hist from './hist.mjs'
import * as Icon from './icon.mjs'
import * as Loc from './loc.mjs'
import * as Lsp from './lsp.mjs'
import * as Mess from './mess.mjs'
import * as Mode from './mode.mjs'
import * as Open from './open.mjs'
import * as Opt from './opt.mjs'
import * as OptUi from './opt-ui.mjs'
import * as Pane from './Pane.mjs'
import * as Place from './place.mjs'
import * as Primary from './primary.mjs'
import * as Prompt from './prompt.mjs'
import * as Recent from './recent.mjs'
import * as Scroll from './scroll.mjs'
import * as Shell from './shell.mjs'
import * as Style from './style.mjs'
import * as Switch from './switch.mjs'
import * as Tab from './tab.mjs'
import * as Timing from './timing.mjs'
import * as Tron from './tron.mjs'
import * as U from './common-util.mjs'
import * as Vc from './vc.mjs'
import * as ViewMode from './view-mode.mjs'
import * as View from './view.mjs'
import * as Win from './win.mjs'

import { v4 as uuidv4 } from '../lib/uuid/index.js'

//import * as Linters from "../lib/ace-linters/ace-linters.js"

let $os, $secrets, $skipInit, $version, mouse

export
function version
() {
  return $version
}

export
function os
() {
  return $os
}

// Focus the pane (and its current nested view) under the pointer. The event's
// own target is used when there is one, since elementFromPoint can resolve to
// something other than what the click landed on (eg a middle click into a
// nested pane).
export
function focus
(we) {
  let target, p

  if (we?.e == undefined)
    return
  target = we.e.target || globalThis.document.elementFromPoint(we.e.clientX, we.e.clientY)
  p = Pane.holding(target)
  if (p)
    p.focusViewAt(target)
}

function click
(u, we) {
  let win

  win = Win.current()
  win.context.close()
  win.menu.close()
  focus(we)
}

function clickAux
(u, we) {
  let win

  win = Win.current()
  win.context.close()
  win.menu.close()
  focus(we)
}

function initPackages
(backend, cb) { // (err)
  // order is important
  // Opt already happened
  Scroll.init()
  Hist.init()
  Area.init()
  Cmd.init()
  Em.init()
  Win.init()
  Buf.init()
  Frame.init()
  Pane.init()
  View.init()
  Lsp.init()
  Ed.init(backend, err => {
                     if (err)
                       cb(err)

                     ViewMode.init()
                     Dir.init()
                     Cut.init()
                     Exec.init()
                     Shell.init()
                     Apt.init()
                     Vc.init()
                     About.init()
                     Prompt.init()
                     Open.init()
                     Switch.init()
                     Compare.init()
                     Tab.init()
                     Ext.init()
                     Place.init()
                     OptUi.init()

                     // Secrets last: every module above has declared its
                     // options by now, and `Opt.apply` refuses a name nobody
                     // declared, so this is the first moment the check means
                     // anything. It does not write them to the profile.
                     if ($secrets)
                       Opt.apply($secrets)

                     globalThis.bred = { ...globalThis.bred,
                                         Area,
                                         Buf,
                                         Cmd,
                                         Dom,
                                         Ed,
                                         Em,
                                         Ext,
                                         Frame,
                                         Hist,
                                         Loc,
                                         Opt,
                                         Pane,
                                         Place,
                                         Mess,
                                         Mode,
                                         Cut,
                                         Dir,
                                         Exec,
                                         Shell,
                                         Tab,
                                         Win }

                     cb()
                   })
}

function initDoc
(devtools) {
  Mess.say('Building...')
  if (globalThis.bredWin)
    return
  Win.add(globalThis, { devtools })
  globalThis.restartForError.remove()
}

function initMouse
() {
  let x, y, hover, to, target

  function updateHover
  () {
    function getText
    (cmd) {
      if (cmd == 'open link')
        return Cmd.canon(cmd) + ': ' + target.dataset.path
      if (cmd == 'open externally')
        return Cmd.canon(cmd) + ': ' + target.dataset.url
      return Cmd.canon(cmd)
    }

    if (target?.dataset?.hover?.length || target?.dataset?.run?.length) {
      let text

      text = target.dataset.hover || getText(target.dataset.run) || 'ERR'
      // Usually something like Close Demand, so too much info.
      //if (target.dataset.after?.length)
      //  text = text + ', then ' + (getText(target.dataset.after) || 'ERR')
      Tron.acmd('hover.on', [ text ])
      hover = 1
    }
    else if (hover) {
      Tron.acmd('hover.off')
      hover = 0
    }
    to = 0
    target = 0
  }

  function xy
  (e) {
    x = e.pageX
    y = e.pageY
    target = e.target.closest?.('[data-run], [data-hover]') || e.target
    if (to)
      // When the timeout runs updateHover will use the new target.
      return
    updateHover()
    to = setTimeout(updateHover, 360)
  }

  mouse = { get x
            () {
              return x
            },
            get y
            () {
              return y
            } }

  globalThis.document.addEventListener('mousemove', xy)
  globalThis.document.addEventListener('mouseenter', xy)
}

export
function saveAndX
(quit) {
  return new Promise(resolve => {
                       let bufs, count, dones, errs, failed

                       function finish
                       () {
                         let result

                         result = { count,
                                    errs,
                                    failed }
                         if (errs) {
                           Mess.yell(errs + '/' + count + ' saves failed: ' + failed.join(', '))
                           resolve(result)
                           return
                         }
                         Cmd.run(quit ? 'exit' : 'relaunch')
                         resolve(result)
                       }

                       function done
                       (b, err) {
                         if (err) {
                           Mess.yell(err.message || 'Save failed')
                           errs++
                           failed.push(b.name)
                         }
                         else {
                           Mess.say('Saved')
                           dones++
                         }

                         if ((errs + dones) >= count)
                           finish()
                       }

                       bufs = Buf.filter(b => b.file && b.modified)
                       count = bufs.length
                       dones = errs = 0
                       failed = []

                       if (count == 0) {
                         finish()
                         return
                       }

                       bufs.forEach(b => {
                                      if (b.mode?.save)
                                        try {
                                          b.save(err => done(b, err))
                                        }
                                        catch (err) {
                                          done(b, err)
                                        }
                                      else
                                        done(b, new Error('Mode cannot save'))
                                    })
                     })
}

// Escape a value for the quoted string of a CSS attribute selector. A heading
// target may hold a double quote, a backslash or a control character, and
// interpolating it raw into `[data-target="..."]` makes an invalid selector, so
// querySelector throws instead of finding the heading.
function cssAttr
(value) {
  return String(value)
    .replace(/[\\"\x00-\x1f\x7f]/g, ch => '\\' + ch.charCodeAt(0).toString(16) + ' ')
}

export
function initCmds
() {
  function switchToTab
  (i) {
    let t

    t = Tab.getByIndex(Win.current().main, i)
    if (t)
      t.show()
  }

  function defAt
  (l, col) { // 1 indexed
    if (typeof l == 'string') {
      let end

      if (l.length == 0)
        return 0
      if (col == 0)
        return 0
      col--
      // mv back over word chars to get start
      while (1)
        if (/[._a-zA-Z0-9]/.test(l[col])) {
          if (col == 0)
            break
          col--
        }
        else {
          col++
          break
        }

      l = l.slice(col)
      col = 0
      end = l.length
      // mv forward over word chars to get end
      while (1)
        if (/[._a-zA-Z0-9]/.test(l[col])) {
          col++
          if (col == end)
            break
        }
        else
          break

      return l.slice(0, col)
    }
    return 0
  }

  function incrFont
  (incr) { // in px
    let px

    incr = incr || 1

    px = parseFloat(globalThis.getComputedStyle(globalThis.document.documentElement).fontSize)
    globalThis.document.documentElement.style.fontSize = (px + incr) + 'px'
    Opt.set('core.fontSize', (px + incr))
  }

  function quitOrRestart
  (quit) {
    let mods, verb

    function askFiles
    () {
      if (mods.length == 0) {
        Cmd.run(quit ? 'exit' : 'relaunch')
        return
      }
      Prompt.yn('Save these files before ' + verb + '?',
                { icon: 'save',
                  under: divCl('float-files', mods) },
                yes => {
                  if (yes)
                    if (quit)
                      Cmd.run('save and exit')
                    else
                      Cmd.run('save and relaunch')
                  else
                    if (quit)
                      Cmd.run('exit')
                    else
                      Cmd.run('relaunch')
                })
    }

    function askAgents
    () {
      let agents, text

      // A running agent is work the quit throws away, and the buffers to name
      // come from the extension that owns them: js/ has no code state, and an
      // extension that is not loaded answers nothing (the same live lookup
      // open.mjs makes of 'rich' and 'query').
      agents = Ext.get('code')?.busyAgents() || []
      if (agents.length == 0) {
        askFiles()
        return
      }
      text = agents.length == 1 ? 'Agent is busy' : agents.length + ' agents are busy'
      Prompt.yn(text + '. ' + (quit ? 'Quit' : 'Restart') + ' anyway?',
                { icon: 'robot',
                  under: divCl('float-files', agents.map(a => [ divCl('float-f-name', a[0]),
                                                               div(a[1]) ])) },
                yes => {
                  if (yes)
                    askFiles()
                })
    }

    verb = quit ? 'quitting' : 'restarting'
    mods = Buf.filter(b => b.file && b.modified).map(b => [ divCl('float-f-name', b.name),
                                                            div(b.path) ])
    askAgents()
  }

  Cmd.add('click', click)
  Cmd.add('click aux', clickAux)

  Cmd.add('universal argument', () => Cmd.setUniversal())

  Cmd.add('copy', () => {
                    let text

                    text = Win.current().selection.toString()
                    if (text.length)
                      Cut.add(text)
                  })

  Cmd.add('toggle devtools', () => {
                               Tron.cmd1('devtools.toggle', [], err => {
                                                                  if (err)
                                                                    Mess.toss(err)
                                                                })
                             })

  Cmd.add('switch to tab', (u, we) => {
                             let el

                             // The id is on the tab bar (`.tabbar-tab`), not
                             // on whatever cell the pointer landed on: `Em`'s
                             // click handler climbs to the `data-run` ancestor
                             // for *which* command to run and hands `we`
                             // through unchanged, so the command climbs for the
                             // id the same way. `.tabbar-tab-name` is
                             // `pointer-events: none`, so a name click reaches
                             // the bar, but `.tabbar-tab-icon` is a div of its
                             // own -- reading `we.e.target.dataset.id` made a
                             // click on a tab's icon run the right command with
                             // no id, and nothing switched. `we` is absent when
                             // the command runs from the prompt.
                             el = we?.e?.target?.closest?.('[data-id]')
                             if (el?.dataset.id) {
                               let tab

                               tab = Tab.get(Win.current().main, el.dataset.id)
                               if (tab)
                                 tab.show()
                               else
                                 Mess.toss('tab missing')
                             }
                           })

  Cmd.add('add tab', () => {
                       let tab, buf, p

                       p = Pane.current()
                       buf = p.buf
                       tab = Tab.add(p.win.main)
                       Css.expand(p.win.main.tabbar)
                       p = tab.pane()
                       p.setBuf(buf)
                     })

  Cmd.add('close tab', (u, we) => {
                         let id, tab, area

                         // The click's id is on the element, not on the event:
                         // `Em` hands the command the wrapped event, so `we.e`
                         // is the DOM event and the x clicked is
                         // `we.e.target`. Reading `we.e.dataset` found nothing,
                         // so every x fell back to Tab.current and clicking a
                         // background tab's x closed the current tab. `we` is
                         // also absent when the command is run from the prompt.
                         id = we?.e?.target?.dataset?.tabid
                         area = Win.current().main
                         if (id)
                           tab = Tab.get(area, id)
                         else
                           tab = Tab.current(area)
                         // A click can outlive its tab: the x is still in the
                         // DOM when the tab it names has gone. That used to
                         // fall through `Tab.get(...) || Mess(...)`, and `Mess`
                         // is a namespace, not a function, so the command threw
                         // instead of doing nothing.
                         if (tab == undefined)
                           Mess.warn('Tab missing')
                         else if (tab.close())
                           Css.retract(area.tabbar)
                       })

  Cmd.add('switch to tab 1', () => switchToTab(0))
  Cmd.add('switch to tab 2', () => switchToTab(1))
  Cmd.add('switch to tab 3', () => switchToTab(2))
  Cmd.add('switch to tab 4', () => switchToTab(3))
  Cmd.add('switch to tab 5', () => switchToTab(4))
  Cmd.add('switch to tab 6', () => switchToTab(5))
  Cmd.add('switch to tab 7', () => switchToTab(6))
  Cmd.add('switch to tab 8', () => switchToTab(7))
  Cmd.add('switch to tab 9', () => switchToTab(8))

  Cmd.add('select', () => {
                      let view, el

                      view = View.current()
                      el = view?.point?.over()
                      if (el && el.dataset.run)
                        Cmd.run(el.dataset.run, view.buf, 0, { e: { target: el } })
                    })

  Cmd.add('toggle frame right', () => {
                                  let closing, win, currentTab

                                  win = Win.current()
                                  currentTab = Tab.current(win.main)
                                  closing = Css.has(currentTab.frameRight.el, 'retracted') == 0
                                  if (closing) {
                                    currentTab._savedRightState = []
                                    currentTab.framesRight.forEach((fr, i) => {
                                                                     if (Css.has(fr.el, 'retracted') == 0)
                                                                       currentTab._savedRightState.push(i)
                                                                   })
                                    Tab.forEach(win.main, tab => {
                                                            tab.frame1.focus()
                                                            tab.framesRight.forEach(fr => fr.retract())
                                                          })
                                    currentTab.frame1.focus()
                                    Css.remove(win.frameToggleR, 'mini-frame-open')
                                  }
                                  else {
                                    let saved

                                    saved = currentTab._savedRightState || [ 0 ]
                                    Tab.forEach(win.main, tab => {
                                                            saved.forEach(i => tab.framesRight[i]?.expand())
                                                          })
                                    Css.add(win.frameToggleR, 'mini-frame-open')
                                  }
                                })

  Cmd.add('toggle frame left', () => {
                                 let closing, win, currentTab

                                 win = Win.current()
                                 currentTab = Tab.current(win.main)
                                 closing = Css.has(currentTab.frameLeft.el, 'retracted') == 0
                                 if (closing) {
                                   Tab.forEach(win.main, tab => {
                                                           tab.frame1.focus()
                                                           tab.frameLeft.retract()
                                                         })
                                   currentTab.frame1.focus()
                                   Css.remove(win.frameToggleL, 'mini-frame-open')
                                 }
                                 else {
                                   Tab.forEach(win.main, tab => {
                                                           tab.frameLeft.expand()
                                                         })
                                   Css.add(win.frameToggleL, 'mini-frame-open')
                                 }
                               })

  Cmd.add('close menu', () => {
                          Win.current().menu.close()
                        })

  Cmd.add('open menu', () => {
                         Win.current().menu.open()
                       })

  Cmd.add('toggle menu', () => {
                           Win.current().menu.toggle()
                         })

  Cmd.add('minimize', () => {
                        Tron.cmd1('win.minimize')
                      })

  Cmd.add('toggle maximize', () => {
                               Tron.cmd1('win.maximize.toggle')
                             })

  Cmd.add('close window', () => {
                            Tron.cmd1('win.close')
                          })

  Cmd.add('open menu item', (u, we) => {
                              if (we?.e?.target?.dataset?.menu) {
                                let el

                                el = globalThis.document.querySelector('#' + we.e.target.dataset.menu)
                                if (el) {
                                  let parent

                                  Win.current().menu.fill(el)
                                  parent = el.parentNode
                                  if (Css.has(parent, 'bred-open')) {
                                    Win.current().menu.close()
                                    Css.remove(parent, 'bred-open')
                                  }
                                  else {
                                    Win.current().menu.open0()
                                    Css.add(parent, 'bred-open')
                                  }
                                }
                                else
                                  Mess.warn('menu missing el')
                              }
                              else
                                Mess.warn('missing data-menu')
                            })

  Cmd.add('context menu', (u, we) => {
                            let win

                            if (we?.e == undefined)
                              return
                            we.e.preventDefault()
                            win = Win.current()
                            win.context.open(we, () => {
                                                   let x, y, rect

                                                   x = we.e.x
                                                   y = we.e.y
                                                   win.lastContextClick = { x, y }
                                                   rect = win.context.el.getBoundingClientRect()
                                                   if ((rect.height + y) > win.window.innerHeight)
                                                     y = win.window.innerHeight - rect.height - 10
                                                   if ((rect.width + x) > win.window.innerWidth)
                                                     x = win.window.innerWidth - rect.width - 10
                                                   win.lastContext = { x, y }
                                                   win.context.el.style.left = x + 'px'
                                                   win.context.el.style.top = y + 'px'
                                                 })
                          })

  Cmd.add('inspect element', (u, we) => {
                               let x, y

                               if (we?.e) {
                                 let win

                                 win = Win.current()
                                 x = win.lastContextClick?.x ?? 0
                                 y = win.lastContextClick?.y ?? 0
                               }
                               else {
                                 x = mouse.x
                                 y = mouse.y
                               }
                               Tron.cmd('devtools.inspect', [ x, y ], err => {
                                                                        if (err) {
                                                                          Mess.yell('inspect element: ' + err.message)
                                                                          return
                                                                        }
                                                                      })
                             })

  Cmd.add('goto definition', () => {
                               let view, l, pos, def, ctag

                               view = View.current()
                               l = view.line
                               pos = view.pos
                               def = defAt(l, pos.col)
                               ctag = Ed.getCTag(def)
                               if (ctag)
                                 Pane.open(ctag.path, 1, v => {
                                                           let ret

                                                           ctag.regex || Mess.toss('Ctag missing regex')
                                                           ret = Ed.vfind(v,
                                                                          ctag.regex,
                                                                          0,
                                                                          { skipCurrent: 0,
                                                                            backwards: 0,
                                                                            wrap: 0,
                                                                            caseSensitive: 0,
                                                                            wholeWord: 0,
                                                                            regExp: 1,
                                                                            reveal: 2 })
                                                           ret || Mess.yell('Failed search for ' + ctag.regex)
                                                         })
                               else
                                 Mess.yell('Missing: ' + def)
                             })

  Cmd.add('goto bred', () => Pane.open(Loc.appDir().path))
  Cmd.add('goto home', () => Pane.open(Loc.home()))

  Cmd.add('evaluate expression', () => {
                                 })

  Cmd.add('open externally', (u, we) => {
                               let el, url

                               el = we?.e?.target?.closest?.('[data-url]') || we?.e?.target
                               url = el?.dataset.url?.trim()
                               if (url)
                                 if (url.startsWith('#')) {
                                   let p, target

                                   p = Pane.current()
                                   target = p.view.ele?.querySelector('[data-target="' + cssAttr(url.slice(1)) + '"]')
                                   if (target)
                                     target.scrollIntoView()
                                   else
                                     Mess.yell('Missing target')
                                 }
                                 else
                                   Tron.cmd('shell.open', [ url ], err => {
                                                                     if (err) {
                                                                       Mess.yell('shell.open: ' + err.message)
                                                                       return
                                                                     }
                                                                   })
                               else
                                 Mess.say('Target missing URL')
                             })

  Cmd.add('open link', (u, we) => {
                         let el

                         el = we?.e?.target?.closest?.('[data-path]') || we?.e?.target
                         if (el?.dataset.path)
                           Open.link(el.dataset.path,
                                     el.dataset.line)
                         else
                           Mess.say('Target missing path')
                       })

  Cmd.add('open link in new tab', (u, we) => {
                                    let el

                                    el = we?.e?.target?.closest?.('[data-path]') || we?.e?.target
                                    if (el?.dataset.path)
                                      Open.link(el.dataset.path,
                                                el.dataset.line,
                                                1)
                                    else
                                      Mess.say('Target missing path')
                                  })

  Cmd.add('open link in other pane', (u, we) => {
                                       let el

                                       el = we?.e?.target?.closest?.('[data-path]') || we?.e?.target
                                       if (el?.dataset.path) {
                                         Pane.nextOrSplit()
                                         Open.link(el.dataset.path,
                                                   el.dataset.line)
                                       }
                                       else
                                         Mess.say('Target missing path')
                                     })

  Cmd.add('say', () => Mess.say('Test of Mess.say'))
  Cmd.add('warn', () => Mess.warn('Test of Mess.warn'))
  Cmd.add('yell', () => Mess.yell('Test of Mess.yell'))

  Cmd.add('cancel', () => {
                      Win.current().menu.close()
                      Pane.cancel()
                    })

  Cmd.add('recenter', () => Pane.recenter())

  Cmd.add('backward', () => View.current().backward())
  Cmd.add('forward', () => View.current().forward())
  Cmd.add('line end', () => View.current().lineEnd())
  Cmd.add('line start', () => View.current().lineStart())
  Cmd.add('buffer end', () => View.current().bufEnd())
  Cmd.add('buffer start', () => View.current().bufStart())
  Cmd.add('next line', () => View.current().lineNext())
  Cmd.add('previous line', () => View.current().linePrev())

  Cmd.add('parent', () => {
                      let dir, view

                      view = View.current()
                      dir = view.buf.dir
                      if (dir)
                        dir = Loc.make(dir)
                      else {
                        Mess.say('Missing dir, going home')
                        dir = Loc.make(Loc.home())
                      }

                      if (dir.path)
                        Dir.add(Pane.current(), dir.path, view.buf.file)
                      else
                        Mess.yell('parent: Missing dir')
                    })

  Cmd.add('view url at point', () => {
                                 let view, l, pos, url

                                 view = View.current()
                                 l = view.line
                                 pos = view.pos
                                 pos = pos.col
                                 url = U.urlAt(l, pos)
                                 if (url?.protocol == 'file:')
                                   Pane.open(url.pathname)
                                 else if (url)
                                   Tron.cmd('shell.open', [ url.href ], err => err && Mess.yell('shell.open: ' + err.message))
                                 else
                                   Mess.say('Point must be over an URL')
                               })

  Cmd.add('scroll up', () => {
                         let el

                         el = View.current().ele
                         el = el.querySelector('.bred-scroller') || el.parentNode
                         el.scrollTo({ top: el.scrollTop - (el.clientHeight * 0.9),
                                       left: 0,
                                       behavior: 'auto' })
                       })

  Cmd.add('scroll down', () => {
                           let el

                           el = View.current().ele
                           el = el.querySelector('.bred-scroller') || el.parentNode
                           el.scrollTo({ top: el.scrollTop + (el.clientHeight * 0.9),
                                         left: 0,
                                         behavior: 'auto' })
                         })

  Cmd.add('zoom in', () => incrFont())
  Cmd.add('zoom out', () => incrFont(-1))

  Cmd.add('easy split', () => {
                          if (Pane.length() < 2) {
                            Pane.split()
                            return
                          }
                          Pane.max()
                          return
                        })

  Cmd.add('pane next or split', () => {
                                  Pane.nextOrSplit()
                                })

  Cmd.add('split', () => {
                     Pane.split()
                   })

  Cmd.add('pane close', () => {
                          let win, f

                          win = Win.current()
                          f = Frame.current(Tab.current(win.main))
                          if (f.panes.length <= 1) {
                            if (f == f.tab.frameLeft) {
                              Tab.forEach(win.main, tab => tab.frameLeft.retract())
                              Css.remove(win.frameToggleL, 'mini-frame-open')
                              f.tab.frame1.focus()
                              return
                            }
                            if (f == f.tab.frameRight) {
                              Tab.forEach(win.main, tab => tab.framesRight.forEach(fr => fr.retract()))
                              Css.remove(win.frameToggleR, 'mini-frame-open')
                              f.tab.frame1.focus()
                              return
                            }
                            Mess.yell('Only pane')
                            return
                          }
                          Pane.current().close()
                        })

  Cmd.add('pane max', () => {
                        let win, f, currentTab

                        win = Win.current()
                        currentTab = Tab.current(win.main)
                        f = Frame.current(currentTab)
                        if (f.panes.length <= 1) {
                          if (Css.has(currentTab.frameLeft.el, 'retracted')
          && Css.has(currentTab.frameRight.el, 'retracted')) {
                            Tron.cmd1('devtools.close', [], err => {
                                                              if (err)
                                                                Mess.yell(err.message)
                                                            })
                            return
                          }
                          Tab.forEach(win.main, tab => tab.frameLeft.retract())
                          Tab.forEach(win.main, tab => tab.framesRight.forEach(fr => fr.retract()))
                          Css.remove(win.frameToggleL, 'mini-frame-open')
                          Css.remove(win.frameToggleR, 'mini-frame-open')
                          return
                        }
                        Pane.max()
                      })

  Cmd.add('new window', () => {
                          let windowProxy

                          windowProxy = globalThis.window.open('', 'bred:win/' + uuidv4())
                          windowProxy || Mess.yell('Error')
                        })

  Cmd.add('bury', () => {
                    Pane.bury()
                  })

  Cmd.add('close buffer', (u, we) => {
                            let p

                            if (we?.e && (we?.e instanceof globalThis.MouseEvent))
                              if (we.e.button == 0)
                                // A menu item is outside every pane, so its
                                // parent has no `.pane`: fall back to the
                                // current pane rather than reading p.buf from
                                // the undefined result.
                                p = Pane.holding(we.e.target?.parentNode?.querySelector?.('.pane')) || Pane.current()
                              else
                                return
                            else
                              p = Pane.current()

                            if (p.buf)
                              if (p.buf.file && p.buf.modified)
                                Prompt.yn('Save buffer before closing?',
                                          { icon: 'save', nest: 1 },
                                          yes => {
                                            if (yes)
                                              Cmd.runMo('save', 'ed', 1, {}, err => {
                                                                               if (err)
                                                                                 Mess.toss(err)
                                                                               p.buf.remove()
                                                                             })
                                            else
                                              p.buf.remove()
                                          })
                              else
                                p.buf.remove()
                          })

  Cmd.add('close demand', () => {
                            Prompt.close()
                          })

  Cmd.add('relaunch', () => {
                        Tron.cmd1('restart', [], err => {
                                                   if (err)
                                                     Mess.toss(err)
                                                   Mess.yell('Waiting for restart...')
                                                 })
                      })

  Cmd.add('exit', () => {
                    Tron.cmd('quit', [], err => {
                                           if (err) {
                                             Mess.yell('quit: ' + err.message)
                                             return
                                           }
                                         })
                  })

  Cmd.add('save and exit', () => saveAndX(1))
  Cmd.add('save and relaunch', () => saveAndX())

  Cmd.add('quit', () => quitOrRestart(1))
  Cmd.add('restart', () => quitOrRestart())

  Cmd.add('throw', () => {
                     Tron.cmd1('test.throw', [], err => {
                                                   if (err) {
                                                     Mess.yell('test.throw: ' + err.message)
                                                     return
                                                   }
                                                 })
                   })

  Cmd.add('toss', () => {
                    Mess.toss('test toss')
                  })

  Cmd.add('show timing', () => {
                           let p, timing, content, total

                           timing = Timing.get()
                           if (timing.length == 0) {
                             Mess.say('No timing data available')
                             return
                           }

                           content = [ 'Phase                  Time' ]
                           total = 0
                           timing.forEach(phase => {
                                            let line

                                            line = phase[0].padEnd(24) + Math.round(phase[2]) + 'ms'
                                            content.push(line)
                                            total += phase[2]
                                          })
                           content.push(''.padEnd(24) + Math.round(total) + 'ms')

                           p = Pane.current()
                           // This buffer is an editor view, not a div: the
                           // `bred-timing-w` wrapper was never written (it is a
                           // comment), and no rule defined it.
                           Ed.make(p,
                                   { name: 'Timing',
                                     dir: p.dir },
                                   view => {
                                     view.buf.file = 'Timing'
                                     view.insert(content.join('\n'))
                                     view.buf.modified = 0
                                     view.buf.addMode('view')
                                   })
                         })

  Cmd.add('show performance', () => {
                                let results

                                results = perf()

                                if (results) {
                                  let p

                                  p = Pane.current()
                                  Ed.make(p,
                                          { name: 'Performance',
                                            dir: p.dir },
                                          view => {
                                            view.buf.file = 'Performance'
                                            view.insert(results.content.join('\n') + '\n')
                                            view.buf.modified = 0
                                            view.buf.addMode('view')
                                          })
                                }
                                else
                                  Mess.yell('Missing performance data')
                              })
}

export
function initSearch
(vfind, spec) { // { Backend, cancel, cleanup, mode }
  let s, mapSearch, lastNeedle, mo

  function cleanup
  () {
    s.st.view.buf.opts.set('core.highlight.occurrences.enabled', s.st.occur)
    spec.cleanup && spec.cleanup(s)

    s.st.mouseFree?.free()
    s.st.searchBar?.remove()
    globalThis.onkeydown = s.st.oldOnKeyDown
    spec.cancel && spec.cancel()
  }

  function searchCancel
  (keepPos) {
    cleanup()
    if (keepPos) {
      s.st.view.marks?.push(spec.Backend?.posToBep(s.st.view, s.st.start))
      if (s.st.needle.length)
        lastNeedle = s.st.needle
    }
    else
      spec.Backend?.vsetPos(s.st.view, s.st.start, 1)

    s.st = 0
  }

  function done
  () {
    if (s.st.needle.length)
      lastNeedle = s.st.needle

    s.st.view.marks?.push(spec.Backend?.posToBep(s.st.view, s.st.start))

    cleanup()
    s.st = 0
  }

  function next
  (skipCurrent) {
    let range

    if ((s.st.needle.length == 0)
        && lastNeedle)
      s.st.needle = lastNeedle

    //vexec(s.st.v, "keyboardQuit")
    range = vfind(s.st.view,
                  s.st.needle,
                  s.st,
                  { skipCurrent,
                    backwards: 0,
                    wrap: 0,
                    caseSensitive: 0,
                    wholeWord: 0,
                    regExp: 0 })
    if (range) {
      s.st.stack.push({ range, needle: s.st.needle, backwards: 0 })
      Css.remove(s.st.echo, 'mini-search-fail')
    }
    else {
      s.st.stack.push({ failed: 1, needle: s.st.needle })
      Css.add(s.st.echo, 'mini-search-fail')
    }

    s.st.echo.innerText = s.st.needle
  }

  function previous
  (skipCurrent) {
    let range

    if ((s.st.needle.length == 0)
        && lastNeedle)
      s.st.needle = lastNeedle

    range = vfind(s.st.view,
                  s.st.needle,
                  s.st,
                  { skipCurrent,
                    backwards: 1,
                    wrap: 0,
                    caseSensitive: 0,
                    wholeWord: 0,
                    regExp: 0 })
    if (range) {
      s.st.stack.push({ range, needle: s.st.needle, backwards: 1 })
      Css.remove(s.st.echo, 'mini-search-fail')
    }
    else {
      s.st.stack.push({ failed: 1, needle: s.st.needle })
      Css.add(s.st.echo, 'mini-search-fail')
    }

    s.st.echo.innerText = s.st.needle
  }

  function removeOneFromSearch
  () {
    if (s.st?.stack?.length) {
      let match, oldNeedle

      s.st.stack.pop()
      if (s.st.stack.length == 0) {
        s.st.needle = ''
        s.st.echo.innerText = ''
        spec.cleanup && spec.cleanup(s)
        spec.Backend?.vsetPos(s.st.view, s.st.start, 1)
        return
      }

      match = s.st.stack.at(-1)

      oldNeedle = s.st.needle
      s.st.needle = match.needle
      s.st.echo.innerText = s.st.needle

      spec.Backend?.setDecorMatch(s.st, s.st.view, match.range)
      if (oldNeedle == s.st.needle) {
        // removed a match that was added with 'search * again', so the decor is the same
      }
      else
        spec.Backend?.setDecorAll(s.st, s.st.view, s.st.needle, { regExp: s.st.regExp, caseSensitive: s.st.caseSensitive })

      if (match.range) {
        let bep

        bep = match.backwards ? match.range.startBep : match.range.endBep
        spec.Backend?.vsetBep(s.st.view, bep, 1)
      }

      if (match.failed)
        Css.add(s.st.echo, 'mini-search-fail')
      else
        Css.remove(s.st.echo, 'mini-search-fail')
    }
  }

  function addCharToSearch
  (u, we) {
    if (we?.e?.key == undefined)
      return
    if (s.st) {
      let match

      s.st.needle += we.e.key
      match = s.st.stack?.at(-1)
      if (match?.range)
        if (s.st.backward) {
          let bep

          bep = match.range.endBep
          bep = spec.Backend?.vbepIncr(s.st.view, bep)
          spec.Backend?.vsetBep(s.st.view, bep)
        }
        else
          spec.Backend?.vsetBep(s.st.view, match.range.startBep)

      if (s.st.backward)
        previous(0)
      else
        next(0)
    }
  }

  function addWordToSearch
  () {
    if (s.st) {
      let needleRe, range, match

      if (s.st.needle.length == 0)
        s.st.needle = ''

      // about to search forward
      match = s.st.stack?.at(-1)
      if (match?.range)
        spec.Backend?.vsetBep(s.st.view, match.range.startBep)

      needleRe = Ed.escapeForRe(s.st.needle) + '[^a-zA-Z0-9]*[a-zA-Z0-9]+'
      range = vfind(s.st.view,
                    needleRe,
                    s.st,
                    { skipCurrent: 0,
                      backwards: 0,
                      wrap: 0,
                      caseSensitive: 0,
                      wholeWord: 0,
                      regExp: 1 })
      if (range) {
        s.st.needle = range.text
        s.st.stack.push({ range, needle: s.st.needle, backwards: 0 })
        s.st.echo.innerText = s.st.needle
      }
    }
  }

  function search
  (backward) {
    let oldOnKeyDown, p, view, wes

    if (s.st) {
      s.st = 0
      return
    }

    p = Pane.current()

    view = spec.view ? spec.view(p) : View.current(p)

    s.st = { stack: [],
             caseSensitive: 0,
             regExp: 0 }
    s.st.win = p.win
    s.st.view = view
    s.st.needle = ''
    s.st.start = view.buf.mode?.pos ? view.pos : view.point.bep()
    s.st.backward = backward
    s.st.mouseFree = View.onMouseDown((v, e) => {
                                        if (e.button == 0 && s.st)
                                          searchCancel(1)
                                      })

    s.st.echo = divCl('mini-echo')
    s.st.searchBar = divCl('bred-search-w',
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
                             s.st.echo ])
    view.elPane?.parentNode?.querySelector(':scope > .bred-overlay-w > .bred-overlay')?.prepend(s.st.searchBar)

    oldOnKeyDown = globalThis.onkeydown
    s.st.oldOnKeyDown = oldOnKeyDown

    wes = []
    s.st.occur = s.st.view.buf.opts.get('core.highlight.occurrences.enabled')
    s.st.view.buf.opts.set('core.highlight.occurrences.enabled', 0)
    globalThis.onkeydown = e => {
                             let we

                             if ([ 'Alt', 'Control', 'CapsLock', 'Shift' ].includes(e.key))
                             // see note at top of em.look1
                               return

                             we = { mouse: 0, e }
                             // if in search em then do that
                             // else if in old em then cancel search and do that
                             wes.push(we)
                             mapSearch.look(wes, to => {
                                                   if (to) {
                                                     e.preventDefault()

                                                     if (to.ons)
                                                     // map
                                                       return

                                                     // cmd
                                                     wes = []
                                                     Cmd.run(to, s.st.view?.buf, 1, we)
                                                     return
                                                   }

                                                   // empty/error
                                                   // if in regular em then exit and run the original handler
                                                   Em.look(wes, 0, s.st.view?.buf, (map, to2) => {
                                                                                     // Simple because only want to know if there's a binding.
                                                                                     if (to2) { // cmd/map
                                                                                       searchCancel(1)
                                                                                       oldOnKeyDown(e)
                                                                                     }
                                                                                   })
                                                 })
                           }
  }

  spec = spec || {}
  mo = spec.mode

  s = { s: 0, // state
        search,
        addCharToSearch,
        addWordToSearch,
        removeCharFromSearch: removeOneFromSearch,
        next,
        previous,
        done,
        cancel: searchCancel }

  mapSearch = Em.make(spec.emName)

  Cmd.add('find', () => search(0), mo)
  Cmd.add('search forward', () => search(0), mo)
  Cmd.add('search backward', () => search(1), mo)
  Cmd.add('add char to search', addCharToSearch, mo)
  Cmd.add('add word to search', addWordToSearch, mo)
  Cmd.add('remove char from search', () => removeOneFromSearch(), mo)
  Cmd.add('search cancel', () => searchCancel(), mo)
  Cmd.add('search forward again', () => next(1), mo)
  Cmd.add('search backward again', () => previous(1), mo)
  Cmd.add('search done', () => done(), mo)

  Em.on('C-r', 'search backward', mo)
  Em.on('C-s', 'search forward', mo)

  for (let i = 32; i <= 127; i++)
    Em.on(String.fromCharCode(i), 'add char to search', mapSearch)
  Em.on('Enter', 'search done', mapSearch)
  Em.on('Backspace', 'remove char from search', mapSearch)

  Em.on('C-g', 'search cancel', mapSearch)
  Em.on('Escape', 'search cancel', mapSearch)
  Em.on('C-s', 'search forward again', mapSearch)
  Em.on('C-r', 'search backward again', mapSearch)
  Em.on('C-w', 'add word to search', mapSearch)

  return s
}

export
function initDivSearch
() {
  function vfind
  (view, needle, decorParent,
   // { backwards,
   //   caseSensitive,
   //   regExp,
   //   skipCurrent,
   //   wrap,
   //   stayInPlace }
   spec) {
    // A div range carries a bep at each end, so a phrase that crosses an
    // inline element has its two ends in different text nodes.
    return view.point.search(needle, spec)
  }

  initSearch(vfind,
             { Backend:
               { // positions are { node, offset }
                 posToBep
                 (view, bep) {
                   return bep
                 },
                 vsetBep
                 (view, bep) {
                   view.point.setAt(bep)
                 },
                 vsetPos
                 (view, bep) {
                   view.point.setAt(bep)
                 },
                 vbepIncr
                 (view, bep) {
                   return { node: bep.node, offset: bep.offset + 1 }
                 } },
               view: p => p.view,
               emName: 'Div: Search' })
}

function initBindings
() {

  Em.on('click', 'click')
  Em.on('click.aux', 'click aux')
  Em.on('context', 'context menu')

  // Keys like PageUp go in the modes (mainly div,browse,ed,view) so that the
  // browse mode WebContentsView gets them (see main-browse.mjs).

  Em.on('C-+', 'zoom in')
  Em.on('C-=', 'zoom in')
  Em.on('C--', 'zoom out')
  Em.on('C-a', 'line start')
  Em.on('C-b', 'backward')
  Em.on('C-e', 'line end')
  Em.on('C-f', 'forward')
  Em.on('C-g', 'cancel')
  Em.on('C-l', 'recenter')
  Em.on('C-n', 'next line')
  Em.on('C-o', 'pane next or split')
  Em.on('C-p', 'previous line')
  Em.on('C-t', 'add tab')
  Em.on('C-u', 'universal argument')
  Em.on('C-v', 'scroll down')
  Em.on('C-x 0', 'pane close')
  Em.on('C-x 1', 'pane max')
  Em.on('C-x 2', 'split')
  Em.on('C-x k', 'close buffer')
  Em.on('C-x C-b', 'bury')
  Em.on('C-x C-c', 'quit')
  Em.on('C-x C-e', 'evaluate line')
  Em.on('C-x C-j', 'parent')
  Em.on('C-x C-z', 'quit')

  Em.on('A-v', 'scroll up')
  Em.on('A-1', 'switch to tab 1')
  Em.on('A-2', 'switch to tab 2')
  Em.on('A-3', 'switch to tab 3')
  Em.on('A-4', 'switch to tab 4')
  Em.on('A-5', 'switch to tab 5')
  Em.on('A-6', 'switch to tab 6')
  Em.on('A-7', 'switch to tab 7')
  Em.on('A-8', 'switch to tab 8')
  Em.on('A-9', 'switch to tab 9')
  Em.on('A-<', 'buffer start')
  Em.on('A->', 'buffer end')
  // A-% names `query replace`, which is added on the Ed mode (js/ed.mjs's
  // `initQr`), so it is bound there rather than here. A root binding is looked
  // up for every buffer, and a div buffer (Dir, Welcome, Messages) has no Ed
  // mode in its stack, so the key resolved to a name `Cmd.run` could not find
  // and only warned -- ch272, and the same shape as ch265/ch267.
  Em.on('A-g d', 'goto definition')
  Em.on('A-g e', 'goto bred')
  Em.on('A-g h', 'goto home')
}

export
function handleMouse
(name, e) {
  let buf, pane, target, view

  target = globalThis.document.elementFromPoint(e.clientX, e.clientY)
  view = Pane.holding(target)?.view
  // A context menu item is not inside a pane, so the click point names none and
  // `view` is undefined. The menu remembers the pane it was opened on (context
  // in js/win.mjs), and an item picked from it belongs to that pane's buffer,
  // not to whichever pane happens to be current. Resolving it here rather than
  // in js/Em.mjs keeps Win out of Em's imports: Em is imported by Win.
  if (target?.closest?.('.bred-context'))
    pane = Win.current().context?.pane
  buf = pane?.buf || view?.buf
  Em.handle({ mouse: 1, name, e, buf },
            view)
}

// Where the mouse went down, for telling a click from the mouseup that ends a
// drag. A press of a few pixels is a click; anything further selected text.
let pressX, pressY

export
function mouseDown
(e) {
  pressX = e.clientX
  pressY = e.clientY
}

function dragged
(e) {
  return (Math.abs(e.clientX - pressX) > 3) || (Math.abs(e.clientY - pressY) > 3)
}

// A press and release that share an ancestor is a click however far the mouse
// travelled between them, so selecting text in the echo bar ran the bar's own
// command (`messages`) on mouseup, and the same for any `data-run` under the
// release point. A gesture that moved is a drag: it selected, it did not pick.
export
function handleClick
(e) {
  if (((e.type == 'click') || (e.type == 'auxclick')) && dragged(e))
    return
  if (e.button == 0) {
    // main button
    if ((e.target.tagName == 'INPUT')
        && (e.target.getAttribute('type') == 'color'))
      // special case for color picker
      return
    if (e.target.closest?.('[data-native]'))
      // native control, eg a checkbox the ui handles itself
      return
    handleMouse('click', e)
  }
  else if (e.button == 1)
    // aux button (usually wheel/middle)
    handleMouse('click.aux', e)
}

function initHandlers
() {

  function handleKeyDown
  (e) {
    let view

    view = View.current()
    Em.handle({ mouse: 0, e, buf: view?.buf },
              view)
  }

  function handleWheel
  (e) {
    //handleMouse('wheel', e)
    if (e.ctrlKey) {
      e.preventDefault()
      if (e.deltaY < 0)
        Cmd.run('zoom in')
      else
        Cmd.run('zoom out')
    }
  }

  Primary.watch(globalThis.document,
                str => Tron.cmd1('clip.select', [ str ]))

  globalThis.onauxclick = handleClick
  globalThis.onclick = handleClick
  globalThis.oncontextmenu = e => handleMouse('context', e)
  globalThis.onkeydown = handleKeyDown
  globalThis.onmousedown = mouseDown
  globalThis.onpaste = handleClick
  globalThis.onwheel = handleWheel
}

function initTest
() {
  let mo

  function divW
  () {
    return divCl('test_buffer-ww', divCl('test_buffer-w bred-surface', ''))
  }

  function vinit
  (view, spec, cb) {
    let w, alpha

    function clr
    (c) {
      return div('--clr-' + c, '', { style: 'color: var(--clr-' + c + ');' })
    }

    function clrName
    (c) {
      return div('--clr-' + c, '')
    }

    function clrs
    (cbClr) {
      return [ cbClr('text'),
               cbClr('text-light'),
               cbClr('fill'),
               cbClr('light'),
               cbClr('nb3'),
               cbClr('nb0'),
               cbClr('emph'),
               cbClr('syntax5'),
               cbClr('syntax4'),
               cbClr('syntax3'),
               cbClr('syntax2'),
               cbClr('syntax1'),
               cbClr('syntax0'),
               cbClr('point'),
               cbClr('point-border'),
               cbClr('point-current'),
               cbClr('scroll'),
               cbClr('scroll-fill') ]
    }

    function sol
    (c) {
      return div('--theme-clr-' + c, '', { style: 'color: var(--theme-clr-' + c + ');' })
    }

    function solName
    (c) {
      return div('--theme-clr-' + c, '')
    }

    function colors
    (cbSol, cbClr) {
      return [ cbSol('base03'),
               cbSol('base02'),
               cbSol('base01'),
               cbSol('base00'),
               cbSol('base1'),
               cbSol('base2'),
               cbSol('base3'),
               cbSol('yellow'),
               cbSol('orange'),
               cbSol('red'),
               cbSol('magenta'),
               cbSol('violet'),
               cbSol('blue'),
               cbSol('cyan'),
               cbSol('green'),
               clrs(cbClr) ]
    }

    function design
    (dark) {
      return [ div(div([ 'Text containing ',
                         span('some words',
                              dark ? 'onfill' : '',
                              { 'data-run': 'yell' }),
                         ' that you can click.' ])),
               div(div([ 'A button: ', button([ span('y', 'key'), 'ell' ],
                                              dark ? 'onfill' : '',
                                              { 'data-run': 'yell' }) ])),
               div([ 'A control: ', divCl('mini-panel',
                                          divCl('mini-icon' + (dark ? ' onfill' : ''),
                                                img('img/split.svg', 'Split', 'filter-clr-text'),
                                                { 'data-run': 'easy split' })) ]),
               div([ 'An icon: ', divCl('mini-panel',
                                        divCl('mini-icon' + (dark ? ' onfill' : ''),
                                              img(Icon.modePath('dir'), 'Dir', 'filter-clr-text'))) ]),
               div([ 'Dir nav: ', divCl('nav-dir', Dir.nav(Loc.home(), 'select dir')) ]) ]
    }

    w = view.ele.firstElementChild.firstElementChild
    w.innerHTML = ''

    alpha = []
    for (let code = 'A'.charCodeAt(0); code <= 'Z'.charCodeAt(0); code++)
      alpha.push(String.fromCharCode(code))

    append(w,
           divCl('test_buffer-1',
                 [ 'This is a DIV.',
                   Dom.create('ol',
                              [ Dom.create('li', [ span('Splitting the pane', 'bold', { 'data-run': 'split' }), ' shows the same buffer in both panes.' ]),
                                Dom.create('li', [ 'Any change to the buffer in one pane should show in the other pane.' ]),
                                Dom.create('li', [ 'Running ',
                                                   span('Test Buffer', 'bold', { 'data-run': 'test buffer' }),
                                                   ' again creates a new buffer.  You can look in the ',
                                                   span('buffer list', 'bold', { 'data-run': 'Buffers' }),
                                                   ' to confirm that multiple versions exist.' ]) ]) ]),
           divCl('test_buffer-2', [ 'This is also a DIV.',
                                    divCl('test_buffer-circle') ]),
           divCl('test_buffer-nested-div'),
           divCl('test_buffer-nested-js'),
           // Size is view state (like scroll position), not buffer state, so
           // each pane resizes independently; a new split starts from the
           // cloning view's size.
           divCl('test_buffer-3', div('This can be resized.  The size is view state, like scroll position, not buffer state, so each pane resizes independently.')),
           divCl('test_buffer-4', divCl('test_buffer-center',
                                        'Click to change.',
                                        { 'data-run': 'move' })),
           divCl('test_buffer-icons', [ divCl('test_buffer-icons-h', 'Icons'),
                                        divCl('test_buffer-icons-w',
                                              [ divCl('test_buffer-icon',
                                                      img(Icon.path('thinking.active'), 'Thinking', 'filter-clr-text')),
                                                divCl('test_buffer-icon',
                                                      img(Icon.path('thinking.zen'), 'Zen', 'filter-clr-text')) ]) ]),
           // `dark` is a rule (it sets the fill background) and drives design(1)'s
           // `onfill`; `light` never was one. The plain section is already the
           // light appearance, so the name declared nothing and nothing read it.
           divCl('test_buffer-des', [ divCl('test_buffer-des-h', 'Design'),
                                      Dom.create('hr'),
                                      divCl('test_buffer-des-section', design()),
                                      divCl('test_buffer-des-section dark', design(1)),
                                      divCl('test_buffer-des-three',
                                            [ divCl('test_buffer-des-section', colors(solName, clrName)),
                                              divCl('test_buffer-des-section', colors(sol, clr)),
                                              divCl('test_buffer-des-section dark', colors(sol, clr)) ]) ]),
           // The color picker section: a plain block, like every other section
           // in this buffer that carries its own rule. `test_buffer-picker` was
           // never styled -- `test_buffer-des`, its sibling heading, is -- so the
           // name bought nothing.
           div([ divCl('test_buffer-des-h', 'Color Picker'),
                 div('#red;'),
                 div('#FF0000;'),
                 div('#ff0000;') ]),
           divCl('test_buffer-alpha', [ div("Here's the alphabet to fill some space:"),
                                        Dom.create('hr'),
                                        alpha.map(ch => divCl('test_buffer-alpha-ch', ch)),
                                        Dom.create('hr') ]),
           divCl('test_buffer-end', 'The End.'))

    if (cb)
      cb(view)
  }

  function nestBufs
  (view) {
    let nestedDivBuf, divContainer, divParent, nestedBuf, container, jsParent

    nestedDivBuf = view.buf.vars('Test Buffer')?.nestedDivBuf
    if (nestedDivBuf) {
      // ok
    }
    else {
      nestedDivBuf = Buf.add('Nested DIV', 'div',
                             divCl('bred-surface', 'Hello from a nested DIV buffer'),
                             view.buf.dir)
      view.buf.vars('Test Buffer').nestedDivBuf = nestedDivBuf
    }
    divContainer = divCl('bred-nested-pane-w', [], { 'data-bred-nested-buf-id': nestedDivBuf.id })
    divParent = view.ele.querySelector('.test_buffer-nested-div')
    if (divParent)
      append(divParent, divContainer)
    else
      Mess.log('divParent missing')
    view.buf.nest(nestedDivBuf)

    nestedBuf = view.buf.vars('Test Buffer')?.nestedBuf
    if (nestedBuf) {
      // ok
    }
    else {
      nestedBuf = Buf.add('Nested JS', 'ed', Ed.divW(view.buf.dir, 'test.js'), view.buf.dir)
      nestedBuf.append('function hello() {\n  console.log(\'hi\'")\n}\n')
      view.buf.vars('Test Buffer').nestedBuf = nestedBuf
    }
    container = divCl('bred-nested-pane-w', [], { 'data-bred-nested-buf-id': nestedBuf.id })
    jsParent = view.ele.querySelector('.test_buffer-nested-js')
    if (jsParent)
      append(jsParent, container)
    else
      Mess.log('jsParent missing')
    view.buf.nest(nestedBuf)
  }

  function move
  () {
    let v

    v = View.current()
    v.buf.views.forEach(view => {
                          if (view.ele) {
                            let el

                            el = view.ele.querySelector('.test_buffer-center')
                            Css.toggle(el, 'test_buffer-right')
                          }
                        })
  }

  mo = Mode.add('Test Buffer', { viewInit: vinit })
  Cmd.add('test buffer', () => {
                           let b, p

                           p = Pane.current()
                           b = Buf.add('Test Buffer', 'Test Buffer', divW(), p.dir)
                           b.icon = 'help'
                           b.addMode('view')
                           p.setBuf(b, {}, view => nestBufs(view))
                         })

  Cmd.add('move', move, mo)
}

function initEvalLine
() {
  function evalLine
  () {
    let view, l

    view = View.current()
    l = view.line
    if (l && l.length) {
      let fn

      fn = new Function ('return ' + l)
      Mess.say('Return: ' + fn())
    }
    else if (typeof l == 'string')
      Mess.say('Line empty')
    else
      Mess.say('Line missing')
  }

  Cmd.add('evaluate line', () => evalLine())
}

function initRecent
() {
  let buf

  function divW
  () {
    return divCl('recent-ww',
                 [ divCl('recent-h', 'Recently opened'),
                   divCl('recent-w') ])
  }

  function viewInit
  (view, spec, cb) { // (view)
    Recent.get(0, (err, all) => {
                    let w, co, recents

                    if (err) {
                      Mess.toss(err.message)
                      return
                    }
                    recents = all

                    w = view.ele.querySelector('.recent-w')
                    w.innerHTML = ''

                    co = recents.map(r => divCl('recent-item',
                                                Loc.cleanHref(r.href),
                                                { 'data-run': 'open link',
                                                  'data-runaux': 'open link in new tab',
                                                  'data-path': r.href }))

                    append(w, co)
                    if (cb)
                      cb(view)
                  })
  }

  Mode.add('Recent', { viewInit })

  Cmd.add('Open Recent', () => {
                           let p

                           p = Pane.current()
                           if (buf)
                             p.setBuf(buf, {}, view => viewInit(view))
                           else {
                             buf = Buf.add('Recent', 'Recent', divW(), p.dir)
                             buf.addMode('view')
                             p.setBuf(buf)
                           }
                         })
}

function initFontSize
() {
  let px

  px = Opt.get('core.fontSize')
  if (U.isDefined(px))
    globalThis.document.documentElement.style.fontSize = px + 'px'
}

function initDivMode
() {
  let mo

  mo = Mode.add('Div', {})

  Em.on('Escape', 'cancel', mo)
  Em.on('Enter', 'select', mo)
  Em.on('ArrowUp', 'previous line', mo)
  Em.on('ArrowDown', 'next line', mo)
  Em.on('ArrowLeft', 'backward', mo)
  Em.on('ArrowRight', 'forward', mo)
  Em.on('Home', 'buffer start', mo)
  Em.on('End', 'buffer end', mo)
  Em.on('PageUp', 'scroll up', mo)
  Em.on('PageDown', 'scroll down', mo)
}

function start1
(data) {
  Timing.start('bred.start1')

  Tron.on('thrown', err => {
                      Mess.yell(err.message)
                      if (err.stack)
                        Mess.log(err.stack)
                    })

  Tron.on('socket-open-file', (err, fileData) => {
                                let path

                                path = fileData.path
                                Pane.open(path, 1, view => {
                                                     view.buf.onRemove(() => {
                                                                         Tron.send('socket-file-done', path)
                                                                       })
                                                   })
                              })

  initPackages(data.backend, err => {
                               err && Mess.toss('Init error: ' + err.message)
                               if (start2)
                                 // Timeout so that errors are thrown outside the Tron cb, else backtraces are for ipc.
                                 // Held until the icon probe answers: start2 builds the
                                 // welcome page, the mini bar and the dir listing, and an
                                 // icon built before that answer is a lib/svg path that
                                 // does not load when the README's symlink is absent.
                                 probeIcons(() => setTimeout(() => start2(data.devtools, data.frames)))
                             })

  Loc.appDirSet(data.app)
  Loc.homeSet(data.home || data.app)
  U.homeSet(data.home || data.app)
  Loc.iwdSet(data.cwd || data.app) // initial working dir
  $version = data.version
  $os = data.os
  $skipInit = data.skipInit
  Loc.secretsFileSet(data.secretsFile)
  $secrets = data.secrets
  Loc.configDirSet(data.user)
  Loc.shellSet(data.shell)
  Loc.profileSet(data.profile)

  Ed.initCTags()

  Style.initCss(Mess.yell)
  Timing.stop('bred.start1')
}

// README.md's "Optional: Install Icons" symlinks lib/svg to all-the-icons.el,
// and Icon.path prefers those richer icons while `have` is set. The probe asks
// the main process whether the symlink is really there, and calls `cb` once it
// has the answer -- never before, because every page built during `start2` and
// `start3` embeds `Icon.path` results and a lib/svg path that is not there
// loads as the browser's missing-image indicator.
//
// It used to `setHave(1)` first and fall back in the callback, so the whole of
// the round trip answered "the richer tree is here". The welcome page's two
// theme buttons, the mini bar and the dir listing were built in that window:
// `.buttonDark` showed the broken image (TRY.md entry 3), and so did every
// other icon built before the answer landed.
//
// A probe that fails for a reason other than a missing file -- a permission
// error, a main process that never answers -- must still fall back to the
// shipped icons rather than leave the editor claiming a tree that is not
// there, so the conservative answer is `have = 0`.
//
// It stats the symlink itself rather than a file under it: `lib/svg` is what
// README.md's "Optional: Install Icons" creates, and a path under it can only
// be probed once `have` is set, which is the ordering this exists to avoid.
function probeIcons
(cb) {
  Icon.setHave(0)
  Mess.say('Checking for icons...')
  Tron.cmd('file.stat', 'lib/svg', err => {
                                     // An absent symlink is the ordinary state
                                     // (README's "Optional: Install Icons"), and
                                     // the say reports it and what happens
                                     // instead, so the errno itself is startup
                                     // noise in the log the user reads for faults.
                                     if (err)
                                       Mess.say('Checking for icons... failed, will use img icons')
                                     else {
                                       Icon.setHave(1)
                                       Mess.say('Checking for icons... found')
                                     }
                                     cb()
                                   })
}

function start2
(devtools, frames) {
  let p, tab

  Timing.start('bred.start2')

  initDivMode()
  initCmds()
  initBindings()
  initDoc(devtools)
  initHandlers()
  initTest()
  initDivSearch()
  Browse.init()
  initEvalLine()

  initRecent()

  tab = Tab.current(Win.current().main)
  if (frames.left == 0)
    tab.frameLeft.retract()
  if (frames.right == 0)
    tab.frameRight.retract()
  if (frames.right2 == 0)
    tab.framesRight[1]?.retract()
  if (frames.right3 == 0)
    tab.framesRight[2]?.retract()
  p = Pane.current(tab.frameLeft)
  p.focus()
  Cmd.run('home')
  p = Pane.current(tab.frameRight)
  p.focus()
  Cmd.run('messages')
  p = Pane.current(tab.frame1)
  p.focus()
  Timing.stop('bred.start2')
  Ext.loadAll(name => (name == 'assist') && (frames.right == 1) && Cmd.run('assist'))
  start3(tab)
}

// The user's own extension, `ext/init`, which is how startup code is written:
// it is loaded through the same `Ext.load` as every other extension, from the
// same directory, so it gets `init`/`free`, its commands are owned and taken
// back, and a throw is reported as `Extension: init: init failed: ...`.
//
// Loaded here rather than from `Ext.loadAll` for the order: it runs after every
// other extension, so a binding it makes overrides one an extension set. Its
// absence is normal -- this is a personal extension -- and `--skip-init` is the
// way to start without it.
function loadInit
() {
  let dir, file

  if ($skipInit) {
    Mess.log('Skipping load of your ext/init.')
    return
  }

  dir = Loc.appDir()
  dir.join('ext')
  dir.ensureSlash()
  file = Loc.make(dir.path)
  file.join('init')
  file.join('init.mjs')
  // The file is yours: `ext/init/` is in the repository, the module in it is not
  // (it is gitignored, and most people symlink it from a private checkout). Its
  // absence is therefore the ordinary case, and `Ext.load` would report it as a
  // failed import -- so ask first and say nothing.
  Tron.cmd('file.exists', file.path, (err, data) => {
                                       if (err)
                                         return Mess.log('init: ' + err.message)
                                       if (data?.exists == 0) {
                                         Mess.log("Loading init: missing, that's OK")
                                         return
                                       }
                                       Ext.load(dir, 'init')
                                     })
}

function start3
(tab) {
  Timing.start('bred.start3')
  if (Opt.get('core.welcome.enabled'))
    Cmd.run('welcome')
  Pane.top(tab.frame1).focus()

  Mess.say('Loading init...')
  loadInit()
  Mess.yell('Ready!')
  // The frames have only just been attached, so the startup expand/retract
  // above measured nothing; settle the bar's right toggle now that they have.
  Win.current()?.syncDragSpacer()
  Timing.stop('bred.start3')
}

function start0
() {
  Timing.start('bred.start0')

  Tron.cmd1('paths', [], (err, paths) => {
                           if (err) {
                             Mess.yell('Err getting dirs: ' + err.message)
                             return
                           }

                           // Timeout so that errors are thrown outside the Tron cb, else backtraces are for ipc.
                           setTimeout(() => {
                                        Timing.stop('bred.start0')
                                        start1(paths)
                                      })
                         })
}

function initShared
() {
  let window

  window = globalThis
  window.bred = {}
  window.bred.perf = perf
  if (window.opener) {
    let root

    root = window.opener
    while (root.opener)
      root = root.opener
    window.bred._shared = () => root.bred._shared()
  }
  else {
    let shared

    shared = {}
    window.bred._shared = () => shared
  }
}

// Every renderer window reports an uncaught error to its own message log. This
// runs for the first window and for each one opened with `new window`: they are
// separate documents, and `initNewWindow` is a separate entry point, so an
// assignment made only in `init` left a second window's throw in DevTools and
// out of its Messages buffer.
//
// The bar gets the message and nothing else. It used to get
// `source:line message`, which for a throw put `file:///.../mess.mjs:63` -- the
// `throw` statement, not the cause -- in front of every fault, and the bar is a
// single short line in the top corner. Where the error came from belongs in the
// log, which is what `trace` writes.
export
function initErrorHandler
() {
  globalThis.onerror = (e, source, lineno, colno, err) => {
                         // Mess.toss has already traced, yelled and its message
                         // is in the log: the throw follows the report, so a
                         // second report would only add the throw site.
                         if (err?.tossed)
                           return true
                         Mess.trace(source + ':' + lineno + ' ' + (err?.message || ''))
                         Mess.yell(err?.message || ('Error at ' + source + ':' + lineno))
                         // cancel err
                         return true
                       }
}

// The frame sizes and the positions of the buffers are saved when the window is
// hidden, which is the closest thing the renderer gets to a close. It is a
// per-document handler, so it has to be installed by both entry points: a
// window opened with `new window` is its own document, and an assignment made
// only in `init` left the second window never saving its layout or the
// positions of its buffers.
function initVisibilityHandler
() {
  globalThis.document.onvisibilitychange = () => {
                                             let tab

                                             tab = Tab.current(Win.current().main)
                                             tab.frameLeft.save()
                                             tab.frameRight.save()
                                             tab.framesRight[1]?.save()
                                             Buf.savePoss()
                                           }
}

export
function init
() {
  Timing.init()
  Timing.start('bred.init')
  initShared()
  Opt.init()

  Opt.load(() => {
             initFontSize()

             initErrorHandler()
             initVisibilityHandler()

             initMouse()

             // closest to onclose/onexit
             start0()
           })
  Timing.stop('bred.init')
}

export
function initNewWindow
() {
  // `init()` starts with the same call, and it is what makes `Timing.start`
  // safe: `phases` is a module-level `let` that is undefined until here, and
  // the first `Timing.start` on this path is inside `Opt.load` below. Without
  // it a new window threw out of its own initialiser and never started.
  Timing.init()
  initShared()
  Opt.init()

  Opt.load(() => {
             initFontSize()

             initErrorHandler()
             initVisibilityHandler()
             initMouse()
             start0()
           })
}

export { mouse }

function perf
() {
  let results, viewCounts, tPerf, content

  results = {}

  tPerf = globalThis.tron.perf()
  if (tPerf) {
    results.tronHandlers = Object.keys(tPerf.ons).map(ch => ({ channel: ch,
                                                               count: tPerf.ons[ch].length }))
    results.tronTotal = results.tronHandlers.reduce((sum, h) => sum + h.count, 0)
  }

  results.views = []
  results.buffers = Buf.shared().buffers.map(b => {
                                               let openViews
                                               let closedViews

                                               openViews = 0
                                               closedViews = 0
                                               b.views.forEach(v => {
                                                                 if (v.ele)
                                                                   openViews++
                                                                 else
                                                                   closedViews++
                                                                 results.views.push(v)
                                                               })
                                               return { name: b.name,
                                                        id: b.id,
                                                        mode: b.mode?.key,
                                                        views: openViews,
                                                        closedViews,
                                                        domElements: b.views.reduce((sum, v) => sum + (v.ele?.querySelectorAll('*').length || 0), 0) }
                                             })

  results.domElements = globalThis.document.querySelectorAll('*').length

  results.codeBuffers = results.buffers.filter(b => b.mode == 'code').length
  results.clockBuffers = results.buffers.filter(b => b.mode == 'clock').length

  viewCounts = results.buffers.map(b => b.views)
  results.viewsMin = Math.min(...viewCounts)
  results.viewsMax = Math.max(...viewCounts)
  results.viewsTotal = viewCounts.reduce((a, b) => a + b, 0)
  results.viewsAvg = (results.viewsTotal / viewCounts.length).toFixed(1)

  if (globalThis.performance?.memory) {
    results.memoryUsed = (globalThis.performance.memory.usedJSHeapSize / 1048576).toFixed(1) + ' MB'
    results.memoryTotal = (globalThis.performance.memory.totalJSHeapSize / 1048576).toFixed(1) + ' MB'
    results.memoryLimit = (globalThis.performance.memory.jsHeapSizeLimit / 1048576).toFixed(1) + ' MB'
    results.memoryPercent = ((globalThis.performance.memory.usedJSHeapSize / globalThis.performance.memory.jsHeapSizeLimit) * 100).toFixed(1) + '%'
  }
  else {
    results.memoryUsed = 'N/A'
    results.memoryTotal = 'N/A'
    results.memoryLimit = 'N/A'
    results.memoryPercent = 'N/A'
  }

  content = [ 'Diagnostics',
              '',
              'Memory: ' + results.memoryUsed + ' / ' + results.memoryLimit + ' (' + results.memoryPercent + ')',
              'DOM Elements: ' + results.domElements,
              '',
              'Buffers: ' + results.buffers.length,
              '  Code: ' + results.codeBuffers,
              '  Clock: ' + results.clockBuffers,
              '',
              'Views: ' + results.viewsTotal,
              '  per buffer: min: ' + results.viewsMin + ' max: ' + results.viewsMax + ' avg: ' + results.viewsAvg,
              '',
              'Tron Handlers: ' + results.tronTotal ]

  results.tronHandlers?.forEach(h => {
                                  content.push('  ' + h.channel + ': ' + h.count)
                                })

  content.push('')
  content.push('Buffers:')

  results.buffers.forEach(b => {
                            content.push('  ' + b.id + ' ' + b.name + ': ' + b.domElements + ' elements in ' + b.views + (b.views == 1 ? ' view' : ' views') + (b.closedViews ? ' (+ ' + b.closedViews + ' closed)' : ''))
                          })

  content.push('')
  content.push('Views:')

  results.views.forEach(v => {
                          content.push('  ' + (v.buf?.id || '?') + '.' + v.vid + (v.ele ? '' : ' closed'))
                        })

  Mess.log(content.join('\n'))
  results.content = content
  return results
}
