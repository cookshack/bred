import { d, log } from './main-log.mjs'
import { errMsg, makeErr } from './main-err.mjs'
import Fs from 'node:fs'
import Path from 'node:path'
import { spawn } from 'node:child_process'

let logName, logDirId, watchers

watchers = new Map()

function fileId
(path) {
  let st

  st = Fs.statSync(path, { throwIfNoEntry: false })
  if (st)
    return st.dev + ':' + st.ino
}

// Bred logs through IPC (or a redirected stdout), so if the log file lives in
// a watched dir every log line would trigger a refresh, which logs again.
// Ignore events for it.
export
function setLogFile
(path) {
  let file

  file = path ? Path.resolve(path) : undefined
  logName = file && Path.basename(file)
  // compare dirs by inode, so a symlinked path to the same dir still matches
  logDirId = file && fileId(Path.dirname(file))
}

// ASYNC: file system - read directory contents (blocking I/O)
export
function onGet
(e, ch, dir) {
  let proc, ents, groups, readyU, readyG, failed

  function stat
  (path) {
    let st

    try {
      st = Fs.lstatSync(path,
                        { throwIfNoEntry: false })
    }
    catch {
      // The reply is built inside the readdir callback that lists the
      // directory, so a throw here escapes `ok()` and no send ever happens:
      // the renderer's `Tron.cmd('dir.get')` waits for ever. `throwIfNoEntry`
      // suppresses only ENOENT -- a directory with read but no search
      // permission lists while lstat of each entry throws EACCES, and a name
      // whose joined path is past PATH_MAX throws ENAMETOOLONG -- so an entry
      // that cannot be stat-ed is answered with no stat, the way the link
      // branch below answers an unfollowable link as broken. `0`, not
      // `undefined`: the dir view calls `printMode(f.stat)`, which reads
      // `.mode` and would throw on an undefined stat.
      st = 0
    }
    if (st) {
      st.link = st.isSymbolicLink()
      if (st.link) {
        let stTarget

        try {
          st.target = Fs.readlinkSync(path)
          st.linkDest = Path.resolve(Path.dirname(path), st.target)
        }
        catch {
          st.target = '?'
        }
        // throwIfNoEntry suppresses ENOENT only. A link that resolves to a
        // cycle (a self-link is the simplest) makes statSync throw ELOOP, and
        // the throw must not escape this reply: it is built inside a readdir
        // callback, and nothing is sent when a callback throws, so the dir
        // listing would wait forever. An unfollowable link is broken.
        try {
          stTarget = Fs.statSync(path, { throwIfNoEntry: false })
        }
        catch {
          stTarget = 0
        }
        if (stTarget) {
          if (stTarget.isDirectory())
            st.linkDir = 1
        }
        else
          st.linkBroken = 1
      }
    }
    return st
  }

  function user
  (uid) {
    let ent

    ent = ents.find(entry => entry[2] == uid)
    return ent?.at(0)
  }

  function group
  (gid) {
    let g

    g = groups.find(g2 => g2[2] == gid)
    return g?.at(0)
  }

  function make
  (f) {
    let st

    st = stat(Path.join(dir, f))

    return { name: f,
             bak: f && f.endsWith('~'),
             group: group(st?.gid),
             hidden: f && f.startsWith('.'),
             user: user(st?.uid),
             stat: st }
  }

  function ok
  (data) {
    e.sender.send(ch, { data: data.map(make) })
  }

  // Spawning `getent` can fail (ENOENT, EACCES, EMFILE, ENOMEM), and `spawn`
  // reports that by emitting 'error' -- `proc.error` is not a thing, so the
  // guard this replaces could never fire while the missing listener left the
  // emit uncaught. Answer once, and only once, whichever way it fails: the
  // reply is built after both runs, so a failure that sends nothing leaves
  // `Tron.cmd('dir.get')` waiting for ever.
  function fail
  (msg) {
    if (failed)
      return
    failed = 1
    e.sender.send(ch, errMsg(msg))
  }

  function ready
  () {
    if (failed)
      return
    if (readyU && readyG) {
      ents = ents.split(/\r?\n/)
      ents = ents.map(ent => ent.split(':'))
      0 && ents.forEach(entry => d(entry.join()))

      groups = groups.split(/\r?\n/)
      groups = groups.map(ent => ent.split(':'))
      0 && groups.forEach(entry => d(entry.join()))

      Fs.readdir(dir, {}, (err, data) => {
                            if (err)
                              if (err.code == 'ENOTDIR') {
                                dir = Path.dirname(dir)
                                Fs.readdir(dir, {}, (err2, data2) => {
                                                      if (err2)
                                                        e.sender.send(ch, { err: err2 })
                                                      else
                                                        ok(data2)
                                                    })
                              }
                              else
                                e.sender.send(ch, { err })

                            else
                              ok(data)
                          })
    }
  }

  ////

  ents = ''
  groups = ''

  proc = spawn('getent', [ 'passwd' ], { encoding: 'utf-8' })
  proc.on('error', err => fail('getent failed: ' + (err.message || err)))
  proc.stdout.on('data', data => {
                           ents += data
                         })
  proc.on('close', code => {
                     if (code)
                       fail('getent failed: ' + code)
                     else {
                       readyU = 1
                       ready()
                     }
                   })

  proc = spawn('getent', [ 'group' ], { encoding: 'utf-8' })
  proc.on('error', err => fail('getent group failed: ' + (err.message || err)))
  proc.stdout.on('data', data => {
                           groups += data
                         })
  proc.on('close', code => {
                     if (code)
                       fail('getent group failed: ' + code)
                     else {
                       readyG = 1
                       ready()
                     }
                   })
}

// ASYNC: file system - create directory
export
function onMake
(e, ch, dir) {
  // mode will be 0777 (drwxrwxrwx)
  Fs.mkdir(dir, { recursive: true }, err => {
                                       if (err)
                                         e.sender.send(ch, { err })
                                       else
                                         e.sender.send(ch, {})
                                     })
}

// ASYNC: file system - remove directory
export
function onRm
(e, ch, onArgs) {
  let [ path, spec ] = onArgs

  if (path == '/')
    e.sender.send(ch, errMsg('Cowardly refusing to rm /'))
  else if (path.startsWith('/'))
    if (spec?.recurse)
      Fs.rm(path, { recursive: true }, err => {
                                         if (err) {
                                           e.sender.send(ch, makeErr(err))
                                           return
                                         }
                                         e.sender.send(ch, {})
                                       })
    else
      Fs.rmdir(path, err => {
                       if (err) {
                         e.sender.send(ch, makeErr(err))
                         return
                       }
                       e.sender.send(ch, {})
                     })
  else
    e.sender.send(ch, errMsg('Path must be absolute'))
}

// ASYNC: file system - watch directory for changes
export
function onWatch
(e, ch, onArgs) {
  let [ path ] = onArgs
  let watcher

  function handle
  (type, name) {
    try {
      //d('--- handle ---')
      //d('type: ' + type)
      //d('name: ' + name)
      // Some events (eg the watched dir going away) have no filename; treat
      // them as a plain change rather than throwing and closing the watcher.
      name = name ? String(name) : ''
      if ((name == logName)
          && (fileId(path) == logDirId))
        return
      e.sender.send(ch,
                    { type,
                      bak: name.endsWith('~'),
                      hidden: Path.basename(name).startsWith('.'),
                      name })
    }
    catch (err) {
      err.message.includes('Object has been destroyed')
        || log(err.message)
      watcher.close()
      watchers.delete(ch)
    }
  }

  if (path.startsWith('/')) {
    watcher = Fs.watch(path, { recursive: false }, handle)
    watchers.set(ch, watcher)
  }
  else
    e.sender.send(ch, errMsg('Path must be absolute'))
}

// The renderer's `Tron.on` off removes only its IPC listener, so without this
// the `Fs.watch` lived on: one inotify watch per directory ever opened, and a
// channel it kept sending changes to after the buffer that asked for them was
// gone. `Tron.on` has no way to reach main, so the buffer says which channel it
// stopped listening to.
export
function onUnwatch
(e, ch, onArgs) {
  let watcher

  watcher = watchers.get(onArgs[0])
  if (watcher) {
    watcher.close()
    watchers.delete(onArgs[0])
  }
  e.sender.send(ch, {})
}
