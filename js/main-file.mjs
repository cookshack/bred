import { log } from './main-log.mjs'
import { errMsg, makeErr } from './main-err.mjs'
import Fs from 'node:fs'
import FsP from 'node:fs/promises'
import Os from 'node:os'
import Path from 'node:path'
import Zlib from 'node:zlib'

import * as Diff from '../lib/diff.js'
import * as U from './common-util.mjs'

// The live watches, by the channel their changes are sent on: `file.watch`
// answers with that channel and the renderer subscribes to it. Kept so
// `file.unwatch` can find the `Fs.watch` again -- without it the watch outlived
// the buffer that asked for it, and main held one inotify watch per file ever
// opened, sending on a channel the renderer no longer listened to.
let watchers

watchers = new Map()

function decompress
(data, path) {
  if (compressed(path))
    return Zlib.gunzipSync(data)
  return data
}

// Whether `onGet`'s compressed branch is the right read for a path. It asks
// `U.compressedExt`, the same list the renderer strips to find a compressed
// file's real suffix, so a name the read gunzips is one `modeFor` and
// `open.mjs` also see through: `.tgz` was named here while that list held only
// '.gz', so a `.md.tgz` was decompressed on read and then routed as suffix `tgz`
// -- no language, so text -- and the archive went to the shell. One list, one
// answer.
function compressed
(path) {
  return Boolean(U.compressedExt(path))
}

function cpMany
(e, ch, from, to) {
  for (let file of from) {
    if (file.startsWith('/'))
      continue
    e.sender.send(ch, errMsg('Paths must be absolute: ' + file))
    return
  }
  for (let file of from) {
    let path

    path = Path.join(to, Path.basename(file))
    if (Fs.statSync(path, { throwIfNoEntry: false })) {
      e.sender.send(ch, errMsg('File exists: ' + path, { exists: 1 }))
      return
    }
  }
  for (let file of from)
    Fs.cpSync(file, // from
              Path.join(to, Path.basename(file)), // to
              { recursive: true })
  e.sender.send(ch, {})
  return
}

// ASYNC: file system - copy file(s)
export
function onCp
(e, ch, onArgs) {
  let [ from, to ] = onArgs

  if (Array.isArray(from)) {
    if (to.startsWith('/')) {
      let st

      st = Fs.statSync(to, { throwIfNoEntry: false })
      if (st)
        if (st.isDirectory())
          cpMany(e, ch, from, to)
        else
          e.sender.send(ch, errMsg('Destination must be a dir'))
      else
        e.sender.send(ch, errMsg('Destination must exist', { missing: 1 }))
    }
    else
      e.sender.send(ch, errMsg('Destination path must be absolute'))
    return
  }

  if (from.startsWith('/') && to.startsWith('/')) {
    Fs.cp(from, to, { recursive: true }, err => {
                                           if (err)
                                             e.sender.send(ch, makeErr(err))
                                           else
                                             e.sender.send(ch, {})
                                         })
    return
  }
  e.sender.send(ch, errMsg('Paths must be absolute'))
}

// ASYNC: file system - check if file exists
export
function onExists
(e, ch, onArgs) {
  let path

  path = onArgs
  e.sender.send(ch, { exists: Fs.existsSync(path) })
}

// The reply to a read is built after it finishes, and both calls that build it
// can fail on a path that moved under the read: `realpathSync` throws ENOENT for
// a file removed between the read and the reply (a rotated log, a temp file
// renamed off), and `statSync` throws anything its throwIfNoEntry flag does not
// cover (an unreadable parent). A throw out of a read callback sends nothing at
// all, and the renderer's `Tron.cmd('file.get')` settles only on a reply -- so
// the caller waits forever (the welcome page stays on Loading... forever, a
// buffer never opens) with an uncaught exception in main as the only trace.
function replyRead
(e, ch, path, content) {
  let realpath, stat

  try {
    stat = Fs.statSync(path, { throwIfNoEntry: false })
    realpath = Fs.realpathSync(path)
  }
  catch (err) {
    e.sender.send(ch, makeErr(err))
    return
  }
  e.sender.send(ch, { data: content,
                      stat,
                      realpath })
}

// ASYNC: file system - read file (blocking I/O)
export
function onGet
(e, ch, onArgs) {
  let [ path, raw ] = onArgs

  path = U.stripFilePrefix(path)

  // Every failure below answers with `makeErr`, not the raw Error: the payload
  // crosses the bridge by structured clone, which keeps an Error's message,
  // stack and name and drops the rest, so `code` only arrives in a plain object
  // (test/main-file.mjs's `acrossIpc` states the rule). js/recent.mjs reads a
  // missing recents store by `err.code == 'ENOENT'`, and the raw reply left that
  // branch unable to fire while test/recent.mjs passed on a payload the bridge
  // never sends.

  // `raw` is the hex view's read: it draws one column per byte, so it needs the
  // bytes on disk -- the ones that are not UTF-8 included -- and for a
  // compressed file it wants the compressed bytes, because those are what it
  // draws. The branch below must not read as utf8: that turned every byte in
  // 0x80..0xff into U+FFFD, so the view showed the wrong bytes and saving it
  // wrote them back over the file.
  if (raw) {
    Fs.readFile(path, (err, data) => {
                        if (err)
                          e.sender.send(ch, makeErr(err))
                        else
                          replyRead(e, ch, path, data)
                      })
    return
  }
  if (compressed(path)) {
    Fs.readFile(path, (err, data) => {
                        let text

                        if (err) {
                          e.sender.send(ch, makeErr(err))
                          return
                        }
                        // decompress throws for a truncated archive, which is the
                        // same "the read is over, so answer" case as the
                        // realpath above.
                        try {
                          text = decompress(data, path).toString('utf8')
                        }
                        catch (err2) {
                          e.sender.send(ch, makeErr(err2))
                          return
                        }
                        replyRead(e, ch, path, text)
                      })
    return
  }

  Fs.readFile(path, 'utf8', (err, data) => {
                              if (err)
                                e.sender.send(ch, makeErr(err))
                              else
                                replyRead(e, ch, path, data)
                            })
}

// ASYNC: file system - create symbolic link
export
function onLn
(e, ch, onArgs) {
  let cwd, dir, absFrom, dbg, targetFile, fromFile
  let from, target

  function link
  (chdir) {
    if (Fs.statSync(from, { throwIfNoEntry: false })) {
      e.sender.send(ch, errMsg('File exists: ' + from))
      return
    }
    dbg('Fs.symlink: ' + target + ' <- ' + from)
    Fs.symlink(target,
               from,
               err => {
                 try {
                   let ret

                   ret = { ...(err ? makeErr(err) : {}),
                           cwd: process.cwd(),
                           from,
                           target,
                           absFrom: Path.join(cwd, from),
                           absTarget: Path.join(cwd, target) }
                   e.sender.send(ch, ret)
                 }
                 finally {
                   if (chdir)
                     process.chdir(chdir)
                 }
               })
  }

  // args
  //
  // ln -s target from
  //
  // the file pointed to by the symlink.
  // absolute.
  target = onArgs[0]
  // the symlink (a file that contains the target pathname).
  // absolute, or relative to target dirname
  // if ends in / takes filename of target.
  // same if basename is '..'.
  from = onArgs[1]

  dbg = () => {}
  //dbg = d
  dbg('from: ' + from)
  dbg('target: ' + target)

  // check target
  //

  if (target.startsWith('/')) {
    // ok
  }
  else {
    e.sender.send(ch, errMsg('Target path must be absolute'))
    return
  }

  // check from
  //

  fromFile = Path.basename(from)
  dbg('fromFile: ' + fromFile)

  if (fromFile == '.') {
    e.sender.send(ch, errMsg('Link to self'))
    return
  }

  targetFile = Path.basename(target)
  dbg('targetFile: ' + targetFile)

  // .. ⎘ t becomes ../t ⎘ t
  if (fromFile == '..')
    from += '/'
  // x/ ⎘ t becomes x/t ⎘ t
  if (from.endsWith('/'))
    from = Path.join(from, targetFile)

  // store the current dir (for logging and may chdir)
  //

  cwd = process.cwd()

  // absolute from
  //

  if (from.startsWith('/')) {
    link()
    return
  }

  // relative from, need to change dir
  //

  if (from.startsWith('./')
      || from.startsWith('../')) {
    // safe
  }
  else
    from = './' + from

  // change into the link dir
  dbg('from: ' + from)
  absFrom = Path.join(Path.dirname(target), from)
  dbg('absFrom: ' + absFrom)
  dir = Path.dirname(absFrom)
  dbg('dir: ' + dir)
  process.chdir(dir)
  dbg('temp cwd: ' + process.cwd())

  // make from just the file name (this is simplest)
  from = Path.basename(absFrom)
  dbg('new from: ' + from)

  // get the target path relative to the link dir (kind of the inverse of arg 'from')
  target = Path.relative(dir, target)
  dbg('new target: ' + target)
  //target = './' + Path.basename(target)

  // create link, passing flag to revert dir
  link(cwd)
}

// ASYNC: file system - apply edits to file
export
function onModify
(e, ch, onArgs) {
  let [ path, edits ] = onArgs

  path = U.stripFilePrefix(path)

  if (Array.isArray(edits))
    if (edits.length) {
    }
    else {
      e.sender.send(ch, errMsg('Error: argument edits is empty'))
      return
    }
  else {
    e.sender.send(ch, errMsg('Error: argument edits must be an array'))
    return
  }

  if (path.startsWith('/'))
    Fs.readFile(path, 'utf8', (err, data) => {
                                if (err)
                                  e.sender.send(ch, { err })
                                else {
                                  let out

                                  // apply edits

                                  out = data
                                  for (let i = 0; i < edits.length; i++)
                                    if (edits[i].type == 'insert') {
                                      let off

                                      off = parseInt(edits[i].position)
                                      if (isNaN(off)) {
                                        e.sender.send(ch, errMsg('Error in position field of edit ' + i))
                                        return
                                      }
                                      out = out.slice(0, off) + (edits[i].text || '') + out.slice(off)
                                    }
                                    else if (edits[i].type == 'remove') {
                                      let off, len, to

                                      off = parseInt(edits[i].position)
                                      if (isNaN(off)) {
                                        e.sender.send(ch, errMsg('Error in position field of edit ' + i))
                                        return
                                      }
                                      len = parseInt(edits[i].length)
                                      if (isNaN(len)) {
                                        e.sender.send(ch, errMsg('Error in length field of edit ' + i))
                                        return
                                      }
                                      // Both ends are exclusive: an offset
                                      // at the end is past the last character,
                                      // not the last character. Clamping a
                                      // remove to `length - 1` kept the final
                                      // character and, when the range reached
                                      // the end, kept it too -- so removing the
                                      // last character of a file removed
                                      // nothing (the query extension's
                                      // `removeText` tool sends exactly that).
                                      if (off > out.length)
                                        off = out.length
                                      to = off + len
                                      if (to > out.length)
                                        to = out.length
                                      out = out.slice(0, off) + out.slice(to)
                                    }
                                    else if (edits[i].type == 'replace') {
                                      let from, to

                                      from = parseInt(edits[i].from)
                                      if (isNaN(from)) {
                                        e.sender.send(ch, errMsg('Error in from field of edit ' + i))
                                        return
                                      }
                                      to = parseInt(edits[i].to)
                                      if (isNaN(to)) {
                                        e.sender.send(ch, errMsg('Error in to field of edit ' + i))
                                        return
                                      }
                                      // Same frame as the remove branch above:
                                      // both ends are exclusive, so an offset
                                      // at `length` is the end of the file and
                                      // not the last character. Clamping a
                                      // replace to `length - 1` overwrote the
                                      // final character instead of appending
                                      // (the query extension's `modifyFile`
                                      // sends `from == to == length` to append).
                                      if (from > out.length)
                                        from = out.length
                                      if (to > out.length)
                                        to = out.length
                                      if (to < from)
                                        [ from, to ] = [ to, from ]
                                      out = out.slice(0, from) + (edits[i].text || '') + out.slice(to)
                                    }
                                    else {
                                      e.sender.send(ch, errMsg('Error in type field of edit ' + i))
                                      return
                                    }

                                  // write file back

                                  Fs.writeFile(path, out, { encoding: 'utf8' }, err2 => {
                                                                                  if (err2)
                                                                                    e.sender.send(ch, { err: err2 })
                                                                                  else
                                                                                    e.sender.send(ch, {})
                                                                                })
                                }
                              })
  else
    e.sender.send(ch, errMsg('Path must be absolute'))
}

function mvMany
(e, ch, from, to) {
  for (let file of from) {
    if (file.startsWith('/'))
      continue
    e.sender.send(ch, errMsg('Paths must be absolute: ' + file))
    return
  }
  for (let file of from) {
    let path

    path = Path.join(to, Path.basename(file))
    if (Fs.statSync(path, { throwIfNoEntry: false })) {
      e.sender.send(ch, errMsg('File exists: ' + path, { exists: 1 }))
      return
    }
  }
  for (let file of from)
    Fs.renameSync(file, // from
                  Path.join(to, Path.basename(file))) // to
  e.sender.send(ch, {})
  return
}

// ASYNC: file system - move/rename file(s)
export
function onMv
(e, ch, onArgs) {
  let [ from, to, spec ] = onArgs

  spec = spec || {}

  if (Array.isArray(from)) {
    if (to.startsWith('/')) {
      let st

      st = Fs.statSync(to, { throwIfNoEntry: false })
      if (st)
        if (st.isDirectory())
          mvMany(e, ch, from, to)
        else
          e.sender.send(ch, errMsg('Destination must be a dir'))
      else
        e.sender.send(ch, errMsg('Destination must exist', { missing: 1 }))
    }
    else
      e.sender.send(ch, errMsg('Destination path must be absolute'))
    return
  }

  if (from.startsWith('/') && to.startsWith('/')) {
    if (spec.overwrite) {
      // skip check
    }
    else if (Fs.statSync(to, { throwIfNoEntry: false })) {
      e.sender.send(ch, errMsg('File exists', { exists: 1 }))
      return
    }
    Fs.renameSync(from, to)
    e.sender.send(ch, {})
    return
  }
  e.sender.send(ch, errMsg('Paths must be absolute'))
}

// ASYNC: file system - apply patch to file
export
function onPatch
(e, ch, onArgs) {
  let [ path, patch ] = onArgs

  path = U.stripFilePrefix(path)

  if (path.startsWith('/'))
    Fs.readFile(path, 'utf8', (err, data) => {
                                if (err)
                                  e.sender.send(ch, { err })
                                else {
                                  let out

                                  try {
                                    out = Diff.applyPatch(data, patch)
                                  }
                                  catch (err2) {
                                    e.sender.send(ch, makeErr(err2))
                                    return
                                  }
                                  if ((typeof out == 'boolean') && (out == false))
                                    e.sender.send(ch, errMsg('Failed to apply patch'))
                                  else
                                    Fs.writeFile(path, out, { encoding: 'utf8' }, err3 => {
                                                                                    if (err3)
                                                                                      e.sender.send(ch, { err: err3 })
                                                                                    else
                                                                                      e.sender.send(ch, {})
                                                                                  })
                                }
                              })
  else
    e.sender.send(ch, errMsg('Path must be absolute'))
}

// ASYNC: file system - delete file
export
function onRm
(e, ch, onArgs) {
  let [ path ] = onArgs

  if (path.startsWith('/'))
    Fs.unlink(path, err => {
                      if (err) {
                        e.sender.send(ch, makeErr(err))
                        return
                      }
                      e.sender.send(ch, {})
                    })
  else
    e.sender.send(ch, errMsg('Path must be absolute'))
}

// ASYNC: file system - write file (blocking I/O)
export
function onSave
(e, ch, onArgs) {
  let [ path, text ] = onArgs
  let data

  // A string is text to save, so a .gz path compresses it. Bytes are already
  // the file's content -- the hex view saving what it drew -- and gzipping
  // those would change the compressed file it only meant to write back.
  //
  // The same predicate `onGet` gates the compressed read on, so a file the read
  // gunzips is one the save gzips: saving a `.tgz` as plain text would leave a
  // file the next read cannot decompress.
  if ((typeof text == 'string') && compressed(path))
    data = Zlib.gzipSync(Buffer.from(text, 'utf8'))
  else
    data = text

  Fs.writeFile(path, data, err => {
                             if (err)
                               e.sender.send(ch, { err })
                             else
                               e.sender.send(ch, { stat: Fs.statSync(path, { throwIfNoEntry: false }) })
                           })
}

// ASYNC: file system - save to temp file and return path
export
async function onSaveTmp
(e, onArgs) {
  let [ text ] = onArgs

  try {
    let dir, file

    dir = await FsP.mkdtemp(Path.join(Os.tmpdir(), 'bred-'))
    file = Path.join(dir, 'x')
    await FsP.writeFile(file, text)
    return { file, dir }
  }
  catch (err) {
    return makeErr(err)
  }
}

// ASYNC: file system - get file stats (follows symlinks)
//
// Every error reply here goes through `makeErr` so the renderer receives
// `{ message, code, stack }` rather than a raw Error: IPC carries a payload with
// structured clone, which keeps an Error's standard properties and drops the
// rest, so a raw Error arrives with no `code` and the callers that tell a
// missing file from a failed stat by `err.code` (js/dir-ops.mjs's copy/rename,
// js/ed.mjs vsave, js/man.mjs, js/vc.mjs) read a dangling symlink's ENOENT as an
// unknown failure.
export
function onStat
(e, ch, onArgs) {
  Fs.lstat(onArgs, (err, data) => {
                     if (err)
                       e.sender.send(ch, makeErr(err))
                     else if (data.isSymbolicLink())
                       Fs.readlink(onArgs, (err2, string) => {
                                             if (err2)
                                               e.sender.send(ch, makeErr(err2))
                                             else {
                                               let dest

                                               // resolve, not join, so an absolute link target isn't appended to the dir
                                               dest = Path.resolve(Path.dirname(onArgs), string)
                                               Fs.stat(dest, (err3, data3) => {
                                                               if (err3)
                                                                 e.sender.send(ch, makeErr(err3))
                                                               else
                                                                 e.sender.send(ch, { data: data3,
                                                                                     link: 1,
                                                                                     dest })
                                                             })
                                             }
                                           })
                     else
                       e.sender.send(ch, { data })
                   })
}

// ASYNC: file system - update file access/modify times
export
function onTouch
(e, ch, onArgs) {
  let now, paths

  now = new Date()
  paths = onArgs
  for (let i = 0; i < paths.length; i++)
    if (paths[i].startsWith('/'))
      Fs.utimesSync(paths[i], now, now)
    else {
      e.sender.send(ch, errMsg('Path must be absolute: ' + paths[i]))
      return
    }
  e.sender.send(ch, {})
}

// ASYNC: file system - watch file for changes
export
function onWatch
(e, ch, onArgs) {
  let [ path ] = onArgs
  let watcher

  function handle
  (type, name) {
    try {
      e.sender.send(ch,
                    { type,
                      name,
                      stat: Fs.statSync(path, { throwIfNoEntry: false }) })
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
    watchers.set(ch, { watcher, path })
  }
  else
    e.sender.send(ch, errMsg('Path must be absolute'))
}

// ASYNC: file system - stop watching a file
//
// The channel `file.watch` answered with, sent back when the last buffer using
// it closes. `ok` says whether this was a watch main had: a second unwatch for
// the same channel answers 0, so a caller can tell "closed" from "never had it".
export
function onUnwatch
(e, ch, onArgs) {
  let [ watchCh ] = onArgs
  let rec

  rec = watchers.get(watchCh)
  if (rec) {
    try {
      rec.watcher.close()
    }
    catch (err) {
      log('watch close: ' + err.message)
    }
    watchers.delete(watchCh)
  }
  e.sender.send(ch, { ok: rec ? 1 : 0 })
}
