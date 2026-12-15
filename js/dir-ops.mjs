import { div, divCl, span } from './dom.mjs'
import * as Browse from './browse.mjs'
import * as Cmd from './cmd.mjs'
import * as DirCommon from './dir-common.mjs'
import * as Ed from './ed.mjs'
import * as Em from './Em.mjs'
import * as Ext from './ext.mjs'
import * as Hist from './hist.mjs'
import * as Loc from './loc.mjs'
import * as Mess from './mess.mjs'
import * as Pane from './Pane.mjs'
import * as Prompt from './prompt.mjs'
import * as Scib from './scib.mjs'
import * as Shell from './shell.mjs'
import * as Tron from './tron.mjs'
import * as U from './common-util.mjs'

// A dir entry's dataset.path is a literal file name, not a URL. Escape each
// segment so a name holding `%`, `#` or `?` is not decoded or split as URL
// syntax when the path is handed to shell.open or a webview.
function fileUrl
(path) {
  return 'file://' + path.split('/').map(encodeURIComponent).join('/')
}

function placeholder
(p, from) {
  let dir

  dir = DirCommon.nextDir(p)
  if (dir && from)
    return Loc.make(dir).join(Loc.make(from).filename)
  return dir
}

// Resolve the full destination path. A trailing / means into that existing dir.
function resolveDest
(from, to, dir, cb) { // (err, target)
  to = DirCommon.abs(to, dir)
  if (to.endsWith('/'))
    Tron.cmd('file.stat', to, (err, data) => {
                                if (err)
                                  cb('Destination must be an existing dir: ' + to)
                                else if (U.modeIsDir(data.data.mode) == 0)
                                  cb('Destination must be a dir: ' + to)
                                else
                                  cb(0, Loc.make(to).join(DirCommon.baseName(from)))
                              })
  else
    cb(0, to)
}

function chmodMarked
(dir, marked) {
  let hist, list

  hist = Hist.ensure('dir.chmod')
  list = DirCommon.under(dir, marked)

  Prompt.ask({ text: 'Update mode of these files',
               hist,
               nest: 1,
               // Rebuilt per view: the prompt has a view in each of the dir
               // buf's, and one list of nodes cannot be in two panes.
               under: () => divCl('float-files', DirCommon.under(dir, marked).divs) },
             mode => {
               hist.add(mode)
               list.paths.forEach(item => {
                                    let absPath

                                    absPath = Loc.make(dir).join(item.name)
                                    Tron.cmd('file.chmod', [ mode, absPath ], err => {
                                                                                if (err)
                                                                                  Mess.yell('file.chmod: ' + err.message)
                                                                              })
                                  })
             })
}

export
function chmod
(u, we) {
  let p, el, path, marked, hist

  hist = Hist.ensure('dir.chmod')
  p = Pane.current()

  marked = p.buf.vars('dir')?.marked
  if (marked?.length) {
    chmodMarked(Loc.make(p.dir).ensureSlash(), marked)
    return
  }

  // A click on a row's mode cell names that row; `DirCommon.current` is only
  // the fallback for the command prompt and keys, where there is no target.
  el = we?.e?.target?.closest?.('.dir-mode') || DirCommon.current(p)
  if (el && el.dataset.path)
    path = el.dataset.name ?? el.dataset.path
  else {
    Mess.say('Move to a file first')
    return
  }

  Prompt.ask({ text: 'Update mode of ' + path,
               hist,
               nest: 1 },
             mode => {
               let absPath

               absPath = Loc.make(p.dir).join(path)
               hist.add(mode)
               Tron.cmd('file.chmod', [ mode, absPath ], err => {
                                                           if (err)
                                                             Mess.yell('file.chmod: ' + err.message)
                                                           else
                                                             Mess.say('Mode changed')
                                                         })
             })
}

export
function link
() {
  let p, el, target, hist

  function run
  (from, dir) {
    let absTarget

    hist.add(from)
    absTarget = DirCommon.abs(target, dir)
    from = DirCommon.expandTilde(from)
    Tron.cmd('file.ln', [ absTarget, from ], err => {
                                               // The reject path passes `(err)` and no payload
                                               // (js/tron.mjs), so the failure is reported here
                                               // rather than reaching the say below as if the
                                               // link had been made.
                                               if (err) {
                                                 Mess.yell('file.ln: ' + err.message)
                                                 return
                                               }
                                               // The outcome already reaches the user through the
                                               // echo and the message log as a `say`. These two
                                               // lines logged the same link again with its
                                               // absolute paths and the cwd, so the Messages view
                                               // gained a debug cluster on every ordinary link.
                                               Mess.say(from + ' ⮜⮞ ' + target)
                                             })
  }

  p = Pane.current()
  hist = p.buf.vars('dir').hist
  if (DirCommon.getMarked(p.buf).length) {
    Mess.yell('Clear marks first')
    return
  }

  el = DirCommon.current(p)
  if (el && el.dataset.path)
    target = el.dataset.name ?? el.dataset.path
  else {
    Mess.say('Move to a file first')
    return
  }

  Prompt.ask({ text: 'Link from:',
               hist,
               nest: 1 },
             name => run(name, p.dir))
}

function equal
() {
  let p, el, marked, one, two

  function finish
  (b) {
    b.mode = 'patch'
    b.opts.set('core.lint.enabled', 0)
    b.addMode('equal')
    b.addMode('view')
  }

  function run
  () {
    // Patch mode waits for the diff to finish: see git() in vc.mjs.
    Shell.spawn1('diff',
                 [ '-u', one, two ],
                 { end: 1,
                   afterEndPoint: 1,
                   onClose: finish },
                 b => b.addMode('view'))
  }

  function create
  () {
    Mess.yell('File must exist')
  }

  function open
  (path) {
    two = path
    run()
  }

  p = Pane.current()

  marked = DirCommon.getMarked(p.buf)
  if (marked.length) {
    if (marked.length == 2) {
      one = Loc.make(p.dir).join(marked.at(0).name)
      two = Loc.make(p.dir).join(marked.at(1).name)
      run()
      return
    }
    else if (marked.length > 2) {
      Mess.say('Too many marked files')
      return
    }
    one = Loc.make(p.dir).join(marked.at(0).name)
  }
  el = DirCommon.current(p)
  if (el && el.dataset.path) {
    let dir

    dir = el.dataset.type == 'd'
    if (dir) {
      Mess.say("That's a directory")
      return
    }
    one = one || el.dataset.path
    Prompt.file({ create, open })
  }
  else
    Mess.say('Move to a file first')
}

function showInFolder
() {
  let el

  el = DirCommon.current()
  if (el && el.dataset.path)
    Tron.cmd('shell.show', [ 'file://' + el.dataset.path ], err => {
                                                              if (err) {
                                                                Mess.yell('shell.show: ' + err.message)
                                                                return
                                                              }
                                                            })
  else
    Mess.say('Move to a file first')
}

function other
() {
  let el

  el = DirCommon.current()
  if (el && el.dataset.path)
    Pane.nextOrSplit().open(el.dataset.path)
  else
    Mess.say('Move to a file first')
}

function extern
() {
  let el

  el = DirCommon.current()
  if (el && el.dataset.path)
    Tron.cmd('shell.open', [ fileUrl(el.dataset.path) ], err => err && Mess.yell('shell.open: ' + err.message))
  else
    Mess.say('Move to a file first')
}

function browse
() {
  let el

  el = DirCommon.current()
  if (el && el.dataset.path)
    Browse.browse(fileUrl(el.dataset.path))
  else
    Mess.say('Move to a file first')
}

function scof
() {
  let el

  el = DirCommon.current()
  if (el && el.dataset.path)
    Scib.scib(buf => {
                buf.append(' ' + el.dataset.path)
                // Move the point before the path in the prompt's own views. The
                // prompt's editor is made asynchronously, so onReady arrives
                // after the user could have moved on, and `View.current()` would
                // then name a view that is not the prompt's.
                buf.views.forEach(v => v.ed && v.bufStart())
              })
  else
    Mess.say('Move to a file first')
}

function touch
() {
  let p, marked, files, dir

  p = Pane.current()
  marked = DirCommon.getMarked(p.buf)
  dir = Loc.make(p.dir).ensureSlash()
  if (marked.length)
    files = marked.map(m => Loc.make(dir).join(m.name))
  else {
    let el

    el = DirCommon.current(p)
    if (el && el.dataset.path)
      files = [ el.dataset.path ]
    else {
      Mess.say('Move to a file first')
      return
    }
  }
  Tron.cmd('file.touch', files, err => {
                                  if (err) {
                                    Mess.yell('Error touching: ' + err.message)
                                    return
                                  }
                                  if (files.length > 1)
                                    Mess.say('Touched files')
                                  else
                                    Mess.say('Touched file ' + files[0])
                                })
}

export
function copy
() {
  let p, marked, hist

  function cpMarked
  (dir, ph) {
    let list

    list = DirCommon.under(dir, marked)
    Prompt.ask({ text: 'Copy these files to',
                 hist,
                 nest: 1,
                 placeholder: ph,
                 // Rebuilt per view: the prompt has a view in each of the dir
                 // buf's, and one list of nodes cannot be in two panes.
                 under: () => divCl('float-files', DirCommon.under(dir, marked).divs) },
               dest => {
                 let absDest

                 hist.add(dest)

                 absDest = DirCommon.abs(dest, dir)
                 Tron.cmd('file.cp', [ list.paths.map(lp => lp.path), absDest ], err => {
                                                                                   if (err) {
                                                                                     Mess.yell('file.cp: ' + err.message)
                                                                                     return
                                                                                   }
                                                                                 })
               })
  }

  function run
  (from, to, dir) {

    function ok
    (target) {
      hist.add(target)
      Tron.cmd('file.cp', [ from, target ], err => {
                                              if (err) {
                                                Mess.yell('file.cp: ' + err.message)
                                                return
                                              }
                                              Mess.say(from + ' ⧉⮞ ' + target)
                                            })
    }

    function confirm
    (target) {
      // A yes/no with nothing to show under the line nests in the pane, the
      // rule the single-entry prompts above and Delete follow: the question is
      // about the entry you picked from the listing, and a float replaced that
      // listing with the question.
      Prompt.yn('File exists. Overwrite?',
                { icon: 'warning', nest: 1 },
                yes => yes && ok(target))
    }

    from = DirCommon.abs(from, dir)
    resolveDest(from, to, dir, (fail, target) => {
                                 if (fail) {
                                   Mess.yell(fail)
                                   return
                                 }
                                 Tron.cmd('file.stat', target, (err, data) => {
                                                                 if (err)
                                                                   if (err.code == 'ENOENT')
                                                                   // new dest
                                                                     ok(target)
                                                                   else
                                                                     Mess.toss('file.stat: ' + err.message)
                                                                 else if (U.modeIsDir(data.data.mode) == 0)
                                                                 // dest is a file
                                                                   confirm(target)
                                                                 else
                                                                   Mess.yell('Destination dir exists: ' + target)
                                                               })
                               })
  }

  p = Pane.current()
  hist = p.buf.vars('dir').hist

  marked = DirCommon.getMarked(p.buf)
  if (marked.length) {
    cpMarked(Loc.make(p.dir).ensureSlash(), placeholder(p))
    return
  }
  else {
    let el, file

    el = DirCommon.current()
    if (el && el.dataset.path)
      file = el.dataset.path
    else {
      Mess.say('Move to a file first')
      return
    }

    Prompt.ask({ text: 'Copy to:',
                 placeholder: placeholder(p, file),
                 hist,
                 nest: 1 },
               name => run(file, name, p.dir))
  }
}

export
function rename
() {
  let p, marked, hist

  function renameMarked
  (dir, ph) {
    let list

    list = DirCommon.under(dir, marked)
    Prompt.ask({ text: 'Move these files to',
                 hist,
                 nest: 1,
                 placeholder: ph,
                 // Rebuilt per view, for the reason the marked Copy is.
                 under: () => divCl('float-files', DirCommon.under(dir, marked).divs) },
               dest => {
                 let absDest

                 hist.add(dest)

                 absDest = DirCommon.abs(dest, dir)
                 Tron.cmd('file.mv', [ list.paths.map(lp => lp.path), absDest ], err => {
                                                                                   if (err) {
                                                                                     Mess.yell('file.mv: ' + err.message)
                                                                                     return
                                                                                   }
                                                                                 })
               })
  }

  function run
  (from, to, dir) {

    function mv
    (target, overwrite) {
      let args

      hist.add(target)
      args = overwrite ? [ from, target, { overwrite: 1 } ] : [ from, target ]
      Tron.cmd('file.mv', args, err => {
                                  if (err) {
                                    Mess.yell('file.mv: ' + err.message)
                                    return
                                  }
                                  Mess.say(from + ' ⮞ ' + target)
                                })
    }

    function confirm
    (target) {
      Prompt.yn('File exists. Overwrite?',
                { icon: 'warning', nest: 1 },
                yes => yes && mv(target, 1))
    }

    from = DirCommon.abs(from, dir)
    resolveDest(from, to, dir, (fail, target) => {
                                 if (fail) {
                                   Mess.yell(fail)
                                   return
                                 }
                                 Tron.cmd('file.stat', target, (err, data) => {
                                                                 if (err)
                                                                   if (err.code == 'ENOENT')
                                                                   // new dest
                                                                     mv(target)
                                                                   else
                                                                     Mess.toss('file.stat: ' + err.message)
                                                                 else if (U.modeIsDir(data.data.mode) == 0)
                                                                 // dest is a file
                                                                   confirm(target)
                                                                 else
                                                                   Mess.yell('Destination dir exists: ' + target)
                                                               })
                               })
  }

  p = Pane.current()
  hist = p.buf.vars('dir').hist
  marked = DirCommon.getMarked(p.buf)
  if (marked.length) {
    renameMarked(Loc.make(p.dir).ensureSlash(), placeholder(p))
    return
  }
  else {
    let el, file

    el = DirCommon.current()
    if (el && el.dataset.path)
      file = el.dataset.path
    else {
      Mess.say('Move to a file first')
      return
    }

    Prompt.ask({ text: 'Rename to:',
                 placeholder: placeholder(p, file),
                 hist,
                 nest: 1 },
               name => run(file, name, p.dir))
  }
}

export
function del
() {
  let p, el, marked

  p = Pane.current()

  marked = DirCommon.getMarked(p.buf)
  if (marked.length) {
    delMarked(Loc.make(p.dir).ensureSlash(), marked)
    return
  }
  el = DirCommon.current(p)
  if (el && el.dataset.path) {
    let msg, dir

    dir = el.dataset.type == 'd'
    msg = div([ 'Delete ' + (dir ? 'dir' : 'file') + ' ',
                span(el.dataset.path, 'bold'), '?' ])
    // Nothing to show under the line, so this nests like Make Dir and Chmod:
    // deleting one entry must not hide the listing you picked it from.
    Prompt.yn(msg, { icon: 'trash', nest: 1 }, yes =>
      yes && Tron.cmd(dir ? 'dir.rm' : 'file.rm', [ el.dataset.path ], err => {
                                                                         if (err) {
                                                                           if (err.code == 'ENOTEMPTY') {
                                                                             msg = div([ 'RECURSIVELY delete ', span(el.dataset.path, 'bold'), '?' ])
                                                                             Prompt.yn(msg, { icon: 'trash', nest: 1 }, yes2 => {
                                                                                                                          yes2 && Tron.cmd('dir.rm', [ el.dataset.path, { recurse: 1 } ], err2 => {
                                                                                                                                                                                            if (err2) {
                                                                                                                                                                                              Mess.yell('Error deleting: ' + err2.message)
                                                                                                                                                                                              return
                                                                                                                                                                                            }
                                                                                                                                                                                            Mess.say('Deleted dir ' + el.dataset.path)
                                                                                                                                                                                          })
                                                                                                                        })
                                                                             return
                                                                           }
                                                                           else
                                                                             Mess.yell('Error deleting: ' + err.message)
                                                                           return
                                                                         }
                                                                         Mess.say('Deleted ' + (dir ? 'dir' : 'file') + ' ' + el.dataset.path)
                                                                       }))
  }
  else
    Mess.say('Move to a file first')
}

function delMarked
(dir, marked) {
  let list, nonEmpty, pending

  function finish
  (item, err, recurse) {
    if (err) {
      if (item.isDir && (err.code == 'ENOTEMPTY') && (recurse == undefined))
        nonEmpty.push(item)
      else
        Mess.yell('Error deleting: ' + err.message)
      return
    }
    marked.rm(item.name)
  }

  function rm
  (item, recurse) {
    Tron.cmd(item.isDir ? 'dir.rm' : 'file.rm',
             recurse ? [ item.path, { recurse: 1 } ] : [ item.path ],
             err => {
               finish(item, err, recurse)
               pending--
               if (pending == 0)
                 askRecurse()
             })
  }

  function askRecurse
  () {
    let dirs

    if (nonEmpty.length == 0)
      return
    dirs = nonEmpty
    nonEmpty = []
    Prompt.yn('RECURSIVELY delete these dirs?',
              { icon: 'trash',
                nest: 1,
                under: () => divCl('float-files',
                                   dirs.map(item => [ divCl('float-f-name', item.name),
                                                      div(item.path) ])) },
              yes => {
                if (yes) {
                  pending = dirs.length
                  dirs.forEach(item => rm(item, 1))
                }
              })
  }

  list = DirCommon.under(dir, marked)
  nonEmpty = []
  Prompt.yn('Delete these?',
            { icon: 'trash',
              nest: 1,
              under: () => divCl('float-files', DirCommon.under(dir, marked).divs) },
            yes => {
              if (yes) {
                pending = list.paths.length
                list.paths.forEach(item => rm(item))
              }
            })
}

function edit
() {
  let el

  el = DirCommon.current()
  if (el && el.dataset.path)
    Pane.open(el.dataset.path)
  else
    Mess.say('Move to a file first')
}

function editIfSupported
() {
  let el

  el = DirCommon.current()
  if (el && el.dataset.path) {
    if (el.dataset.type == 'd') {
      Pane.open(el.dataset.path)
      return
    }
    if (el.dataset.path.includes('.')) {
      let ext, mtype

      ext = el.dataset.path.slice(el.dataset.path.lastIndexOf('.') + 1)
      mtype = Ed.mtypeFromExt(ext)
      if (mtype && Ed.supports(mtype)) {
        Pane.open(el.dataset.path)
        return
      }
    }
    Tron.cmd('shell.open', [ fileUrl(el.dataset.path) ], err => {
                                                           if (err) {
                                                             Mess.yell('shell.open: ' + err.message)
                                                             return
                                                           }
                                                         })
  }
  else
    Mess.say('Move to a file first')
}

function view
() {
  let el

  el = DirCommon.current()
  if (el && el.dataset.path) {
    if (el.dataset.type == 'd') {
      Pane.open(el.dataset.path)
      return
    }
    if (el.dataset.path.includes('.')) {
      let ext, mtype

      ext = el.dataset.path.slice(el.dataset.path.lastIndexOf('.') + 1)
      mtype = Ed.mtypeFromExt(ext)
      if (mtype) {
        let rich

        rich = Ext.get('rich')
        if (rich && rich.supports(mtype)) {
          rich.open(el.dataset.path)
          return
        }
      }
      if (mtype && Ed.supports(mtype)) {
        Pane.open(el.dataset.path)
        return
      }
    }
    Tron.cmd('shell.open', [ fileUrl(el.dataset.path) ], err => {
                                                           if (err) {
                                                             Mess.yell('shell.open: ' + err.message)
                                                             return
                                                           }
                                                         })
  }
  else
    Mess.say('Move to a file first')
}

export
function init
(m) {
  Cmd.add('chmod', chmod, m)
  Cmd.add('copy file', copy, m)
  Cmd.add('delete', del, m)
  Cmd.add('edit if supported', editIfSupported, m)
  Cmd.add('edit', edit, m)
  Cmd.add('equal', equal, m)
  Cmd.add('link', link, m)
  Cmd.add('open in external web browser', () => extern(), m)
  Cmd.add('open in other pane', other, m)
  Cmd.add('open in web browser', () => browse(), m)
  Cmd.add('rename', rename, m)
  Cmd.add('shell command on file', () => scof(), m)
  Cmd.add('show in folder', showInFolder, m)
  Cmd.add('touch', touch, m)
  Cmd.add('view', () => view(), m)
  Em.on('Enter', 'select', 'Dir')
  Em.on('!', 'shell command on file', 'Dir')
  Em.on('=', 'equal', 'Dir')
  Em.on('+', 'make dir', 'Dir')
  Em.on('c', 'copy file', 'Dir')
  Em.on('d', 'delete', 'Dir')
  Em.on('D', 'delete', 'Dir')
  Em.on('E', 'edit if supported', 'Dir')
  Em.on('e', 'edit', 'Dir')
  Em.on('f', 'show in folder', 'Dir')
  Em.on('l', 'link', 'Dir')
  Em.on('M', 'chmod', 'Dir')
  Em.on('o', 'open in other pane', 'Dir')
  Em.on('r', 'rename', 'Dir')
  Em.on('T', 'touch', 'Dir')
  Em.on('W', 'open in external web browser', 'Dir')
  Em.on('v', 'view', 'Dir')
  Em.on('w', 'open in web browser', 'Dir')
}
