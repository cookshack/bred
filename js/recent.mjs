import * as Ed from './ed.mjs'
import * as Loc from './loc.mjs'
import * as Mess from './mess.mjs'
import * as Pane from './Pane.mjs'
import * as Shell from './shell.mjs'
import * as Tron from './tron.mjs'

// https://www.freedesktop.org/wiki/Specifications/desktop-bookmark-spec/

function xbelPath
() {
  let path

  path = Loc.make(Loc.home())
  path.join('.local/share/recently-used.xbel')
  return path.path
}

export
async function add
(path, mtype) {
  let p

  if (mtype == 'inode/directory') {
    // The visit has already happened, so a failed save is reported, not
    // repaired. The rejection used to be dropped, which reached the window as an
    // unhandled rejection and left the directory out of Recent with nothing
    // said about why. console.warn, not Mess.warn, for the reason `get` reports
    // the same failure that way: an unwritable profile db is not fatal.
    // A path is a file name, not a URL: the profile store prepends `file://` to
    // a literal path, so escape its own `%` first or Loc decodes it as a URL.
    if (path.startsWith('/'))
      path = path.replace(/%/g, '%25')
    Tron.acmd('profile.hist.add', [ path, { type: 'dir' } ])
      .catch(err => console.warn('Error saving recent: ' + err.message))
    return
  }

  p = Pane.current()
  if (path.startsWith('file:///')) {
    // ok
  }
  else if (path.startsWith('/'))
    // A path is a file name, not a URL: escape its own `%` so Loc's URI
    // decoding does not turn a literal `%20` into a space.
    path = 'file://' + path.replace(/%/g, '%25')
  else
    Mess.toss('Must be an absolute path')
  Shell.run(p.dir, Loc.appDir().join('bin/add-recent'), [ path, mtype ])
}

export
function get
(dirs, cb) { // (err, recents)
  let path, recents

  // A read can fail, and a response can arrive with no payload: `Tron.acmd`
  // rejects when the main handler throws (`hist.get` runs a synchronous sqlite
  // read), and `onAcmd` answers `{ err }` for a name it does not know. Both are
  // errors the caller has to hear about -- the xbel branch below reports them
  // through `cb` -- and neither is an empty list of dirs. Destructuring the
  // answer here used to throw inside a discarded promise, so the window logged
  // an unhandled rejection and the caller was never called.
  //
  // console.warn, not Mess.warn, because Mess.warn throws when
  // core.throwOnWarn.enabled is on and a Recent list that cannot be read is not
  // fatal (js/hist.mjs reports a failed load the same way).
  function failed
  (err) {
    if (cb)
      cb(err)
    else
      console.warn('Recent: ' + (err?.message || err))
  }

  if (dirs) {
    Tron.acmd('profile.hist.get').then(data => {
                                         if (Array.isArray(data) == 0) {
                                           failed(data?.err || new Error('profile.hist.get: no rows'))
                                           return
                                         }
                                         // `SELECT * FROM urls;` has no ORDER BY, so the rows
                                         // arrive in rowid (creation) order. Sort here, as the
                                         // xbel branch below does, so Recent is newest first.
                                         data = [ ...data ].sort((r1, r2) => r2.last - r1.last)
                                         if (cb)
                                           cb(null, data)
                                       },
                                       failed)
    return
  }

  recents = []
  path = xbelPath()
  Tron.cmd('file.get', [ path ], (err, data) => {
                                   let parser, xml, byType

                                   if (err) {
                                     // An absent store is not a failed read. The
                                     // xbel file is the desktop's recents
                                     // database, and a machine that has never
                                     // used one simply has none -- this
                                     // container has none, and so does any
                                     // desktop that does not implement the
                                     // spec. Answering `cb(err)` made the
                                     // welcome page's three Recent sections
                                     // render 'could not be read: ENOENT' where
                                     // the truth is "no recents", and logged the
                                     // path in the user's Messages log. Every
                                     // other error is still reported: a section
                                     // that cannot say why it is empty is worse
                                     // than one that says so (ch98).
                                     if (err.code == 'ENOENT') {
                                       if (cb)
                                         cb(null, recents)
                                       return
                                     }
                                     if (cb)
                                       cb(err)
                                     return
                                   }

                                   parser = new globalThis.DOMParser()
                                   xml = parser.parseFromString(data.data, 'application/xml')

                                   byType = xml.querySelectorAll('bookmark > info > metadata > mime-type')
                                   for (let i = 0; i < byType.length; i++) {
                                     let type, meta, info, bookmark

                                     type = byType[i].getAttribute('type')
                                     meta = byType[i].parentNode
                                     info = meta.parentNode
                                     bookmark = info.parentNode
                                     if (Ed.supports(type))
                                       recents.unshift({ type,
                                                         visited: Date.parse(bookmark.getAttribute('visited') ?? 0),
                                                         href: bookmark.getAttribute('href') })
                                   }

                                   recents = recents.sort((r1,r2) => r2.visited - r1.visited)

                                   if (cb)
                                     cb(0, recents)
                                 })
}
