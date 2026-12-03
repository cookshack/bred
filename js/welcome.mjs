import { append, button, img, div, divCl, span } from './dom.mjs'

import * as Bred from './bred.mjs'
import * as Buf from './Buf.mjs'
import * as Cmd from './cmd.mjs'
import * as Css from './css.mjs'
import * as Icon from './icon.mjs'
import * as Loc from './loc.mjs'
import * as Opt from './opt.mjs'
import * as Pane from './Pane.mjs'
import * as Recent from './recent.mjs'
import * as Win from './win.mjs'

// The commands the welcome page lists, newest first. `hist` is
// `Cmd.hist.items`, which `Hist.add` unshifts into, so index 0 is the command
// used most recently and the list is that array read from the front. The loop
// this replaces asked for `at(-i)`, ie index length-i, which starts at the far
// end: the page showed the ten OLDEST commands, oldest first, and a newer
// command could never appear at all once ten were registered.
export
function recentCommands
(hist, get, limit) {
  let seen, out

  limit = limit || 10
  seen = new Set()
  out = []
  for (let i = 0; i < hist.length; i++) {
    let name, cmd

    name = hist.at(i)
    if (name == 'Universal Argument')
      continue
    if (seen.has(name))
      continue
    cmd = get(name)
    if (cmd) {
      seen.add(name)
      out.push(name)
      if (out.length == limit)
        break
    }
  }
  return out
}

// One mixed list into the page's two sections, each bounded on its own. A row
// is a dir when it is `file://` or an absolute path, and a link when it is
// `http[s]`; anything else (a scheme the page does not open) is left out.
//
// The two sections are filled from one array -- `profile.hist.get` returns dirs
// and links interleaved, newest first -- and the loop this replaces read both
// counters from the same `Array.prototype.every`: it returned `count < 10` after
// a dir, and `every` stops at the first falsy answer, so ten local paths ended
// the scan and every link behind them was never looked at. Ten opened files is
// an ordinary day, so "Recent links" was empty for anyone who worked locally.
// One counter per section is the fix; the limits are independent, as the two
// headings say.
export
function recentSections
(recents, limit) {
  let dirs, links

  limit = limit || 10
  dirs = []
  links = []
  recents.forEach(r => {
                    let href

                    href = r.href
                    if (href.startsWith('file://') || href.startsWith('/')) {
                      if (dirs.length < limit)
                        dirs.push(href)
                      return
                    }
                    if ((href.startsWith('http') || href.startsWith('https')) && (links.length < limit))
                      links.push(href)
                  })
  return { dirs, links }
}

// The label a Recent row shows. `profile.hist.get` also holds directories,
// which js/dir.mjs records with the trailing slash `ensureSlash` leaves
// (`file:///home/matt/project/`), and `Loc.filename` answers 0 for a path that
// ends in '/'. `div(0, ...)` appends no text, so the row was nameless -- and it
// still counted against the ten-entry budget, so ten recently opened
// directories left "Recent files" with its header and nothing under it.
export
function recentName
(href) {
  let loc, name

  loc = Loc.make(href)
  loc.expand()
  loc.removeSlash()
  name = loc.filename
  if (name)
    return name
  // The root has no component to name it by, but a blank row is the bug.
  return loc.length ? loc.path : '/'
}

// The sections are built with a `Loading...` child, so a failed read has to
// take that child away: logging and returning leaves the page reading as a
// read still in progress for the life of the window. `repaint` mirrors the
// buffer's own content into every view that already cloned it, which is the
// same copy the success path makes for each section.
function repaintView
(view, selector, section) {
  let ele

  ele = view.ele?.querySelector(selector)
  if (ele) {
    ele.innerHTML = ''
    append(ele, [ ...section.children ].map(ch => ch.cloneNode(true)))
  }
}

function repaint
(selector, section) {
  let buf

  buf = Win.shared().welcome?.buf
  if (buf)
    buf.views.forEach(view => repaintView(view, selector, section))
}

export
function recentFailed
(selector, section, what, err) {
  section.innerHTML = ''
  append(section, div(what + ' could not be read: ' + (err?.message || err)))
  repaint(selector, section)
}

export
function init
() {
  function divW
  () {
    let w, rcs, rds, rfs, rls, version

    function short
    (href) {
      let url

      url = new URL(href)
      return url.hostname + url.pathname
    }

    // `bred-welcome-recent` is the class the stylesheet has (it is what the
    // siblings rds/rfs/rls carry, and what scrolls); `-cmds` was one extra
    // spelling of it with no rule. The header is a plain child: its spacing
    // comes from `.bred-welcome-recent > div`.
    rcs = divCl('bred-welcome-recent',
                div('Recent commands'))

    recentCommands(Cmd.hist.items, Cmd.get).forEach(name => rcs.append(div(name, { 'data-run': name })))

    rds = divCl('bred-welcome-recent-dirs bred-welcome-recent',
                div('Loading...'))

    rfs = divCl('bred-welcome-recent-files bred-welcome-recent',
                div('Loading...'))

    rls = divCl('bred-welcome-recent-links bred-welcome-recent',
                div('Loading...'))

    version = Bred.version()?.bred || '??'

    w = divCl('bred-welcome-ww',
              divCl('bred-welcome-w',
                    [ divCl('bred-welcome-theme',
                            [ button(img(Icon.path('light'), 'Light', 'filter-clr-text'),
                                     'buttonLight' + ((Opt.get('core.theme.mode') == 'light') ? ' retracted' : ''),
                                     { 'data-run': 'light mode' }),
                              button(img(Icon.path('dark'), 'Dark', 'filter-clr-text'),
                                     'buttonDark' + ((Opt.get('core.theme.mode') == 'light') ? '' : ' retracted'),
                                     { 'data-run': 'dark mode' }) ]),
                      divCl('bred-welcome-h',
                            [ div('Welcome') ]),
                      divCl('bred-welcome-text',
                            div('This is Bred.')),
                      divCl('bred-welcome-text',
                            div([ span('Warning:', 'bred-welcome-warning'),
                                  ' Use at your own risk! Bred is experimental, and far from stable or secure.' ])),
                      divCl('bred-welcome-text',
                            div([ span('Edit', { 'data-run': 'open file' }),
                                  ' a file. ',
                                  span('Search', { 'data-run': 'go' }),
                                  ' the web. ',
                                  span('Chat', { 'data-run': 'chat' }),
                                  ' to an AI.' ])),
                      divCl('bred-welcome-quick',
                            div([ divCl('bred-welcome-link', 'Home', { 'data-run': 'Home' }) ])),
                      divCl('bred-welcome-quick',
                            divCl('bred-welcome-recents',
                                  [ rls, rfs, rds, rcs ])),
                      divCl('bred-welcome-sett',
                            [ 'Show Welcome on start? ',
                              button('yes',
                                     'buttonY' + (Opt.get('core.welcome.enabled') ? ' on' : ''),
                                     { 'data-run': 'show welcome on start' }),
                              button('no',
                                     'buttonN' + (Opt.get('core.welcome.enabled') ? '' : ' on'),
                                     { 'data-run': 'hide welcome on start' }) ]),
                      divCl('bred-welcome-more',
                            [ div('More options.', { 'data-run': 'options' } ) ]),
                      divCl('bred-welcome-version',
                            div([ 'v', span(version, { 'data-run': 'about' } ) ])) ]))

    Recent.get(0, (err, recents) => {
                    let count

                    if (err) {
                      // The section body is where the user reads this, and
                      // `recentFailed` writes it there in words; a Mess.log on
                      // the same path only added a line to the Messages log
                      // (ch259's rule, applied to the Recent reads).
                      recentFailed('.bred-welcome-recent-files', rfs, 'Recent files', err)
                      return
                    }

                    // add files to the recent list in the buf content
                    count = 0
                    rfs.innerHTML = ''
                    append(rfs,
                           div(div('Recent files',
                                   'bred-welcome-rf-h-link',
                                   { 'data-run': 'open recent' })))
                    recents.every(r => {
                                    if (r.href.startsWith('file://')
            || r.href.startsWith('/')) {
                                      count++
                                      rfs.append(div(recentName(r.href),
                                                     { 'data-run': 'open link',
                                                       'data-runaux': 'open link in new tab',
                                                       'data-path': r.href }))
                                      return count < 10
                                    }
                                    return 1
                                  })

                    // creating a view copies the buf content, so also add the files to contents of any open views
                    repaint('.bred-welcome-recent-files', rfs)
                  })

    Recent.get(1, (err, recents) => {
                    let sections

                    if (err) {
                      recentFailed('.bred-welcome-recent-dirs', rds, 'Recent dirs', err)
                      recentFailed('.bred-welcome-recent-links', rls, 'Recent links', err)
                      return
                    }

                    sections = recentSections(recents)
                    rds.innerHTML = ''
                    rls.innerHTML = ''
                    // The header is a plain child of the section: spacing comes
                    // from `.bred-welcome-recent > div`, and `-rf-h` had no rule
                    // (only its `-link` child is styled).
                    append(rds, div('Recent dirs'))
                    append(rls, div('Recent links'))
                    sections.dirs.forEach(href => {
                                            let loc

                                            loc = Loc.make(href)
                                            rds.append(div(Loc.cleanHref(loc.dirname),
                                                           { 'data-run': 'open link',
                                                             'data-runaux': 'open link in new tab',
                                                             'data-path': href }))
                                          })
                    sections.links.forEach(href => rls.append(div(short(href),
                                                                  { 'data-run': 'open link',
                                                                    'data-runaux': 'open link in new tab',
                                                                    'data-path': href })))

                    // creating a view copies the buf content, so also add the dirs to contents of any open views
                    repaint('.bred-welcome-recent-dirs', rds)
                    repaint('.bred-welcome-recent-links', rls)
                  })

    return w
  }

  function addBuf
  () {
    let sh

    sh = Win.shared().welcome
    sh.buf = Buf.add('Welcome', 0, divW(), Loc.home())
    sh.buf.icon = 'welcome'
    sh.buf.addMode('view')
    return sh.buf
  }

  if (Win.root())
    Win.shared().welcome = {}

  Cmd.add('dark mode', () => {
                         let buf

                         buf = Win.shared().welcome.buf
                         Opt.set('core.theme.mode', 'dark')
                         if (buf)
                           buf.views.forEach(view => {
                                               if (view.ele) {
                                                 let buttonL, buttonD

                                                 buttonL = view.ele.querySelector('.buttonLight')
                                                 buttonD = buttonL.nextElementSibling
                                                 Css.expand(buttonL)
                                                 Css.retract(buttonD)
                                               }
                                             })
                       })

  Cmd.add('light mode', () => {
                          let buf

                          buf = Win.shared().welcome.buf
                          Opt.set('core.theme.mode', 'light')
                          if (buf)
                            buf.views.forEach(view => {
                                                if (view.ele) {
                                                  let buttonL, buttonD

                                                  buttonL = view.ele.querySelector('.buttonLight')
                                                  buttonD = buttonL.nextElementSibling
                                                  Css.retract(buttonL)
                                                  Css.expand(buttonD)
                                                }
                                              })
                        })

  Cmd.add('show welcome on start', () => {
                                     let buf

                                     buf = Win.shared().welcome.buf
                                     Opt.set('core.welcome.enabled', 1)
                                     if (buf)
                                       buf.views.forEach(view => {
                                                           if (view.ele) {
                                                             let buttonY, buttonN

                                                             buttonY = view.ele.querySelector('.buttonY')
                                                             buttonN = buttonY.nextElementSibling
                                                             Css.remove(buttonN, 'on')
                                                             Css.add(buttonY, 'on')
                                                           }
                                                         })
                                   })

  Cmd.add('hide welcome on start', () => {
                                     let buf

                                     buf = Win.shared().welcome.buf
                                     Opt.set('core.welcome.enabled', 0)
                                     if (buf)
                                       buf.views.forEach(view => {
                                                           if (view.ele) {
                                                             let buttonY, buttonN

                                                             buttonY = view.ele.querySelector('.buttonY')
                                                             buttonN = buttonY.nextElementSibling
                                                             Css.remove(buttonY, 'on')
                                                             Css.add(buttonN, 'on')
                                                           }
                                                         })
                                   })

  Cmd.add('welcome', () => {
                       let p

                       p = Pane.current()
                       p.setBuf(Win.shared().welcome.buf || addBuf(p))
                     })
}
