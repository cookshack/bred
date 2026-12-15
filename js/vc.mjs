import { divCl, img } from './dom.mjs'

import * as Buf from './Buf.mjs'
import * as Cmd from './cmd.mjs'
import * as Ed from './ed.mjs'
import * as Em from './Em.mjs'
import * as Hist from './hist.mjs'
import * as Icon from './icon.mjs'
import * as Loc from './loc.mjs'
import * as Mess from './mess.mjs'
import * as Mode from './mode.mjs'
import * as Pane from './Pane.mjs'
import * as Pos from './pos.mjs'
import * as Prompt from './prompt.mjs'
import * as Scib from './scib.mjs'
import * as Shell from './shell.mjs'
import * as Tron from './tron.mjs'
import * as U from './common-util.mjs'
import * as VcCommon from './vc-common.mjs'
import * as VcGithub from './vc-github.mjs'
import * as View from './view.mjs'

import * as Diff from '../lib/diff.js'
import * as Opt from './opt.mjs'
let clrs, cachedNotifications, cachedReleases, cachedUser

function vcMl
(args, mode) {
  return divCl('ml edMl',
               [ divCl('edMl-type',
                       img(Icon.path('log'), mode, 'filter-clr-text')),
                 divCl('ml-name', 'git ' + args.join(' ')),
                 divCl('ml-busy'),
                 divCl('ml-close') ])
}

function busyCo
() {
  return '🌊 BUSY'
}

function busySet
(buf, text) {
  buf.views.forEach(view => {
                      if (view.eleOrReserved) {
                        let busyW

                        busyW = view.eleOrReserved.querySelector('.shell-exit-w')
                        if (busyW)
                          busyW.innerHTML = text
                      }
                    })
}

function busyClose
(p, code) {
  if (code)
    busySet(p.buf, '✘ ' + code) // 🚨 ✘✘✘ 🚫 ❌
  else
    busySet(p.buf, '✔ ' + code) // 🏁 ✔✔✔ 🎉 ✅
}

function busyErr
(p, err) {
  busySet(p.buf, '☠️ ERR ' + err.message)
}

function git
(cmd, mode, minors, afterEndPoint) {
  // These use shell1 instead of spawn1 so that .bashrc is loaded (needed eg
  // for nvm init). The patch language is only switched on once the command has
  // finished: its refine plugin would otherwise refine the partial diff on
  // every streamed chunk, which freezes the editor on a big diff (eg one that
  // rewrites package-lock.json).
  Shell.shell1(cmd,
               { end: 1,
                 afterEndPoint,
                 onClose: b => {
                   if (mode)
                     b.mode = mode
                   minors?.forEach(minor => b.addMode(minor))
                 } },
               b => b.addMode('view'))
}

function initStash
() {
  let moApply, moS

  Cmd.add('stash open', () => {
                          let line

                          line = View.current().line
                          if (line.trim().length == 0)
                            Mess.say('Empty line')
                          else {
                            let st

                            st = /[^@]+@{([^}]+)/.exec(line)?.[1]
                            if (st && st.length)
                              git('git stash show --no-prefix -p ' + st,
                                  'patch',
                                  [ 'equal' ],
                                  1) // keep point at start
                            else
                              Mess.warn('Failed to extract stash num: ' + line)
                          }
                        })

  Cmd.add('stash apply', () => {
                           let line

                           line = View.current().line
                           if (line.trim().length == 0)
                             Mess.say('Empty line')
                           else {
                             let st

                             st = /[^@]+@{([^}]+)/.exec(line)?.[1]
                             if (st && st.length)
                               git(Loc.appDir().join('bin/git-stash-apply') + ' ' + st,
                                   'stash apply')
                             else
                               Mess.warn('Failed to extract stash num: ' + line)
                           }
                         })

  Cmd.add('stash drop', () => {
                          let line

                          line = View.current().line
                          if (line.trim().length == 0)
                            Mess.say('Empty line')
                          else {
                            let st

                            st = /[^@]+@{([^}]+)/.exec(line)?.[1]
                            if (st && st.length)
                              git(Loc.appDir().join('bin/git-stash-drop') + ' ' + st)
                            else
                              Mess.warn('Failed to extract stash num: ' + line)
                          }
                        })

  moS = Mode.add('stash', { viewInit: Ed.viewInit,
                            viewCopy: Ed.viewCopy,
                            initFns: Ed.initModeFns,
                            parentsForEm: 'ed' })

  moApply = Mode.add('Stash Apply', { viewInit: Ed.viewInit,
                                      viewCopy: Ed.viewCopy,
                                      initFns: Ed.initModeFns,
                                      parentsForEm: 'ed',
                                      decorators: [ { regex: /^(CONFLICT(?: \([^)]*\))?:.*)$/d,
                                                      decor: [ { line: 1,
                                                                 attr: { style: '--background-color: rgba(220 50 47 / 15%);',
                                                                         class: 'bred-bg' } } ] },
                                                    { regex: /^(CONFLICT)/d,
                                                      decor: [ { attr: { style: 'color: var(--clr-nb3); font-weight: bold;' } } ] },
                                                    { regex: /^(done\.)$/d,
                                                      decor: [ { attr: { style: 'color: var(--clr-syntax0); font-weight: bold;' } } ] },
                                                    { regex: /^(Please commit your changes or stash them before you merge\.)$/d,
                                                      decor: [ { attr: { style: 'color: var(--clr-syntax5); font-weight: bold;' } } ] } ] })

  Em.on('q', 'bury', moApply)
  Em.on('Backspace', 'scroll up', moApply)
  Em.on(' ', 'scroll down', moApply)

  Em.on('a', 'stash apply', moS)
  Em.on('d', 'stash drop', moS)
  Em.on('e', 'stash open', moS)
  Em.on('g', 'vc stash enumerate', moS)
  Em.on('Enter', 'stash open', moS)
  Em.on('=', 'stash open', moS)
}

function getRefState
(view, match) {
  let state

  state = match[1]
  if (state)
    return Ed.makeDecor({ attr: { style: 'color: var(' + VcCommon.stateClr(state) + ')' } })
  return 0
}

function getRefPr
(view, match) {
  let prNum, ownerRepo

  prNum = match[2]?.trim()
  ownerRepo = match[5]
  if (ownerRepo) {
    if (prNum)
      return Ed.makeDecor({ attr: { style: 'color: var(--clr-syntax1)',
                                    'data-run': 'open externally',
                                    'data-url': 'https://github.com/' + ownerRepo + '/pull/' + prNum } })
    return {}
  }
  return 0
}

function getRefRepo
(view, match) {
  let ownerRepo

  ownerRepo = match[5]
  if (ownerRepo)
    return Ed.makeDecor({ attr: { style: 'color: var(--rule-clr-comment)',
                                  'data-run': 'open externally',
                                  'data-url': 'https://github.com/' + ownerRepo } })
  return 0
}

function getRefTitle
(view, match) {
  let num, ownerRepo, attr

  num = match[2]?.trim()
  ownerRepo = match[6]
  attr = { 'data-run': 'show pr' }
  if (ownerRepo && num) {
    attr['data-owner-repo'] = ownerRepo
    attr['data-num'] = num
  }
  return Ed.makeDecor({ attr })
}

function getRefPrPr
(view, match) {
  let prNum, ownerRepo

  prNum = match[2]?.trim()
  ownerRepo = match[6]
  if (ownerRepo) {
    if (prNum)
      return Ed.makeDecor({ attr: { style: 'color: var(--clr-syntax1)',
                                    'data-run': 'open externally',
                                    'data-url': 'https://github.com/' + ownerRepo + '/pull/' + prNum } })
    return {}
  }
  return 0
}

function getRefRepoPr
(view, match) {
  let ownerRepo

  ownerRepo = match[6]
  if (ownerRepo)
    return Ed.makeDecor({ attr: { style: 'color: var(--rule-clr-comment)',
                                  'data-run': 'open externally',
                                  'data-url': 'https://github.com/' + ownerRepo } })
  return 0
}

function getRelease
(ownerRepo, tag, cb) { // (res)
  let key, cached, url

  key = ownerRepo + '/' + tag
  cached = cachedReleases[key]
  url = 'https://api.github.com/repos/' + ownerRepo + '/releases/tags/' + tag

  VcGithub.get(url,
               { lastModified: cached?.lastModified },
               (err, status, data, headers) => {
                 if (err) {
                   if ((status == 304) && cached) {
                     cb(cached)
                     return
                   }
                   cb()
                   return
                 }

                 if (data) {
                   cachedReleases[key] = { release: data, lastModified: headers?.get('Last-Modified') }
                   cb(cachedReleases[key])
                   return
                 }

                 cb()
               })

}

function branchDir
(p, dir, name) {
  let path

  path = Loc.make(dir).expand()

  Shell.runToString(path, 'git', [ 'branch', '--show-current' ], 0, (out, code) => {
                                                                      let currentBranch

                                                                      if (code) {
                                                                        Mess.yell('Is this a git dir? ' + path)
                                                                        return
                                                                      }

                                                                      currentBranch = out.trim()
                                                                      if (currentBranch == name) {
                                                                        Mess.say('Already in ' + name)
                                                                        Pane.openDir(path)
                                                                        return
                                                                      }

                                                                      Mess.say('Currently in ' + name)
                                                                      Shell.runToString(path, 'git', [ 'status', '--porcelain' ], 0, (out2, code2) => {
                                                                                                                                       if (code2) {
                                                                                                                                         Mess.yell('git status failed')
                                                                                                                                         return
                                                                                                                                       }
                                                                                                                                       if (out2.trim().length) {
                                                                                                                                         Mess.yell('Changes in ' + currentBranch + '. Commit or stash first')
                                                                                                                                         return
                                                                                                                                       }
                                                                                                                                       Mess.say('Fetching ' + name)
                                                                                                                                       Shell.runToString(path, 'git', [ 'fetch', 'origin', name + ':' + name ], 0,
                                                                                                                                                         (out3, code3) => {
                                                                                                                                                           if (code3) {
                                                                                                                                                             Mess.yell('Fetch failed: ' + code3)
                                                                                                                                                             return
                                                                                                                                                           }
                                                                                                                                                           Mess.say('Checking out ' + name)
                                                                                                                                                           Shell.runToString(path, 'git', [ 'checkout', name ], 0,
                                                                                                                                                                             (out4, code4) => {
                                                                                                                                                                               if (code4) {
                                                                                                                                                                                 Mess.yell('Checkout failed: ' + code4)
                                                                                                                                                                                 return
                                                                                                                                                                               }
                                                                                                                                                                               Mess.say('Now in ' + name)
                                                                                                                                                                               Pane.openDir(path)
                                                                                                                                                                             })
                                                                                                                                                         })
                                                                                                                                     })
                                                                    })
}

function branchOwnerRepo
(p, row, ownerRepo) {
  let dirs, dir

  dirs = Opt.get('core.vc.github.pr.dirs')
  dir = dirs && dirs[ownerRepo]
  if (dir) {
    if (row?.branch)
      branchDir(p, dir, row.branch)
    else
      Mess.yell('Branch missing')
    return
  }
  Mess.yell('Need a dir in core.vc.github.pr.dirs for ' + ownerRepo)
}

function makePrBuf
(p, num, res) {
  let title, body, text

  if (res == null) {
    Mess.yell('PR not found')
    return
  }

  title = res.pr?.title || ('PR ' + num)
  body = res.pr?.body || ''
  text = '*Branch* ' + res.branch + '\n*State*  ' + res.state + ' (' + res.pr.state + ')\n'
  text += '*Created* ' + VcCommon.formatDate(res.pr.created_at) + '\n'
  text += '*By* ' + res.pr.user.login + '\n'
  text += '\n# ' + title + '\n'
  text += '\n' + body.trim() + '\n'

  if (res.commits?.length) {
    text += '\n## Commits (' + res.commits.length + ')\n'
    res.commits.forEach(c => {
                          text += '\n- ' + c.sha.slice(0, 7) + ' ' + c.message + '\n'
                        })
  }

  if (res.comments?.length) {
    text += '\n## Comments (' + res.comments.length + ')\n'
    res.comments.forEach(c => {
                           let date

                           date = VcCommon.formatDate(c.created)
                           text += '\n**' + c.user + '** ' + date + '\n\n' + c.body + '\n'
                         })
  }

  if (res.reviews?.length) {
    text += '\n## Reviews\n'
    res.reviews.forEach(r => {
                          let date

                          date = VcCommon.formatDate(r.submitted)
                          text += '\n**' + r.user + '** ' + r.state + ' ' + date + '\n'
                          if (r.body && r.body.length)
                            text += '\n' + r.body.trim() + '\n'
                        })
  }

  Ed.make(p,
          { name: 'PR ' + num,
            dir: p.dir },
          view => {
            view.buf.file = 'PR-' + num + '.md'
            view.buf.opts.set('core.lang', 'markdown')
            view.buf.addMode('view')
            view.insert(text)
            view.buf.modified = 0
          })
}

function getAndShowPr
(p, ownerRepo, num) {
  Mess.say('Fetching PR...')
  VcGithub.getPr(0, ownerRepo, num,
                 res => {
                   Mess.say('')
                   if (res)
                     makePrBuf(p, num, res)
                   else
                     Mess.yell('PR missing')
                 })
}

function prEqual
(ownerRepo, prNum, p) {
  let url

  url = 'https://api.github.com/repos/' + ownerRepo + '/pulls/' + prNum + '.diff'
  VcGithub.get(url,
               { accept: 'application/vnd.github.diff' },
               (err, status, data) => {
                 if (err) {
                   Mess.yell('Hub: ' + err.message)
                   return
                 }

                 Ed.make(p,
                         { name: 'PR-' + prNum + '.diff',
                           dir: p.dir },
                         view => {
                           view.buf.file = 'PR-' + prNum + '.diff'
                           view.buf.mode = 'patch'
                           view.buf.addMode('view')
                           view.insert(data)
                           view.buf.modified = 0
                         })
               })
}

// The review path brings main up to date before it starts the agent. It is a
// module function rather than a command closure so its test can drive the git
// output directly: the review itself needs a pane, a PR and a network.
export
function ensureMainUpToDate
(dir, onDone) {
  Mess.say('Ensuring main is up to date')
  Shell.runToString(dir, 'git', [ 'fetch', 'origin' ], 0,
                    (out, code) => {
                      if (code) {
                        Mess.yell('Failed to fetch origin')
                        return
                      }
                      Shell.runToString(dir,
                                        'git',
                                        [ 'symbolic-ref', 'refs/remotes/origin/HEAD' ],
                                        0,
                                        (out2, code2) => {
                                          let defaultBranch

                                          if (code2) {
                                            Mess.yell('Failed to get default branch')
                                            return
                                          }
                                          defaultBranch = out2.trim().replace('refs/remotes/origin/', '')
                                          Shell.runToString(dir,
                                                            'git',
                                                            [ 'rev-parse', defaultBranch ],
                                                            0,
                                                            (out3, code3) => {
                                                              let localMain

                                                              if (code3) {
                                                                Mess.yell('Local ' + defaultBranch + ' missing')
                                                                return
                                                              }
                                                              localMain = out3.trim()
                                                              Shell.runToString(dir,
                                                                                'git',
                                                                                [ 'rev-parse', 'origin/' + defaultBranch ],
                                                                                0,
                                                                                (out4, code4) => {
                                                                                  let remoteMain

                                                                                  if (code4) {
                                                                                    Mess.yell('Missing origin/' + defaultBranch)
                                                                                    return
                                                                                  }
                                                                                  remoteMain = out4.trim()
                                                                                  if (localMain == remoteMain)
                                                                                    onDone()
                                                                                  else {
                                                                                    Mess.say('Updating ' + defaultBranch + ' to latest')
                                                                                    Shell.run(dir,
                                                                                              'git',
                                                                                              [ 'fetch', 'origin', defaultBranch + ':' + defaultBranch ],
                                                                                              { onClose: (b, code5) => code5 ? Mess.yell('fetch failed') : onDone() })
                                                                                  }
                                                                                })
                                                            })
                                        })
                    })
}

function initHub
() {
  let mo, buf, lastModified, commentsPerPage, cachedIssues

  function hubMl
  () {
    return divCl('ml edMl',
                 [ divCl('edMl-type',
                         img(Icon.path('list'), 'hub', 'filter-clr-text')),
                   divCl('ml-name', 'VC Hub'),
                   divCl('ml-close') ])
  }

  function getNotifications
  (useCache, cb) {
    let url

    url = 'https://api.github.com/notifications'
    if (Opt.get('core.vc.github.notifications.all'))
      url += '?all=true'
    VcGithub.get(url,
                 { lastModified: useCache && lastModified },
                 (err, status, data, headers) => {
                   if (err) {
                     if (status == 304) {
                       cb(cachedNotifications)
                       return
                     }
                     Mess.yell('Hub: ' + err.message)
                     return
                   }
                   if (useCache) {
                     lastModified = headers.get('Last-Modified')
                     for (let n of data)
                       cachedNotifications.set(n.id, n)
                     cb(cachedNotifications)
                   }
                   else
                     cb(new Map(data.map(n => [ n.id, n ])))
                 })
  }

  function refresh
  (p) {
    let widths

    function pad
    (col, n, end) {
      col = col || ''
      if (end)
        return col.padEnd(widths[n])
      return col.padStart(widths[n])
    }

    function padEnd
    (col, n) {
      return pad(col, n, 1)
    }

    function makeLine
    (r) {
      return pad(r.prState.slice(0, 1), 0)
        + ' ' + pad(r.prNum, 1)
        + ' ' + padEnd(r.repo, 2)
        + ' ' + padEnd(r.reason, 3)
        + ' ' + padEnd(r.subject, 4)
        + ' ' + padEnd(r.updated, 5)
        + ' ' + pad(r.ownerRepo, 6)
        + (r.branch?.length ? (' ' + r.branch) : '')
        + (r.author?.length ? (' ' + r.author) : '')
        + (r.approvedBy?.length ? (' ' + r.approvedBy) : '')
        + '\n'
    }

    function appendNotifs
    (notifs) {
      let rows, out

      rows = []
      notifs.forEach(n => {
                       let url, ownerRepo, prNum, issueNum, type, tag

                       ownerRepo = n.repository.full_name
                       type = n.subject.type
                       url = n.repository.html_url
                       if (type == 'Release') {
                         tag = n.subject.title
                         url = url + '/releases/tag/' + tag
                       }
                       else if (type == 'PullRequest') {
                         prNum = n.subject.url?.split('/pulls/').pop() || n.subject.latest_comment_url?.split('/pulls/').pop()
                         prNum || Mess.log('VC PullRequest missing prNum')
                         url = url + '/pull/' + prNum
                       }
                       else if (type == 'Issue') {
                         issueNum = n.subject.url?.split('/issues/').pop() || n.subject.latest_comment_url?.split('/issues/').pop()
                         url = url + '/issues/' + issueNum
                       }
                       else if (type == 'Discussion') {
                         issueNum = n.subject.url?.split('/discussions/').pop() || n.subject.latest_comment_url?.split('/discussions/').pop()
                         url = url + '/discussions/' + issueNum
                       }

                       rows.push({ prNum,
                                   issueNum,
                                   type,
                                   tag,
                                   prState: '',
                                   branch: '',
                                   author: '',
                                   approvedBy: '',
                                   repo: n.repository.name,
                                   subject: n.subject.title.length > 70 ? n.subject.title.slice(0, 67) + '...' : n.subject.title,
                                   reason: VcCommon.shortReason(n.reason),
                                   updated: VcCommon.formatDate(n.updated_at),
                                   ownerRepo,
                                   url,
                                   id: n.id })
                     })

      widths = [ 1, 4, 0, 0, 0, 16, 0, 0 ]
      rows.forEach(r => {
                     widths[2] = Math.max(widths[2], r.repo.length)
                     widths[3] = Math.max(widths[3], r.reason.length)
                     widths[4] = Math.max(widths[4], r.subject.length)
                     widths[6] = Math.max(widths[6], r.ownerRepo.length)
                     widths[7] = Math.max(widths[7], r.branch.length)
                   })

      out = ''
      rows.forEach(r => {
                     p.buf.vars('hub').threadIds.push(r.id)
                     p.buf.vars('hub').rows.push(r)
                     out += makeLine(r)
                   })
      p.buf.append(out, 1)
      p.view.lineStart()

      {
        let pending

        pending = rows.filter(r => r.type == 'PullRequest').length
        rows.forEach(r => {
                       if (r.type == 'PullRequest')
                         VcGithub.getPr(1, r.ownerRepo, r.prNum,
                                        res => {
                                          let view

                                          if (res) {
                                            let approvedBy

                                            r.prState = res.state
                                            r.branch = res.branch
                                            r.author = '✎' + res.pr.user.login // 📝 too bright on dark, 🖍 too red
                                            approvedBy = res.reviews?.find(rv => rv.state == 'APPROVED')
                                            r.approvedBy = approvedBy ? ('✔' + approvedBy.user) : ''
                                          }
                                          pending--
                                          if (pending)
                                            return
                                          // We have all PRs now.
                                          view = buf?.anyView()
                                          if (view) {
                                            rows.forEach(r2 => widths[7] = Math.max(widths[7], r2.branch.length))
                                            rows.forEach((r2, index2) => {
                                                           let from, range, line

                                                           from = Ed.posToBep(view, Pos.make(index2, 0))
                                                           range = Ed.makeRange(view,
                                                                                from,
                                                                                Ed.posToBep(view, Pos.make(index2 + 1, 0)))
                                                           range.remove()
                                                           line = makeLine(r2)
                                                           buf.insert(line, from)
                                                         })
                                          }
                                        })
                     })
      }
    }

    p.buf.clear()
    p.buf.vars('hub').threadIds = []
    p.buf.vars('hub').rows = []
    getNotifications(1,
                     notifs => {
                       if (notifs.size)
                         appendNotifs(notifs)
                       else
                         p.buf.append('No notifications\n', 1)
                     })
  }

  function refreshFull
  () {
    cachedNotifications = new Map()
    lastModified = 0
    VcGithub.clearCachedPrs()
    cachedReleases = {}
    cachedIssues = {}
    refresh(Pane.current())
  }

  function json
  () {
    let p, threadId

    p = Pane.current()
    threadId = p.view.buf.vars('hub').threadIds[p.view.pos.row]
    if (threadId)
      VcGithub.get('https://api.github.com/notifications/threads/' + threadId,
                   0,
                   (err, status, data) => {
                     let file

                     if (err) {
                       Mess.yell('Hub: ' + err.message)
                       return
                     }

                     file = 'vc-hub-' + threadId + '.json'
                     Ed.make(p,
                             { name: file,
                               dir: p.dir },
                             view => {
                               view.buf.file = file
                               view.buf.opts.set('core.lang', 'json')
                               view.insert(JSON.stringify(data, null, 2))
                               view.buf.modified = 0
                             })
                   })
    else
      Mess.yell('Missing thread ID')
  }

  function jsonPr
  () {
    let p, row

    p = Pane.current()
    row = p.view.buf.vars('hub').rows[p.view.pos.row] || Mess.toss('Missing row')
    if (row.type == 'PullRequest')
      if (row.ownerRepo && row.prNum)
        VcGithub.get('https://api.github.com/repos/' + row.ownerRepo + '/pulls/' + row.prNum,
                     0,
                     (err, status, data) => {
                       let file

                       if (err) {
                         Mess.yell('Hub: ' + err.message)
                         return
                       }

                       file = 'vc-hub-pr-' + row.prNum + '.json'
                       Ed.make(p,
                               { name: file,
                                 dir: p.dir },
                               view => {
                                 view.buf.file = file
                                 view.buf.opts.set('core.lang', 'json')
                                 view.insert(JSON.stringify(data, null, 2))
                                 view.buf.modified = 0
                               })
                     })
      else
        Mess.yell('Missing ownerRepo or prNum')
    else
      Mess.yell('This is for PR notifications')
  }

  function markRead
  () {
    let p, row, threadId

    p = Pane.current()
    row = p.view.pos.row
    threadId = p.view.buf.vars('hub').threadIds[row]
    if (threadId)
      VcGithub.patch('https://api.github.com/notifications/threads/' + threadId,
                     err => {
                       let from, range

                       if (err) {
                         Mess.yell('Hub: ' + err.message)
                         return
                       }
                       p.view.buf.vars('hub').threadIds.splice(row, 1)
                       p.view.buf.vars('hub').rows.splice(row, 1)
                       cachedNotifications.delete(threadId)
                       from = Ed.posToBep(p.view, Pos.make(row, 0))
                       range = Ed.makeRange(p.view, from, Ed.posToBep(p.view, Pos.make(row + 1, 0)))
                       range.remove()
                       Mess.say('Marked as read')
                     })
    else
      Mess.yell('Missing thread ID')
  }

  function markDone
  () {
    function ok
    () {
      let p, row, threadId

      p = Pane.current()
      row = p.view.pos.row
      threadId = p.view.buf.vars('hub').threadIds[row]
      if (threadId)
        VcGithub.del('https://api.github.com/notifications/threads/' + threadId,
                     err => {
                       let from, range

                       if (err) {
                         Mess.yell('Hub: ' + err.message)
                         return
                       }
                       p.view.buf.vars('hub').threadIds.splice(row, 1)
                       p.view.buf.vars('hub').rows.splice(row, 1)
                       cachedNotifications.delete(threadId)
                       from = Ed.posToBep(p.view, Pos.make(row, 0))
                       range = Ed.makeRange(p.view, from, Ed.posToBep(p.view, Pos.make(row + 1, 0)))
                       range.remove()
                       Mess.say('Marked as done')
                     })
      else
        Mess.yell('Missing thread ID')
    }

    Prompt.yn('You sure? Done and read look the same in the API',
              { icon: 'warning',
                nest: 1 },
              yes => yes && ok())
  }

  function openNotification
  () {
    let p, url

    p = Pane.current()
    url = p.view.buf.vars('hub').rows[p.view.pos.row].url
    // The url is opened in the system browser. This used to fall through two
    // more arms: an `else if (0)` that would have called `Browse.browse(url)`
    // when url was falsy -- where an in-app browse of `undefined` is not what
    // the reader wants, and which could never run anyway, because an arm is
    // reached only when `url` is falsy and the call needs it -- and an `else`
    // that said 'Missing URL'. With the dead arm gone the remaining choice is
    // the one the reader can act on.
    if (url)
      Tron.cmd('shell.open', [ url ], err => {
                                        if (err) {
                                          Mess.yell('shell.open: ' + err.message)
                                          return
                                        }
                                      })
    else
      Mess.yell('Missing URL')
  }

  function toggleHidden
  () {
    Opt.toggle('core.vc.github.notifications.all')
    refreshFull()
  }

  function branch
  () {
    let p, row

    p = Pane.current()
    row = p.view.buf.vars('hub').rows[p.view.pos.row]
    if (row.type == 'PullRequest') {
      if (row.ownerRepo)
        branchOwnerRepo(p, row, row.ownerRepo)
      else
        Mess.yell('Missing ownerRepo')
      return
    }
    Mess.yell('This command is for PR notifications')
  }

  function review
  (u, we) {
    let p, dir

    function prompt
    (ownerRepo, prNum, branchName) {
      return 'Please review https://github.com/' + ownerRepo + '/pull/' + prNum + '. The PR is on branch ' + branchName + ', which I\'ve already checked out in the current directory. Focus on reviewing the changes, I will do the CI checks.'
    }

    function run
    (ownerRepo, branchName, prNum) {
      Mess.say('Getting PR ' + prNum)
      VcGithub.getPr(0, ownerRepo, prNum,
                     res => {
                       if (res)
                         if (res.branch == branchName)
                           ensureMainUpToDate(dir,
                                              () => {
                                                Mess.say('Starting agent')
                                                Cmd.run('code', 0, 1, we, prompt(ownerRepo, prNum, branchName))
                                              })
                         else
                           Mess.yell('Branch ' + branchName + ' (vs PR ' + res.branch + ')')
                       else
                         Mess.yell('getPrState failed')
                     })
    }

    p = Pane.current()
    dir = p.dir
    Mess.say('Setting up branch')
    Shell.runToString(dir, 'git', [ 'branch', '--show-current' ], 0,
                      (out, code) => {
                        let branchName

                        if (code) {
                          Mess.yell('Error getting current branch')
                          return
                        }
                        branchName = out.trim()
                        Shell.runToString(dir, 'git', [ 'remote', 'get-url', 'origin' ], 0,
                                          (out2, code2) => {
                                            let remote, ownerRepo

                                            if (code2) {
                                              Mess.yell('Error getting git remote')
                                              return
                                            }

                                            remote = out2.trim()
                                            ownerRepo = remote.match(/[:/]([^/]+\/[^/]+)(\.git)?$/)?.[1]
                                            if (ownerRepo) {
                                              let cachedPrNum

                                              ownerRepo = ownerRepo.replace(/\.git$/, '')
                                              cachedPrNum = VcGithub.findPrNumByBranch(ownerRepo, branchName)

                                              if (cachedPrNum)
                                                run(ownerRepo, branchName, cachedPrNum)
                                              else
                                                Prompt.ask({ text: 'PR Number:',
                                                             nest: 1 },
                                                           prNum => {
                                                             prNum = parseInt(prNum)
                                                             if (prNum)
                                                               run(ownerRepo, branchName, prNum)
                                                             else
                                                               Mess.yell('Need a PR num')
                                                           })
                                              return
                                            }
                                            Mess.yell('Failed to parse owner/repo from ' + remote)
                                          })
                      })
  }

  function go
  (n) {
    if (n == 0)
      return
    if (n > 0)
      Cmd.run('next line')
    else
      Cmd.run('previous line')
  }

  function showPr
  () {
    let p, row

    p = Pane.current()
    row = p.view.buf.vars('hub').rows[p.view.pos.row]
    if (row.type == 'PullRequest')
      if (row.ownerRepo && row.prNum)
        getAndShowPr(p, row.ownerRepo, row.prNum)
      else
        Mess.yell('Missing ownerRepo or prNum')
    else
      Mess.yell('This is for PR notifications')
  }

  function showRelease
  () {
    let p, row

    p = Pane.current()
    row = p.view.buf.vars('hub').rows[p.view.pos.row]
    if (row.type == 'Release')
      if (row.ownerRepo && row.tag)
        getRelease(row.ownerRepo, row.tag,
                   res => {
                     let text

                     if (res == null) {
                       Mess.yell('Release not found')
                       return
                     }

                     text = '# ' + row.subject + '\n\n'
                     text += (res.release.body || '') + '\n\n'
                     Ed.make(p,
                             { name: 'Release ' + row.tag,
                               dir: p.dir },
                             view => {
                               view.buf.file = 'Release-' + row.tag + '.md'
                               view.buf.opts.set('core.lang', 'markdown')
                               view.buf.addMode('view')
                               view.insert(text)
                               view.buf.modified = 0
                             })
                   })
      else
        Mess.yell('Missing ownerRepo or tag')
    else
      Mess.yell('This is for Release notifications')
  }

  function getIssue
  (ownerRepo, issueNum, cb) { // (res)
    let key, cached, url

    key = ownerRepo + '/' + issueNum
    cached = cachedIssues[key]
    url = 'https://api.github.com/repos/' + ownerRepo + '/issues/' + issueNum

    VcGithub.get(url,
                 { lastModified: cached?.lastModified },
                 (err, status, data, headers) => {
                   if (err) {
                     if ((status == 304) && cached) {
                       cb(cached)
                       return
                     }
                     cb()
                     return
                   }

                   if (data) {
                     let commentsUrl, lastPage

                     commentsUrl = 'https://api.github.com/repos/' + ownerRepo + '/issues/' + issueNum + '/comments?sort=created&per_page=' + commentsPerPage
                     lastPage = parseInt(data.comments / commentsPerPage)
                     lastPage += ((data.comments % commentsPerPage) ? 1 : 0)

                     VcGithub.get(commentsUrl + '&page=' + lastPage,
                                  0,
                                  (err2, status2, data2, headers2) => {
                                    let comments, moreBefore, link

                                    moreBefore = 0
                                    link = headers2?.get('Link')
                                    if (link && link.includes('rel="prev"'))
                                      moreBefore = 1
                                    comments = []
                                    if (data2)
                                      comments = data2.map(c => ({ body: c.body,
                                                                   user: c.user.login,
                                                                   created: c.created_at }))

                                    if ((lastPage > 1) && data2 && (data2.length < 10)) {
                                      VcGithub.get(commentsUrl + '&page=' + (lastPage - 1),
                                                   0,
                                                   (err3, status3, data3, headers3) => {
                                                     link = headers3?.get('Link')
                                                     if (link && link.includes('rel="prev"'))
                                                       moreBefore = 1
                                                     if (data3)
                                                       comments = comments.concat(data3.map(c => ({ body: c.body,
                                                                                                    user: c.user.login,
                                                                                                    created: c.created_at })))

                                                     cachedIssues[key] = { issue: data, lastModified: headers?.get('Last-Modified'), comments, commentsLastModified: headers2?.get('Last-Modified'), moreBefore }
                                                     cb(cachedIssues[key])
                                                   })
                                      return
                                    }

                                    cachedIssues[key] = { issue: data, lastModified: headers?.get('Last-Modified'), comments, commentsLastModified: headers2?.get('Last-Modified'), moreBefore }
                                    cb(cachedIssues[key])
                                  })

                     return
                   }

                   cb()
                 })

  }

  function showIssue
  () {
    let p, row

    p = Pane.current()
    row = p.view.buf.vars('hub').rows[p.view.pos.row]
    if (row.type == 'Issue')
      if (row.ownerRepo && row.issueNum)
        getIssue(row.ownerRepo, row.issueNum,
                 res => {
                   let text

                   if (res == null) {
                     Mess.yell('Issue missing')
                     return
                   }

                   text = '# ' + res.issue.title + '\n\n'
                   text += (res.issue.body || '') + '\n\n'

                   if (res.comments?.length) {
                     text += '## Comments (' + res.issue.comments + ')\n\n'
                     if (res.moreBefore)
                       text += '*...showing last ' + (res.comments.length) + ' comments...*\n\n'
                     res.comments.forEach(c => {
                                            let date

                                            date = VcCommon.formatDate(c.created)
                                            text += '**' + c.user + '** ' + date + '\n\n' + c.body + '\n\n'
                                          })
                   }

                   Ed.make(p,
                           { name: 'Issue-' + row.issueNum + '.md',
                             dir: p.dir },
                           view => {
                             view.buf.file = 'Issue-' + row.issueNum + '.md'
                             view.buf.opts.set('core.lang', 'markdown')
                             view.buf.addMode('view')
                             view.insert(text)
                             view.buf.modified = 0
                           })
                 })
      else
        Mess.yell('Missing ownerRepo or issueNum')
    else
      Mess.yell('This is for Issue notifications')
  }

  function showDiscussion
  () {
    let p, row

    p = Pane.current()
    row = p.view.buf.vars('hub').rows[p.view.pos.row]
    if (row.type == 'Discussion')
      if (row.ownerRepo && row.issueNum)
        VcGithub.get('https://api.github.com/repos/' + row.ownerRepo + '/discussions/' + row.issueNum,
                     0,
                     (err, status, data) => {
                       if (err) {
                         Mess.yell('Discussion: ' + err.message)
                         return
                       }

                       VcGithub.get('https://api.github.com/repos/' + row.ownerRepo + '/discussions/' + row.issueNum + '/comments',
                                    0,
                                    (err2, status2, data2) => {
                                      let text

                                      text = '# ' + data.title + '\n\n'
                                      text += (data.body || '') + '\n\n'

                                      if (data2?.length) {
                                        text += '## Comments (' + data2.length + ')\n\n'
                                        data2.forEach(c => {
                                                        let date

                                                        date = VcCommon.formatDate(c.created_at)
                                                        text += '**' + c.user.login + '** ' + date + '\n\n' + c.body + '\n\n'
                                                      })
                                      }

                                      Ed.make(p,
                                              { name: 'Discussion-' + row.issueNum + '.md',
                                                dir: p.dir },
                                              view => {
                                                view.buf.file = 'Discussion-' + row.issueNum + '.md'
                                                view.buf.opts.set('core.lang', 'markdown')
                                                view.buf.addMode('view')
                                                view.insert(text)
                                                view.buf.modified = 0
                                              })
                                    })
                     })
      else
        Mess.yell('Missing ownerRepo or issueNum')
    else
      Mess.yell('This is for Discussion notifications')
  }

  function equal
  () {
    let p, row

    p = Pane.current()
    row = p.view.buf.vars('hub').rows[p.view.pos.row]
    if (row.type == 'PullRequest')
      if (row.ownerRepo || row.prNum)
        prEqual(row.ownerRepo, row.prNum, p)
      else
        Mess.yell('Missing ownerRepo or prNum')
    else
      Mess.yell('This is for PR notifications')
  }

  function show
  () {
    let row

    row = View.current().buf.vars('hub').rows[View.current().pos.row]
    if (row.type == 'PullRequest')
      showPr()
    else if (row.type == 'Release')
      showRelease()
    else if (row.type == 'Issue')
      showIssue()
    else if (row.type == 'Discussion')
      showDiscussion()
    else
      Mess.yell('Missing handling for type ' + row.type)
  }

  Opt.declare('core.vc.github.token', 'str', '')
  Opt.declare('core.vc.github.notifications.all', 'bool', 1)
  Opt.declare('core.vc.github.pr.dirs', 'struct', {})

  cachedIssues = {}
  cachedNotifications = new Map()
  VcGithub.clearCachedPrs()
  cachedReleases = {}
  commentsPerPage = 100

  mo = Mode.add('Vc Hub', { viewInit: Ed.viewInit,
                            viewCopy: Ed.viewCopy,
                            initFns: Ed.initModeFns,
                            parentsForEm: 'ed',
                            //   11 repo1 review Fix: example text 2025-01-01 owner/repo1
                            // 1234 r2    review Fix: example text 2025-01-01 owner/r2 brName
                            // 99999 r2    review Fix: example text 2025-01-01 owner/r2 branch/name Approved by u1
                            decorators: [ { regex: /^(.) (    |   \d|  \d\d| \d\d\d|\d+) (\S+)\s+(\S+).+?\s+(?:\d{4}-\d{2}-\d{2} \d{2}h\d{2}|\d{2}h\d{2} +) +(\S+\/\S+)( \S+|)( .+|)$/d,
                                            decor: [ { ref: getRefState },
                                                     { ref: getRefPr },
                                                     { ref: getRefRepo },
                                                     { attr: { style: 'color: var(--clr-syntax0)' } },
                                                     { attr: { style: 'color: var(--rule-clr-comment)' } },
                                                     { attr: { style: 'color: var(--clr-syntax1)' } },
                                                     { attr: {} } ] } ] })

  Cmd.add('branch', () => branch(), mo)
  Cmd.add('equal', () => equal(), mo)
  Cmd.add('json', () => json(), mo)
  Cmd.add('json pr', () => jsonPr(), mo)
  Cmd.add('refresh', () => refresh(Pane.current()), mo)
  Cmd.add('refresh full', () => refreshFull(), mo)
  Cmd.add('open notification', () => openNotification(), mo)
  Cmd.add('mark read', () => markRead(), mo)
  Cmd.add('mark done', () => markDone(), mo)
  Cmd.add('next notification', () => go(1), mo)
  Cmd.add('previous notification', () => go(-1), mo)
  Cmd.add('show', () => show(), mo)
  Cmd.add('show pr', () => showPr(), mo)
  Cmd.add('show release', () => showRelease(), mo)
  Cmd.add('toggle hidden', () => toggleHidden(), mo)

  // should use view mode
  // `Enter` is `show` below, and a second `Em.on` for one key replaces the
  // first (js/em.mjs's `on` writes `ons[key] = { key, to }`), so binding it to
  // `Shrug` here only made a dead binding: Enter never shugged, and the sibling
  // `Tab -> Shrug` beside it made the pair look live. The PRs map beside this
  // one binds only `Tab -> Shrug`, so this is the stray one.
  Cmd.add('self insert', () => Mess.say(U.shrug), mo)
  Em.on('Tab', 'Shrug', mo)
  Em.on('q', 'bury', mo)
  Em.on('Backspace', 'scroll up', mo)
  Em.on(' ', 'scroll down', mo)

  Em.on('Enter', 'show', mo)
  Em.on('=', 'equal', mo)
  Em.on('b', 'branch', mo)
  Em.on('d', 'mark done', mo)
  Em.on('g', 'refresh', mo)
  Em.on('G', 'refresh full', mo)
  Em.on('h', 'toggle hidden', mo)
  Em.on('j', 'json', mo)
  Em.on('J', 'vc hub json', mo)
  Em.on('n', 'next line', mo)
  Em.on('p', 'previous line', mo)
  Em.on('P', 'json pr', mo)
  Em.on('r', 'mark read', mo)
  Em.on('w', 'open notification', mo)

  Cmd.add('vc hub', () => {
                      let p

                      p = Pane.current()
                      if (buf)
                        p.setBuf(buf)
                      else {
                        buf = Buf.add('Vc Hub', 'Vc Hub',
                                      Ed.divW(0, 0, { ml: hubMl() }),
                                      p.dir)
                        buf.vars('hub').threadIds = []
                        buf.vars('hub').rows = []
                        buf.icon = 'log'
                        buf.opts.set('core.lint.enabled', 0)
                        buf.opts.set('core.line.wrap.enabled', 0)
                        buf.opts.set('core.line.numbers.show', 0)
                        buf.opts.set('core.folding.enabled', 0)
                        buf.opts.set('highlightIndent.enabled', 0)
                        buf.opts.set('minimap.enabled', 0)
                        buf.opts.set('ruler.enabled', 0)
                        p.setBuf(buf, {}, () => refresh(p))
                      }
                    })

  Cmd.add('vc hub json', () => {
                           getNotifications(0, data => {
                                                 let p

                                                 p = Pane.current()
                                                 Ed.make(p,
                                                         { name: 'vc-hub.json',
                                                           dir: p.dir },
                                                         view => {
                                                           view.buf.file = 'vc-hub.json'
                                                           view.buf.opts.set('core.lang', 'json')
                                                           view.insert(JSON.stringify(data, null, 2))
                                                           view.buf.modified = 0
                                                         })
                                               })
                         })

  Cmd.add('vc review', review)
}

function initPrs
() {
  let mo, buf

  function prsMl
  () {
    return divCl('ml edMl',
                 [ divCl('edMl-type',
                         img(Icon.path('log'), 'PRs', 'filter-clr-text')),
                   divCl('ml-name', 'VC PRs'),
                   divCl('ml-close') ])
  }

  function ensureUser
  (cb) {
    if (cachedUser) {
      cb(cachedUser)
      return
    }

    Mess.say('Fetching user...')
    VcGithub.get('https://api.github.com/user',
                 0,
                 (err, status, data) => {
                   if (err) {
                     Mess.yell('Get user: ' + err.message)
                     return
                   }
                   cachedUser = data.login
                   Mess.say('')
                   cb(cachedUser)
                 })
  }

  function prsUrl
  (user) {
    return 'https://api.github.com/search/issues?q=is:pr+author:' + user + '+sort:updated-desc&per_page=50'
  }

  function refresh
  (p) {
    function refreshData
    (data) {
      let out, rows, widths

      function makeLine
      (r) {
        return r.state.slice(0, 1).padStart(widths[0])
          + ' ' + r.num.padStart(widths[1])
          + ' ' + r.repo.padEnd(widths[2])
          + ' ' + r.title.padEnd(widths[3])
          + ' ' + r.updated.padEnd(widths[4])
          + ' ' + r.ownerRepo.padStart(widths[5])
          + (r.branch?.length ? (' ' + r.branch) : '')
          + (r.author?.length ? (' ' + r.author) : '')
          + (r.approvedBy?.length ? (' ' + r.approvedBy) : '')
          + (r.comments ? (' ✉' + r.comments) : '')
          + '\n'
      }

      if (data.items.length == 0) {
        p.buf.append('Empty\n', 1)
        return
      }

      rows = data.items.map(pr => {
                              let state, repo, ownerRepo, url

                              url = pr.html_url
                              ownerRepo = pr.repository_url?.replace('https://api.github.com/repos/', '') || ''
                              state = pr.state == 'open' ? 'O' : (pr.merged ? 'M' : 'C')
                              repo = ownerRepo.split('/')[1] || ''

                              return { num: String(pr.number),
                                       state,
                                       prState: '',
                                       repo,
                                       ownerRepo,
                                       title: pr.title,
                                       updated: VcCommon.formatDate(pr.updated_at),
                                       branch: '',
                                       author: '',
                                       approvedBy: '',
                                       comments: 0,
                                       url }
                            })

      widths = [ 1, 4, 0, 0, 0, 0 ]
      rows.forEach(r => {
                     widths[2] = Math.max(widths[2], r.repo.length)
                     widths[3] = Math.max(widths[3], r.title.length)
                     widths[4] = Math.max(widths[4], r.updated.length)
                     widths[5] = Math.max(widths[5], r.ownerRepo.length)
                   })

      out = ''
      rows.forEach(r => {
                     p.buf.vars('prs').rows.push(r)
                     out += makeLine(r)
                   })
      p.buf.append(out, 1)
      p.view.lineStart()

      rows.forEach((r, index) => {
                     if (r.ownerRepo)
                       VcGithub.getPr(0, r.ownerRepo, r.num,
                                      res => {
                                        if (res) {
                                          let approvedBy, view

                                          r.prState = res.state
                                          r.branch = res.branch
                                          r.author = '✎' + res.pr.user.login // 📝 too bright on dark, 🖍 too red
                                          approvedBy = res.reviews?.find(rv => rv.state == 'APPROVED')
                                          r.approvedBy = approvedBy ? ('✔' + approvedBy.user) : ''
                                          r.comments = res.comments?.length || 0
                                          view = buf?.anyView()
                                          if (view) {
                                            let from, range, line

                                            from = Ed.posToBep(view, Pos.make(index, 0))
                                            range = Ed.makeRange(view,
                                                                 from,
                                                                 Ed.posToBep(view, Pos.make(index + 1, 0)))
                                            range.remove()
                                            line = makeLine(r)
                                            buf.insert(line, from)
                                          }
                                        }
                                      })
                   })
    }

    p.buf.clear()
    p.buf.vars('prs').rows = []

    ensureUser(user => VcGithub.get(prsUrl(user),
                                    0,
                                    (err, status, data) => err ? Mess.yell('PRs: ' + err.message) : refreshData(data)))
  }

  function openPr
  () {
    let p, url

    p = Pane.current()
    url = p.view.buf.vars('prs').rows[p.view.pos.row].url
    if (url)
      Tron.cmd('shell.open', [ url ], err => {
                                        if (err) {
                                          Mess.yell('shell.open: ' + err.message)
                                          return
                                        }
                                      })
    else
      Mess.yell('Missing URL')
  }

  function showPr
  (u, we) {
    let ownerRepo, num

    if (we?.e?.target?.dataset?.ownerRepo) {
      ownerRepo = we.e.target.dataset.ownerRepo
      num = we.e.target.dataset.num
    }
    else {
      let p, row

      p = Pane.current()
      row = p.view.buf.vars('prs').rows[p.view.pos.row]
      ownerRepo = row.ownerRepo
      num = row.num
    }
    if (ownerRepo && num)
      getAndShowPr(Pane.current(), ownerRepo, num)
    else
      Mess.yell('Missing ownerRepo or num')
  }

  function equal
  () {
    let p, row

    p = Pane.current()
    row = p.view.buf.vars('prs').rows[p.view.pos.row]
    if (row.ownerRepo || row.num)
      prEqual(row.ownerRepo, row.num, p)
    else
      Mess.yell('Missing ownerRepo or num')
  }

  function go
  (n) {
    if (n == 0)
      return
    if (n > 0)
      Cmd.run('next line')
    else
      Cmd.run('previous line')
  }

  function branch
  () {
    let p, row

    p = Pane.current()
    row = p.view.buf.vars('prs').rows[p.view.pos.row]
    if (row.ownerRepo)
      branchOwnerRepo(p, row, row.ownerRepo)
    else
      Mess.yell('Missing ownerRepo')
  }

  mo = Mode.add('VC PRs', { viewInit: Ed.viewInit,
                            viewCopy: Ed.viewCopy,
                            initFns: Ed.initModeFns,
                            parentsForEm: 'ed',
                            decorators: [ { regex: /^(.) (    |   \d|  \d\d| \d\d\d|\d+) (\S+)\s+(.+?)\s+((?:[A-Z][a-z]{2} )?\d{4}-\d{2}-\d{2} \d{2}h\d{2}|\d{2}h\d{2} +) +(\S+\/\S+)( \S+|)( .+|)$/d,
                                            decor: [ { ref: getRefState },
                                                     { ref: getRefPrPr },
                                                     { ref: getRefRepoPr },
                                                     { ref: getRefTitle },
                                                     { attr: {} },
                                                     { attr: { style: 'color: var(--rule-clr-comment)' } },
                                                     { attr: { style: 'color: var(--clr-syntax1)' } },
                                                     { attr: { style: 'color: var(--clr-syntax1)' } } ] } ] })

  Cmd.add('branch', () => branch(), mo)
  Cmd.add('equal', () => equal(), mo)
  Cmd.add('refresh', () => refresh(Pane.current()), mo)
  Cmd.add('open pr', () => openPr(), mo)
  Cmd.add('show pr', (u, we) => showPr(u, we), mo)
  Cmd.add('next pr', () => go(1), mo)
  Cmd.add('previous pr', () => go(-1), mo)

  // should use view mode
  Cmd.add('self insert', () => Mess.say(U.shrug), mo)
  Em.on('Tab', 'Shrug', mo)
  Em.on('q', 'bury', mo)
  Em.on('Backspace', 'scroll up', mo)
  Em.on(' ', 'scroll down', mo)

  Em.on('Enter', 'show pr', mo)
  Em.on('=', 'equal', mo)
  Em.on('b', 'branch', mo)
  Em.on('g', 'refresh', mo)
  Em.on('J', 'vc prs json', mo)
  Em.on('n', 'next line', mo)
  Em.on('p', 'previous line', mo)
  Em.on('w', 'open pr', mo)

  Cmd.add('vc prs json', () => {
                           let p

                           p = Pane.current()
                           ensureUser(user => VcGithub.get(prsUrl(user),
                                                           0,
                                                           (err, status, data) => {
                                                             if (err) {
                                                               Mess.yell('PRs: ' + err.message)
                                                               return
                                                             }
                                                             Ed.make(p,
                                                                     { name: 'vc-prs.json',
                                                                       dir: p.dir },
                                                                     view => {
                                                                       view.buf.file = 'vc-prs.json'
                                                                       view.buf.opts.set('core.lang', 'json')
                                                                       view.insert(JSON.stringify(data, null, 2))
                                                                       view.buf.modified = 0
                                                                     })
                                                           }))
                         })

  Cmd.add('vc prs', () => {
                      let p

                      p = Pane.current()
                      if (buf)
                        p.setBuf(buf)
                      else {
                        buf = Buf.add('VC PRs', 'VC PRs',
                                      Ed.divW(0, 0, { ml: prsMl() }),
                                      p.dir)
                        buf.vars('prs').rows = []
                        buf.icon = 'log'
                        buf.opts.set('core.lint.enabled', 0)
                        buf.opts.set('core.line.wrap.enabled', 0)
                        buf.opts.set('core.line.numbers.show', 0)
                        buf.opts.set('core.folding.enabled', 0)
                        buf.opts.set('highlightIndent.enabled', 0)
                        buf.opts.set('minimap.enabled', 0)
                        buf.opts.set('ruler.enabled', 0)
                        p.setBuf(buf, {}, () => refresh(p))
                      }
                    })
}

function initCommit
() {
  let mo, hist, reErr, reFile, encoder

  function runGit
  (text) {
    let cm

    cm = text?.trim()
    if (cm == null)
      Mess.toss('Commit message missing')
    else {
      let b64

      // encode for eg ¯\_(ツ)_/¯ because btoa requires utf8.
      b64 = globalThis.btoa(String.fromCharCode(...new Uint8Array(encoder.encode(cm))))
      Shell.shell1(Loc.appDir().join('bin/check-and-commit-64') + ' ' + b64,
                   { end: 1,
                     afterEndPoint: 1 },
                   rbuf => rbuf.mode = 'commit result')
      hist.add(cm)
    }
  }

  function commit
  () {
    Prompt.ask({ nest: 1,
                 text: 'Commit Message:',
                 placeholder: '',
                 hist },
               runGit)
  }

  encoder = new globalThis.TextEncoder()
  hist = Hist.ensure('commit')

  Cmd.add('vc commit', () => commit())

  //

  reErr = /^([^:]+):([0-9]+):([0-9]+):.*$/d
  reFile = /^([^:\s]+):([^0-9]+.*)?$/d

  mo = Mode.add('Commit Result', { viewInit: Ed.viewInit,
                                   viewCopy: Ed.viewCopy,
                                   initFns: Ed.initModeFns,
                                   parentsForEm: 'ed',
                                   decorators: [ { regex: reErr,
                                                   decor: [ { attr: { style: 'color: var(--rule-clr-comment);',
                                                                      'data-run': 'edit' } },
                                                            { attr: { style: 'color: var(--rule-clr-comment);' } },
                                                            { attr: { style: 'color: var(--rule-clr-comment);' } } ] },
                                                 { regex: reFile,
                                                   decor: [ { attr: { style: 'color: var(--rule-clr-entity);',
                                                                      'data-run': 'edit' } } ] } ] })

  Cmd.add('edit', () => Shell.edit(), mo)
  Cmd.add('next error', () => Shell.nextErr(1), mo)
  Cmd.add('previous error', () => Shell.nextErr(-1), mo)

  Em.on('e', 'edit', mo)
  Em.on('n', 'next error', mo)
  Em.on('p', 'previous error', mo)
  Em.on('Enter', 'edit', mo)

  // should use view mode
  Em.on('q', 'bury', mo)
  Em.on('Backspace', 'scroll up', mo)
  Em.on(' ', 'scroll down', mo)
}

function gitFile
(dir, file, cb) { // (file, code)  file is absolute
  Shell.runToString(dir, 'git', [ 'rev-parse', '--show-toplevel' ], false, (root, code) => {
                                                                             if (code) {
                                                                               cb(null, code)
                                                                               return
                                                                             }
                                                                             root = Loc.make(root.trim())
                                                                             root.ensureSlash()
                                                                             root.join(file)
                                                                             cb(root.path, 0)
                                                                           })
}

function initEqual
() {
  let mo

  function nextH
  () {
    let p, pos, end

    p = Pane.current()
    p.view.lineStart()
    p.view.lineNext()
    pos = p.view.pos
    end = p.view.len

    while (1) {
      let line

      if (Ed.posRow(pos) >= end) {
        p.view.bufEnd()
        return
      }
      line = p.view.lineAt(pos)
      if (line.startsWith('@@')) {
        p.view.bep = Ed.posToBep(p.view, pos)
        return
      }
      Ed.posRowIncr(pos)
    }
  }

  function prevH
  () {
    let p, pos

    p = Pane.current()
    p.view.lineStart()
    p.view.linePrev()
    pos = p.view.pos
    while (1) {
      let line

      if (Ed.posRow(pos) <= 0) {
        p.view.bufStart()
        return
      }

      line = p.view.lineAt(pos)
      if (line.startsWith('@@')) {
        p.view.bep = Ed.posToBep(p.view, pos)
        return
      }
      Ed.posRowDecr(pos)
    }
  }

  function currentH
  (p) {
    let psn, count

    psn = p.view.psn
    psn.lineStart()
    count = -1
    while (1) {
      let line

      if (psn.row <= 0)
        break

      line = p.view.lineAt(psn.pos)
      if (line.startsWith('+++'))
        break
      if (line.startsWith('@@'))
        count++

      psn.linePrev()
    }
    return count
  }

  function currentOldFile
  (p) {
    let psn

    psn = p.view.psn
    psn.lineStart()
    while (1) {
      let line

      if (psn.row <= 0)
        break

      line = p.view.lineAt(psn.pos)
      if (line.startsWith('+++ '))
        return line.slice('+++ '.length)

      psn.linePrev()
    }
  }

  function applyH
  () {
    let p, entries, hunk, iHunk, file, lineNum, text

    function abs
    (f, dir, cb) { // (file)
      Tron.acmd('project.root', [ dir ]).then(data => {
                                                if (data.dir)
                                                  cb(Loc.make(data.dir).join(f))
                                                else {
                                                  Mess.say('Outside git, using current dir')
                                                  cb(Loc.make(dir).join(f))
                                                }
                                              })
    }

    function run
    (view, data, f, reverse) {
      Shell.runToString(p.dir,
                        'patch',
                        [ ...(reverse ? [ '--reverse' ] : []),
                          '--no-backup-if-mismatch',
                          '--force',
                          '-i', data.file, f ],
                        0,
                        (str, code) => {
                          Tron.cmd('dir.rm', [ data.dir, { recurse: 1 } ], err => {
                                                                             if (err)
                                                                               Mess.yell('Error deleting: ' + err.message)
                                                                           })
                          if (code) {
                            Mess.yell('Error: ' + code + ': ' + str)
                            return
                          }
                          // revert to show changes
                          Ed.Backend.revertV(view, { lineNum })
                        })
    }

    p = Pane.current()

    // Parse the patch.

    entries = Diff.parsePatch(p.buf.text())

    // Strip it down to just the hunk.

    iHunk = currentH(p)
    file = currentOldFile(p)
    entries = entries.filter(f => f.oldFileName == file)
    if (entries.length == 0) {
      Mess.yell('Empty')
      return
    }
    if (entries.length > 1) {
      Mess.yell('Multiple entries in patch for file')
      return
    }
    hunk = entries[0].hunks[iHunk]
    entries[0].hunks = [ hunk ]
    // May be wrong if file modified since patch made.
    lineNum = hunk.newStart

    // Build patch text.

    text = Diff.formatPatch(entries)

    // Get the actual file name.

    abs(file, p.buf.dir, absFile => {

                           // Apply it.

                           // Make sure file is open
                           p.open(absFile, null, view => {
                                                   // Must be saved
                                                   if (p.buf.modified)
                                                     Mess.toss('Please save first')
                                                   // put patch in tmp file
                                                   Tron.acmd('file.save.tmp', [ text ]).then(data => {
                                                                                               if (data.err) {
                                                                                                 Mess.yell('file.save.tmp: ' + data.err.message)
                                                                                                 return
                                                                                               }
                                                                                               Shell.runToString(p.dir,
                                                                                                                 'patch',
                                                                                                                 [ '--dry-run', '--reverse', '--force', '-i', data.file, absFile ],
                                                                                                                 0,
                                                                                                                 (str, code) => {
                                                                                                                   if (code == 0) {
                                                                                                                     Prompt.yn('Looks like hunk is already applied. Reverse it?',
                                                                                                                               { nest: 1 },
                                                                                                                               yes => yes && run(view, data, absFile, 1))
                                                                                                                     return
                                                                                                                   }
                                                                                                                   run(view, data, absFile)
                                                                                                                 })
                                                                                             })
                                                 })
                         })
  }

  // `<` and `>` walk the log the commit on screen was picked from, newest first:
  // the line above is newer and the line below is older, the same ladder a bare
  // `vc equal` walks (`num` 0 is HEAD, 1 is HEAD~1, ...). With no log to walk
  // (a `git show` of a hash that came from somewhere else) there is no
  // neighbour, and a key that cannot apply is a yell, not a crash: `toss` used
  // to name the whole `SC: <path> --no-prefix <hash>` buffer in the top bar.
  function step
  (b, hash, nth) {
    let args, dir

    args = b.vars('vc equal').args
    if (args == undefined) {
      Mess.yell('No log to find the next commit in')
      return
    }
    // The same log, as full hashes: the subcommand moves in front of the
    // options, `--oneline` is what the buffer showed, and `--no-decorate` names
    // nothing here. A `-S term` and any range stay, so a search log steps
    // through its own hits. `--no-pager` because the command runs on a pty
    // (js/main-shell-run.mjs): with stdout a tty git starts the pager, which
    // sits waiting for a keypress the run will never send, or exits non-zero
    // itself, and either way the list never arrives.
    args = [ '--no-pager', 'log', '--format=%H',
             ...args.filter(a => ((a == 'log') || (a == '--oneline') || (a == '--no-decorate')) ? 0 : 1) ]
    dir = b.dir
    Shell.runToString(dir, 'git', args, 0, (str, code) => {
                                             let hashes, i, target

                                             if (code) {
                                               Mess.yell('git log failed: ' + (String(str).split('\n')[0].trim() || code))
                                               return
                                             }
                                             // The run is on a pty, so every line ends
                                             // `\r\n`: trim the `\r` or the hash goes
                                             // to `git show` as `<hash>\r` and git
                                             // refuses it as an unknown revision.
                                             hashes = str.split('\n').map(l => l.trim()).filter(l => l.length)
                                             i = hashes.findIndex(h => h.startsWith(hash))
                                             if (i == -1) {
                                               Mess.yell('Commit is no longer in the log')
                                               return
                                             }
                                             target = i + nth
                                             if (target < 0) {
                                               Mess.yell('Start of log')
                                               return
                                             }
                                             if (target >= hashes.length) {
                                               Mess.yell('End of log')
                                               return
                                             }
                                             showHash(hashes[target], b.vars('vc equal').args)
                                           })
  }

  function prev
  (nth) {
    let b, hash, num

    b = View.current().buf
    hash = b.vars('vc equal').hash
    if (hash) {
      step(b, hash, nth)
      return
    }
    // Commit num is set when the buffer is created. Parsing it from the name
    // stopped working when git show moved behind bin/git-show.
    num = b.vars('vc equal').num
    num += nth
    if (isNaN(num)) {
      Mess.yell('No commit number for this buffer')
      return
    }
    equalN(num)
  }

  function finish
  (b) {
    b.mode = 'patch'
    b.opts.set('core.lint.enabled', 0)
    b.addMode('view')
    b.addMode('equal')
  }

  function remember
  (b, num) {
    b.vars('vc equal').num = num
    b.addMode('view')
  }

  function equalN
  (num) {
    // The patch mode is installed on close (see git above): refining a diff
    // that is still streaming is what made Vc Equal slow.
    if ((num == null) || (num < 0))
      Shell.spawn1(Loc.appDir().join('bin/git-eq'),
                   [],
                   { end: 1,
                     afterEndPoint: 1,
                     onClose: finish },
                   b => remember(b, -1))
    else
      Shell.spawn1(Loc.appDir().join('bin/git-show'),
                   [ '--no-prefix', 'HEAD~' + num ],
                   { end: 1,
                     afterEndPoint: 1,
                     onClose: finish },
                   b => remember(b, num))
  }

  function equalBr
  () {
    Shell.spawn1(Loc.appDir().join('bin/git-eq-br'),
                 [],
                 { end: 1,
                   afterEndPoint: 1,
                   onClose: finish },
                 b => b.addMode('view'))
  }

  function equal
  (u) {
    if (u == 1)
      equalN()
    else
      equalBr()
  }

  function goto
  (other) {
    let p

    p = Pane.current()
    if (other)
      Pane.nextOrSplit()

    p.view.excur(() => {
                   let pos, lineNum, offset, first

                   lineNum = -1
                   offset = -1 // hunk line (@@ -N,...) is 1 before line N
                   pos = p.view.pos
                   pos.col = 0
                   first = 1
                   while (1) {
                     let line

                     if (Ed.posRow(pos) <= 0) {
                       Mess.say('Reached start of buffer')
                       return
                     }
                     line = p.view.lineAt(pos)
                     if ((lineNum == -1) && line.startsWith('@@ ')) {
                       let num

                       num = /^@@ -[^ ]+ +\+([0-9]+)/.exec(line)
                       if (num)
                         num = num[1]
                       if (num && num.length)
                         lineNum = parseInt(num) + offset
                       else
                         Mess.log('failed to parse hunk line: ' + line)
                     }
                     if (lineNum == -1)
                       if (line.startsWith('-')) {
                         // removed line
                         if (first)
                         // must include in count if start line is a removed line
                           offset++
                       }
                       else
                         offset++
                     first = 0
                     if (line.startsWith('+++ ')) {
                       let loc, file

                       file = line.slice(4)
                       loc = Loc.make(p.buf.dir)
                       loc.ensureSlash()
                       loc.join(file)
                       Tron.cmd('file.stat', loc.path, err => {
                                                         if (err)
                                                           if (err.code == 'ENOENT')
                                                           // try relative to the current git root
                                                             gitFile(p.buf.dir, file, repoFile => {
                                                                                        if (repoFile)
                                                                                          Pane.openFile(repoFile, lineNum)
                                                                                        else
                                                                                          Mess.toss('File missing')
                                                                                      })
                                                           else
                                                             Mess.toss(err)
                                                         else
                                                           Pane.openFile(loc.path, lineNum)
                                                       })
                       return
                     }
                     Ed.posRowDecr(pos)
                   }
                 })
  }

  mo = Mode.add('Equal')

  Cmd.add('goto source', () => goto(), mo)
  Cmd.add('goto source in other pane', () => goto(1), mo)
  Cmd.add('apply hunk', () => applyH(), mo)
  Cmd.add('next hunk', () => nextH(), mo)
  Cmd.add('previous hunk', () => prevH(), mo)
  Cmd.add('next commit', () => prev(-1), mo)
  Cmd.add('previous commit', () => prev(1), mo)

  Em.on('a', 'Apply Hunk', mo)
  Em.on('e', 'Goto Source', mo)
  Em.on('g', 'Vc Equal', mo)
  Em.on('n', 'Next Hunk', mo)
  Em.on('o', 'Goto Source In Other Pane', mo)
  Em.on('p', 'Previous Hunk', mo)
  Em.on('Enter', 'Goto Source', mo)
  Em.on('>', 'Next Commit', mo)
  Em.on('<', 'Previous Commit', mo)

  Cmd.add('vc equal', equal)
}

function reset
() {
  Prompt.yn('Reset Git dir?',
            { icon: 'warning',
              nest: 1 },
            yes => yes && git('git reset HEAD~1'))
}

// Open the patch for `hash`, remembering which commit it is and how the log it
// was picked from was made (`logArgs`). `<` and `>` then ask git for the
// neighbours in that same list (see `step`), which a distance from HEAD cannot
// answer: `HEAD~n` follows first parents, so it disagrees with `git log` as soon
// as a merge is in the list.
function showHash
(hash, logArgs) {
  let args

  args = [ '--no-prefix' ]
  if (hash)
    args.push(hash)
  // bin/git-show caps the diff at a readable size (see bin/diff-cap).
  Shell.spawn1(Loc.appDir().join('bin/git-show'),
               args,
               { name: 'git-show',
                 end: 1,
                 afterEndPoint: 1,
                 onClose: b => {
                   b.mode = 'patch'
                   b.opts.set('core.lint.enabled', 0)
                   b.addMode('view')
                   b.addMode('equal')
                 } },
               b => {
                 // Next/previous commit only make sense from bare `git show`.
                 if (hash == undefined)
                   b.vars('vc equal').num = 0
                 else {
                   b.vars('vc equal').hash = hash
                   b.vars('vc equal').args = logArgs
                 }
                 b.addMode('view')
               })
}

function divW
(mode, args) {
  let busyW

  busyW = divCl('shell-exit-w', busyCo())
  return Ed.divW(0, 0, { ml: vcMl(args, mode),
                         extraCo: busyW })
}

function viewCopy
(to, from, lineNum, whenReady) {
  Ed.viewCopy(to,
              from,
              lineNum,
              v => {
                let busyW

                busyW = v.ele.querySelector('.shell-exit-w')
                if (busyW) {
                  let fromBusyW

                  fromBusyW = from.ele.querySelector('.shell-exit-w')
                  if (fromBusyW)
                    busyW.innerText = fromBusyW.innerText
                }
                if (whenReady)
                  whenReady(v)
              })
}

// A buffer the app still knows. A log's closure keeps the buffer it opened, and
// closing that buffer leaves the reference behind: reusing it draws a buffer that
// is in no pane's list -- `C-x A-b` cannot reach it and `Buf.find` cannot find
// it. That is the "the log is gone from the buffers list" state, so the question
// is asked of the shared list rather than of the variable.
function bufListed
(buf) {
  return (buf && Buf.shared().buffers.includes(buf)) ? 1 : 0
}

function initLog
() {
  let mo, buf, hist

  function next
  (n) {
    let p

    if (n == 0)
      return
    p = Pane.current()
    Ed.vfind(p.view,
             '^commit [0-9a-f]+(( |\t).*)?$',
             0,
             { skipCurrent: 1,
               backwards: n < 0,
               wrap: 0,
               caseSensitive: 0,
               wholeWord: 0,
               regExp: 1 })
    Cmd.run('line start')
  }

  function oneLine
  (u, we) {
    let p

    p = Pane.current()
    if (p.buf.vars('vc log').search)
      Cmd.run('vc log search one-line', 0, 1, we, p.buf.vars('vc log').search)
    else
      Cmd.run('vc log one-line')
  }

  function refresh
  (p) {
    p.buf.clear()
    Shell.run(p.dir, 'git', p.buf.vars('vc log').args,
              { buf: p.buf,
                end: 1,
                afterEndPoint: 1,
                onClose: (b, code) => busyClose(p, code),
                onErr: (b, err) => busyErr(p, err) })
  }

  function show
  () {
    let p, prefix

    prefix = 'commit '
    p = Pane.current()
    while (1) {
      let l

      l = p.line()
      if (l.startsWith(prefix)) {
        showHash(l.slice(prefix.length).split(' ', 1)?.at(0), p.buf.vars('vc log').args)
        return
      }
      if (p.pos.row == 0)
        return
      p.view.linePrev()
    }
  }

  function click
  (u, we) {
    let p, tok

    if (we?.e == undefined)
      return
    p = Pane.current()
    tok = Ed.tokenAt(we.e.x, we.e.y)
    if (tok?.name == 'Hash')
      showHash(tok.text, p.buf.vars('vc log').args)
  }

  mo = Mode.add('VC Log', { viewInit: Ed.viewInit,
                            viewCopy,
                            initFns: Ed.initModeFns,
                            parentsForEm: 'ed' })

  Cmd.add('one-line', () => oneLine(Pane.current()), mo)
  Cmd.add('refresh', () => refresh(Pane.current()), mo)
  Cmd.add('next commit', () => next(1), mo)
  Cmd.add('previous commit', () => next(-1), mo)
  Cmd.add('show', () => show(), mo)

  Cmd.add('vc log', u => {
                      let args, p

                      args = [ 'log' ]
                      if (u == 4)
                        args.push('main..HEAD')
                      p = Pane.current()
                      if (bufListed(buf)) {
                        buf.dir = p.dir
                        busySet(buf, busyCo())
                      }
                      else {
                        buf = Buf.add('VC Log',
                                      'VC Log',
                                      divW('VC Log', args),
                                      p.dir)
                        buf.vars('ed').fillParent = 0
                        buf.icon = 'log'
                      }
                      buf.vars('vc log').args = args
                      buf.opts.set('core.lint.enabled', 0)
                      buf.opts.set('minimap.enabled', 0)
                      buf.opts.set('core.lang', 'git log')
                      p.setBuf(buf, {}, () => {
                                          refresh(p)
                                        })
                    })

  Cmd.add('vc log search', (u, we, term) => {
                             function go
                             (text) {
                               if (text && text.trim().length) {
                                 let args, p, b

                                 args = [ 'log', '-S', text ]
                                 p = Pane.current()
                                 b = Buf.add('VC Log: ' + text,
                                             'VC Log',
                                             divW('VC Log', args),
                                             p.dir)
                                 b.vars('vc log').args = args
                                 b.vars('vc log').search = text
                                 b.vars('ed').fillParent = 0
                                 b.icon = 'log'
                                 b.opts.set('core.lint.enabled', 0)
                                 b.opts.set('minimap.enabled', 0)
                                 b.opts.set('core.lang', 'git log')
                                 hist.add(text)
                                 p.setBuf(b, {}, () => {
                                                   refresh(p)
                                                 })
                               }
                             }

                             if (term)
                               go(term)
                             else
                               Prompt.ask({ text: 'VC Log Search:',
                                            hist,
                                            nest: 1 },
                                          go)
                           })

  hist = Hist.ensure('vc-log-search')

  Cmd.add('click', click, mo)

  Em.on('click', 'click', mo)

  // should use view mode
  Em.on('q', 'bury', mo)
  Em.on('Backspace', 'scroll up', mo)
  Em.on(' ', 'scroll down', mo)

  Em.on('g', 'refresh', mo)
  Em.on('l', 'one-line', mo)
  Em.on('L', 'refresh', mo)
  Em.on('n', 'next commit', mo)
  Em.on('Tab', 'next commit', mo)
  Em.on('p', 'previous commit', mo)
  Em.on('C-Tab', 'previous commit', mo)
  Em.on('e', 'show', mo)
  Em.on('Enter', 'show', mo)
  Em.on('=', 'show', mo)

  return hist
}

function initLogOneLine
(hist) {
  let mo, buf

  function full
  (u, we) {
    let p

    p = Pane.current()
    if (p.buf.vars('vc log one-line').search)
      Cmd.run('vc log search', 0, 1, we, p.buf.vars('vc log one-line').search)
    else
      Cmd.run('vc log')
  }

  function refresh
  (p) {
    p.buf.clear()
    Shell.run(p.dir, 'git', p.buf.vars('vc log one-line').args,
              { buf: p.buf,
                end: 1,
                afterEndPoint: 1,
                onClose: (b, code) => busyClose(p, code),
                onErr: (b, err) => busyErr(p, err) })
  }

  function next
  (n) {
    let p

    if (n == 0)
      return
    p = Pane.current()
    Ed.vfind(p.view,
             '^[0-9a-f]+(( |\t).*)?$',
             0,
             { skipCurrent: 1,
               backwards: n < 0,
               wrap: 0,
               caseSensitive: 0,
               wholeWord: 0,
               regExp: 1 })
    Cmd.run('line start')
  }

  // Picking a commit in the one-line log opens the patch in the same pane. The
  // commit is what was picked, and the log is an index to come back to: it stays
  // a buffer in the buffers list, so `C-x A-b` brings it back with its commits.
  // `o` is the command that opens the patch beside the log (Pane.nextOrSplit);
  // using it for the pick itself was tried in ch232 and rejected -- it changed
  // the reading position of the pane the user was working in.
  function showCommit
  (other) {
    let p, l, hash

    p = Pane.current()
    l = p.line()
    hash = /^([0-9a-f]+)/.exec(l)?.[1]
    if (hash) {
      if (other)
        Pane.nextOrSplit()
      showHash(hash, p.buf.vars('vc log one-line').args)
    }
  }

  Cmd.add('vc log one-line', u => {
                               let args, p

                               args = [ 'log', '--oneline', '--no-decorate' ]
                               if (u == 4)
                                 args.push('main..HEAD')
                               p = Pane.current1()
                               p.focus()
                               if (bufListed(buf)) {
                                 buf.dir = p.dir
                                 busySet(buf, busyCo())
                               }
                               else {
                                 buf = Buf.add('VC Log One-Line', 'VC Log One-Line',
                                               divW('VC Log One-Line', args),
                                               p.dir)
                                 buf.vars('ed').fillParent = 0
                                 buf.icon = 'log'
                               }
                               buf.vars('vc log one-line').args = args
                               buf.opts.set('core.lint.enabled', 0)
                               buf.opts.set('minimap.enabled', 0)
                               //buf.opts.set('core.lang', 'git log')
                               buf.mode = 'VC Log One-Line'
                               p.setBuf(buf, {}, () => {
                                                   refresh(p)
                                                 })
                             })

  Cmd.add('vc log search one-line', (u, we, term) => {
                                      function go
                                      (text) {
                                        if (text && text.trim().length) {
                                          let args, p, b

                                          args = [ 'log', '--oneline', '--no-decorate', '-S', text ]
                                          p = Pane.current()
                                          b = Buf.add('VC Log1: ' + text,
                                                      'VC Log One-Line',
                                                      divW('VC Log One-Line', args),
                                                      p.dir)
                                          b.vars('vc log one-line').search = text
                                          b.vars('vc log one-line').args = args
                                          b.vars('ed').fillParent = 0
                                          b.icon = 'log'
                                          b.opts.set('core.lint.enabled', 0)
                                          b.opts.set('minimap.enabled', 0)
                                          //b.opts.set('core.lang', 'git log')
                                          hist.add(text)
                                          p.setBuf(b, {}, () => {
                                                            refresh(p)
                                                          })
                                        }
                                      }

                                      if (term)
                                        go(term)
                                      else
                                        Prompt.ask({ text: 'VC Log Search:',
                                                     hist,
                                                     nest: 1 },
                                                   go)
                                    })

  mo = Mode.add('VC Log One-Line', { viewInit: Ed.viewInit,
                                     viewCopy,
                                     initFns: Ed.initModeFns,
                                     parentsForEm: 'ed',
                                     decorators: [ { regex: /^([0-9a-f]+)/d,
                                                     decor: [ { attr: { class: 'vc_log-hash',
                                                                        'data-run': 'show' } } ] } ] })
  Cmd.add('full', () => full(Pane.current()), mo)
  Cmd.add('refresh', () => refresh(Pane.current()), mo)
  Cmd.add('next commit', () => next(1), mo)
  Cmd.add('previous commit', () => next(-1), mo)
  Cmd.add('show', () => showCommit(), mo)
  Cmd.add('show commit', () => showCommit(), mo)
  Cmd.add('show commit in other pane', () => showCommit(1), mo)

  Em.on('q', 'bury', mo)
  Em.on('Backspace', 'scroll up', mo)
  Em.on(' ', 'scroll down', mo)

  Em.on('Enter', 'show commit', mo)
  Em.on('Tab', 'next commit', mo)
  Em.on('C-Tab', 'previous commit', mo)
  Em.on('=', 'show commit', mo)
  Em.on('e', 'show commit', mo)
  Em.on('g', 'refresh', mo)
  Em.on('l', 'refresh', mo)
  Em.on('L', 'full', mo)
  Em.on('n', 'next commit', mo)
  Em.on('o', 'show commit in other pane', mo)
  Em.on('p', 'previous commit', mo)
}

function initAnnotate
() {
  let mo, annBuf, decorInfoJoin

  function refresh
  (view, pos) {
    let buf, file

    function onStdout
    () {
    }

    function onStderr
    (str) {
      Mess.say(str)
    }

    function parse
    (commit, line, name, isTime) {
      if (line.startsWith(name + ' ')) {
        let text

        text = line.slice(name.length + 1)
        commit[name] = text
        if (isTime) {
          let date

          date = new Date(parseInt(commit[name]) * 1000)

          commit[name] = date
          commit[name + '-formatted'] = VcCommon.formatCommitDate(date)
        }
        return 1
      }
      return 0
    }

    buf = view.buf
    file = buf.vars('vc').file
    file || Mess.toss('file var missing')
    if (0) {
      Shell.run(Loc.make(file).dirname, 'git', [ 'annotate', '--line-porcelain', file ],
                { end: 1,
                  afterEndPoint: 1,
                  onStdout,
                  onStderr })
      buf.append('xx')
    }
    else
      Shell.runToString(Loc.make(file).dirname, 'git', [ 'annotate', '--line-porcelain', file ], 0, str => {
                                                                                                      let out, commits, rows, commit, previous

                                                                                                      out = ''
                                                                                                      commits = []
                                                                                                      rows = []
                                                                                                      commit = {} // in case other line accidentally comes before hash
                                                                                                      str.split(/\r?\n/).forEach(line => {
                                                                                                                                   let m

                                                                                                                                   m = line.match(/^([0-9a-f]{39,40})\s.*/)
                                                                                                                                   if (m) {
                                                                                                                                     let hash, clr

                                                                                                                                     hash = m[1]
                                                                                                                                     commit = commits.find(c => c.hash == hash)
                                                                                                                                     if (commit)
                                                                                                                                       return
                                                                                                                                     clr = clrs[commits.length % clrs.length]
                                                                                                                                     commit = { hash,
                                                                                                                                                clr,
                                                                                                                                                decorHash: Ed.makeDecor({ attr: { 'data-run': 'show',
                                                                                                                                                                                  'data-hash': hash } }),
                                                                                                                                                decorHashJoin: Ed.makeDecor({ attr: { style: 'visibility: hidden;',
                                                                                                                                                                                      'data-run': 'show',
                                                                                                                                                                                      'data-hash': hash } }),
                                                                                                                                                decorText: Ed.makeDecor({ line: 1,
                                                                                                                                                                          attr: { style: '--background-color: ' + clr + '; --z-index: var(--z-below-activeLine);',
                                                                                                                                                                                  class: 'bred-bg vc-bg' } }) }
                                                                                                                                     commits.push(commit)
                                                                                                                                     return
                                                                                                                                   }
                                                                                                                                   if (parse(commit, line, 'author'))
                                                                                                                                     return
                                                                                                                                   if (parse(commit, line, 'author-mail'))
                                                                                                                                     return
                                                                                                                                   if (parse(commit, line, 'author-time', 1))
                                                                                                                                     return
                                                                                                                                   if (parse(commit, line, 'author-tz'))
                                                                                                                                     return
                                                                                                                                   if (parse(commit, line, 'committer'))
                                                                                                                                     return
                                                                                                                                   if (parse(commit, line, 'committer-mail'))
                                                                                                                                     return
                                                                                                                                   if (parse(commit, line, 'committer-time', 1))
                                                                                                                                     return
                                                                                                                                   if (parse(commit, line, 'committer-tz'))
                                                                                                                                     return
                                                                                                                                   if (parse(commit, line, 'summary'))
                                                                                                                                     return
                                                                                                                                   if (line.startsWith('boundary')) {
                                                                                                                                     commit.boundary = 1
                                                                                                                                     return
                                                                                                                                   }
                                                                                                                                   if (parse(commit, line, 'previous'))
                                                                                                                                     return
                                                                                                                                   if (parse(commit, line, 'filename'))
                                                                                                                                     return
                                                                                                                                   if (line.length == 0)
                                                                                                                                     return
                                                                                                                                   if (line.startsWith('\t')) {
                                                                                                                                     let out1

                                                                                                                                     rows.push({ commit,
                                                                                                                                                 join: commit.hash == previous?.hash })

                                                                                                                                     previous = commit

                                                                                                                                     out1 = ((commit.hash?.slice(0, 8) || '').padStart(8, ' ')
                    + ' ' + (commit.author?.slice(0, 8) || '').padStart(8, ' ')
                    + ' ' + (commit['author-time-formatted'] || '').padStart(10, ' ')
                    + line // starts with tab
                    + '\n')
                                                                                                                                     out += out1
                                                                                                                                   }
                                                                                                                                 })
                                                                                                      buf.vars('VC Annotate').commits = commits
                                                                                                      buf.vars('VC Annotate').rows = rows
                                                                                                      buf.append(out, 1)
                                                                                                      if (pos)
                                                                                                        view.gotoLine(pos.lineNumber)
                                                                                                    })
  }

  function edit
  () {
    let p, file

    p = Pane.current()
    file = p.buf.vars('vc').file
    file || Mess.toss('file var missing')
    Pane.openFile(file, p.view?.pos?.lineNumber)
  }

  function lineCommit
  () {
    let p, row, rows, vars, index

    p = Pane.current()

    vars = p.view.buf?.vars('VC Annotate')
    rows = vars?.rows
    index = p.view?.pos?.row
    row = rows[index]
    if (row)
      return row.commit
    return 0
  }

  function show
  (u, we) {
    if (we?.e?.target?.dataset?.hash)
      showHash(we.e.target.dataset.hash)
    else {
      let hash

      hash = lineCommit()?.hash
      if (hash)
        showHash(hash)
      else
        Mess.say('Target/line missing hash')
    }
  }

  function enter
  () {
    let p, file

    p = Pane.current()
    file = p.buf.vars('vc').file
    file || Mess.toss('file var missing')
    Pane.openFile(file, p.view?.pos?.lineNumber)
  }

  function getRefHash
  (view, match, line) {
    let commit, rows, row, vars

    vars = view.buf?.vars('VC Annotate')
    rows = vars?.rows
    row = rows[line.number - 1]
    commit = row?.commit
    if (commit)
      return row.join ? commit.decorHashJoin : commit.decorHash
    return 0
  }

  function getRefInfo
  (view, match, line) {
    let commit, rows, row, vars

    vars = view.buf?.vars('VC Annotate')
    rows = vars?.rows
    row = rows[line.number - 1]
    commit = row?.commit
    if (commit)
      return row.join && decorInfoJoin
    return 0
  }

  function getRefText
  (view, match) {
    let commit, commits, vars

    vars = view.buf?.vars('VC Annotate')
    commits = vars?.commits
    commit = commits?.find(c => c.hash.startsWith(match[1]))
    if (commit)
      return commit.decorText
    return 0
  }

  decorInfoJoin = Ed.makeDecor({ attr: { style: 'visibility: hidden;' } })

  mo = Mode.add('VC Annotate', { viewInit: Ed.viewInit,
                                 viewCopy: Ed.viewCopy,
                                 initFns: Ed.initModeFns,
                                 parentsForEm: 'ed',
                                 decorators: [ { regex: /^[^\t]+(\t).*$/d,
                                                 decor: [ { attr: { 'style': '--background-color: var(--clr-fill);',
                                                                    'class': 'bred-bg' } } ] },
                                               // above is hack to remove bg clr from \t
                                               { regex: /^([^\s]+).*$/d,
                                                 decor: [ { ref: getRefText } ] },
                                               { regex: /^([^\s]+)\s+([^\t]+)\t.*$/d,
                                                 decor: [ { ref: getRefHash },
                                                          { ref: getRefInfo } ] } ] })

  Cmd.add('edit', () => edit(), mo)

  Cmd.add('enter', () => enter(), mo)

  Cmd.add('show', (u, we) => show(u, we), mo)

  Cmd.add('vc annotate', () => {
                           let p, pos, name

                           p = Pane.current()
                           p.buf.path || Mess.toss('buffer path missing')
                           name = 'Annotate: ' + p.buf.path
                           // A second run on the same file reuses the annotate
                           // buffer, the way `vc log` and `vc log one-line` do.
                           // The command used to declare its own `let buf`, which
                           // shadowed the module-level one this check reads, so
                           // `if (buf)` was always false and every run added
                           // another `Annotate: <path>` buffer while the one
                           // before it stayed in the list.
                           if (bufListed(annBuf) && (annBuf.name == name))
                             annBuf.dir = p.dir
                           else {
                             annBuf = Buf.add(name,
                                              'VC Annotate',
                                              Ed.divW(0, 0, { hideMl: 1 }),
                                              p.dir)
                             annBuf.icon = 'log'
                             //buf.addMode("view") // overrides n,p
                           }
                           annBuf.opts.set('core.lint.enabled', 0)
                           annBuf.opts.set('minimap.enabled', 0)
                           annBuf.opts.set('core.highlight.trailingWhitespace.enabled', 0)
                           //buf.opts.set('core.lang', 'git log')
                           annBuf.vars('vc').file = p.buf.path
                           pos = p.view.pos
                           p.setBuf(annBuf, {}, view => {
                                                  annBuf.clear()
                                                  refresh(view, pos)
                                                })
                         })

  // should use view mode but want n,p
  Em.on('q', 'bury', mo)
  Em.on('Backspace', 'scroll up', mo)
  Em.on(' ', 'scroll down', mo)

  Em.on('n', 'next line', mo)
  Em.on('p', 'previous line', mo)
  Em.on('e', 'edit', mo)
  Em.on('Enter', 'enter', mo)
  Em.on('=', 'show', mo)
}

function initClrs
() {
  let step

  step = Math.floor(256 / 20)
  clrs = []

  // Lightness Chroma Hue  https://css.land/lch/
  // Hue 0-256 goes from Redish to Blueish. Any higher and it wraps around to Redish again.
  for (let deg = 0; deg < 256; deg += step)
    clrs.push('lch(94% 30 ' + deg + 'deg)')
}

export
function init
() {
  let moB

  function add
  () {
    Scib.scib(buf => {
                buf.append('git checkout -b ')
              })
  }

  function main
  () {
    let view, range

    view = View.current()
    Ed.Backend.bufferStart()
    range = Ed.vfind(view,
                     '^. +main$',
                     0,
                     { regExp: 1 })
    range = range || Ed.vfind(view,
                              '^. +master$',
                              0,
                              { regExp: 1 })
    if (range)
      Ed.Backend.lineStart(view)
    else
      Mess.yell('Missing')
  }

  function star
  () {
    let view, range

    view = View.current()
    Ed.Backend.bufferStart()
    range = Ed.vfind(view,
                     '^\\*',
                     0,
                     { regExp: 1 })
    if (range)
      Ed.Backend.lineStart(view)
    else
      Mess.yell('Missing')
  }

  function sw
  () {
    let line

    line = View.current().line
    if (line.startsWith('*'))
      Cmd.run('parent')
    else if (line.trim().length == 0)
      Mess.say('Empty line')
    else {
      let br

      br = line.trim()
      if (br.startsWith('remotes/')) {
        let i

        br = br.slice('remotes/'.length)

        // will fail if remote name contains slash
        i = br.indexOf('/')
        if (i >= 0)
          br = br.slice(i + 1)
      }
      git('git switch ' + br)
    }
  }

  function update
  () {
    git('git fetch --all --tags --prune')
  }

  function branch
  () {
    git('git branch --all', 'branch')
  }

  function mainOrMaster
  () {
    Shell.runToString(View.current().dir,
                      'git',
                      [ 'branch', '--list', 'main' ],
                      0,
                      out => {
                        if (out.trim())
                          git('git switch main')
                        else
                          git('git switch master')
                      })
  }

  moB = Mode.add('branch', { viewInit: Ed.viewInit,
                             viewCopy: Ed.viewCopy,
                             initFns: Ed.initModeFns,
                             parentsForEm: 'ed' })

  Cmd.add('branch add', () => add(), moB)
  Cmd.add('branch main', () => main(), moB)
  Cmd.add('branch *', () => star(), moB)
  Cmd.add('branch switch', () => sw(), moB)
  Cmd.add('branch update', () => update(), moB)

  Em.on('+', 'branch add', moB)
  Em.on('*', 'branch *', moB)
  Em.on('g', 'vc branch', moB)
  Em.on('m', 'branch main', moB)
  Em.on('u', 'branch update', moB)
  Em.on('s', 'branch switch', moB)
  Em.on('Enter', 'branch switch', moB)

  initClrs()
  initAnnotate()
  initCommit()
  initLogOneLine(initLog())
  initEqual()
  initStash()
  initHub()
  initPrs()

  Cmd.add('vc branch', () => branch())
  Cmd.add('vc main', () => mainOrMaster())
  Cmd.add('vc pull', () => git('git-pull-with-name'))
  Cmd.add('vc push', () => git('push'))
  Cmd.add('vc reset', () => reset())
  Cmd.add('vc show', () => showHash())
  Cmd.add('vc stash', () => git('git stash --include-untracked'))
  Cmd.add('vc stash apply', () => git(Loc.appDir().join('bin/git-stash-apply'), 'stash apply'))
  Cmd.add('vc stash drop', () => git(Loc.appDir().join('bin/git-stash-drop')))
  Cmd.add('vc stash enumerate', () => git('git stash list', 'stash', [], 1))
  Cmd.add('vc stash pop', () => Shell.shell1('git-stash-pop', { end: 1 }))
  Cmd.add('vc status', () => Shell.shell1('git status', { end: 1 }))

  Em.on('C-x v a', 'vc stash apply')
  Em.on('C-x v b', 'vc branch')
  Em.on('C-x v c', 'vc commit')
  Em.on('C-x v d', 'vc stash drop')
  Em.on('C-x v e', 'vc stash enumerate')
  // f
  Em.on('C-x v g', 'vc annotate')
  Em.on('C-x v h', 'vc hub')
  Em.on('C-x v H', 'vc prs')
  Em.on('C-x v i', 'vc show')
  // j
  // k
  Em.on('C-x v L', 'vc log')
  Em.on('C-x v l', 'vc log one-line')
  Em.on('C-x v m', 'vc main')
  Em.on('C-x v o', 'vc stash pop')
  Em.on('C-x v p', 'vc push')
  // q
  Em.on('C-x v r', 'vc reset')
  Em.on('C-x v R', 'vc review')
  Em.on('C-x v s', 'vc log search one-line')
  Em.on('C-x v S', 'vc log search')
  // t
  Em.on('C-x v u', 'vc pull')
  Em.on('C-x v v', 'vc status')
  Em.on('C-x v w', 'vc stash')
  // x
  // y
  // z
  Em.on('C-x v =', 'vc equal')
}
