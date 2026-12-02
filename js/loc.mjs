import * as Mess from './mess.mjs'
import * as U from './common-util.mjs'
//import { d } from './mess.mjs'

let $appDir, $configDir, $iwd, $home, $profile, $shell, $initFile

export
function profileSet
(p) {
  $profile = p
}

export
function profile
() {
  return $profile
}

export
function appDirSet
(p) {
  $appDir = make(p)
  $appDir.ensureSlash()
}

export
function appDir
() {
  return make($appDir)
}

export
function configDirSet
(p) {
  $configDir = make(p)
  $configDir.ensureSlash()
}

export
function configDir
() {
  return make($configDir)
}

// Real path of the init file Bred loads, following symlinks (0 if missing).
export
function initFileSet
(p) {
  $initFile = p
}

export
function initFile
() {
  return $initFile
}

// initial working dir
export
function iwdSet
(dir) {
  $iwd = make(dir)
  $iwd.ensureSlash()
}

export
function iwd
() {
  return make($iwd)
}

export
function homeSet
(p) {
  $home = make(p).ensureSlash()
}

// guaranteed to exist and to have a trailing slash
export
function home
() {
  return $home || '/'
}

export
function shellSet
(sh) {
  $shell = sh
}

export
function shell
() {
  return $shell || 'sh'
}

// The path of a `file:` URL is URI-encoded (RFC 8089), so a name with a space
// arrives as `%20` and, used as a path, names a file that does not exist. The
// Recent list is a list of URIs, so this is the ordinary case for it: without
// decoding, the welcome page showed `My%20File.txt` and opening it stat'ed
// `/home/matt/My%20File.txt`. A `%` that is not an escape is left alone -- a
// file name may hold one, and Bred writes its own Recent entries unencoded --
// rather than throwing a URIError out of a path expand.
function decodeFileUri
(p) {
  try {
    return decodeURIComponent(p)
  }
  catch {
    return p
  }
}

export
function make
(path) {
  let expanded

  function filename
  () {
    if (path) {
      let s

      if (path.endsWith('/'))
        return 0
      s = path.split('/')
      return s.pop()
    }
    return path
  }

  // guaranteed trailing /
  function dirname
  () {
    if (path && path.length) {
      let s

      if (path.endsWith('/'))
        return path
      s = path.split('/')
      s.pop()
      if ((s.length == 1) && (s[0].length == 0))
        // /abc => /
        return '/'
      return make(s.join('/')).ensureSlash()
    }
    return path
  }

  function parent
  () {
    let s

    if (path.length == 0)
      Mess.toss('Empty path')

    // / => /
    if (path == '/') {
      path = '/'
      return path
    }

    if (path.startsWith('/')) {
      // ok
    }
    else
      Mess.toss('Need an absolute path')

    s = make(path).removeSlash().split('/')

    Mess.assert(s.length > 1)
    Mess.assert(s[0] == '')
    Mess.assert(s[1].length > 0)

    // /home => /
    if (s.length == 2) {
      path = '/'
      return path
    }

    // /home/matt => /home/
    // /usr/local/bin/bred/ = /usr/local/bin/
    s.pop()
    path = make(s.join('/')).ensureSlash()
    return path
  }

  function ensureSlash
  () {
    if (path) {
      if (path.endsWith('/'))
        return path
      if (path.endsWith(':'))
        return path
      path = path + '/'
    }
    return path
  }

  function removeSlash
  () {
    if (path && path.endsWith('/'))
      path = path.slice(0, path.length - 1)
    return path
  }

  function join
  (file) {
    if (path && file && file.length) {
      if (file.startsWith('/'))
        Mess.toss('loc.join second arg is a dir')
      ensureSlash()
      path += file
    }
    return path
  }

  function expand
  () {
    let md

    if (expanded)
      return path

    if ([ '~', ':' ].includes(path)) {
      path = home() || Mess.toss('home missing')
      expanded = 1
      return path
    }

    if (path.startsWith('~/')) {
      path = (home() || Mess.toss('home missing')) + path.slice('~/'.length)
      expanded = 1
      return path
    }

    if (path.startsWith('~'))
      Mess.toss('Please use full path instead of ~user')

    // A scheme is the text before the first colon, and only when that text has
    // no slash in it. A path is not a URL: '/tmp/a:b' is a file whose name
    // holds a colon, and it is the path the dir view hands `Enter`. The regex
    // was unanchored, so it took the longest slash-free prefix anywhere in the
    // string and read '/tmp/a' as an alien scheme, which threw instead of
    // opening the file.
    md = /^([^:/]*):(.*)/.exec(path)
    if (md && md.length) {
      if ([ 'home', '' ].includes(md[1])) {
        // home:..., :...
        path = (home() || Mess.toss('home missing')) + md[2]
        expanded = 1
        return path
      }

      if (md[1] == 'file') {
        // file:...
        // https://www.rfc-editor.org/rfc/rfc8089.html
        if (md[2].startsWith('//')) {
          let p

          p = md[2].slice('//'.length)
          if ((p.length > 0) && (p[0] == '/'))
            path = decodeFileUri(p)
          else
            Mess.toss("'file://' must be followed by an absolute path")
        }
        else
          path = decodeFileUri(md[2])
        expanded = 1
        return path
      }

      Mess.toss('Alien path scheme: ' + md[1])
    }

    expanded = 1
    return path
  }

  function relative
  () {
    if (path && path.startsWith('/'))
      return 0
    return 1
  }

  // Collapse '.' and '..' segments. No fs access, just string work.
  function normalize
  () {
    if (path) {
      let abs, segs, out

      abs = path.startsWith('/')
      segs = path.split('/')
      out = []
      for (let i = 0; i < segs.length; i++) {
        let seg

        seg = segs[i]
        if ((seg.length == 0) || (seg == '.'))
          // empty (repeated //) and current dir drop out
          continue
        if (seg == '..') {
          if (out.length && (out[out.length - 1] == '..'))
            out.push('..')
          else if (out.length)
            out.pop()
          else if (abs)
            // /.. stays at /
            continue
          else
            out.push('..')
          continue
        }
        out.push(seg)
      }
      path = (abs ? '/' : '') + out.join('/')
    }
    return path
  }

  function needsDotExpand
  () {
    if (path) {
      let s

      s = path.split('/')
      for (let i = 0; i < s.length; i++) {
        let file

        file = s[i].trim()
        if (file.length && Array.from(file).every(c => c == '.'))
          return 1
      }
    }
    return 0
  }

  if (path)
    if ((typeof path == 'string') || path instanceof String)
      path = path
    else
      path = path.path

  return { get dirname
           () {
             return dirname()
           },
           get filename
           () {
             return filename()
           },
           get length
           () {
             return path.length
           },
           get path
           () {
             return path
           },
           get relative
           () {
             return relative()
           },
           //
           set path
           (p) {
             expanded = 0; return path = p
           },
           //
           ensureSlash,
           expand,
           join,
           needsDotExpand,
           normalize,
           parent,
           removeSlash }
}

// A path the user typed that starts at home or at the root, rather than one
// relative to the directory they are in. `~/` is included because that is what
// completion of `~` produces, and a bare `~` is home itself.
export
function isAbsoluteish
(path) {
  if (path == undefined)
    return 0
  if ((path == '~')
      || path.startsWith('~/')
      || path.startsWith('/')
      || path.startsWith(':')
      || path.startsWith('home:'))
    return 1
  return 0
}

// Expand without throwing, for callers that run on every keystroke: `~user` is
// an unsupported form that mid-typing reaches by going past `~`, and that must
// read as "no suggestions" rather than as an exception. Returns the expanded
// path, or 0 when it cannot be expanded.
export
function tryExpand
(path) {
  let loc

  loc = make(path)
  try {
    loc.expand()
  }
  catch {
    return 0
  }
  return loc
}

// A tilde form Loc does not support (`~user`). It must not reach expand(), which
// yells as it throws, and a prompt runs this on every keystroke.
export
function unsupportedTilde
(path) {
  let tilde

  if (path == undefined)
    return 0
  tilde = path.startsWith('~')
  if (tilde == 0)
    return 0
  if ((path == '~') || path.startsWith('~/'))
    return 0
  return 1
}

// The directory to list for a path the user is completing. A bare `~` lists
// home itself, where its own directory name would otherwise give home's parent.
// Returns 0 when there is nothing to list.
export
function listDir
(path) {
  let full, loc

  if (unsupportedTilde(path))
    return 0
  full = (path == '~') ? home() : tryExpand(path)
  if (full == 0)
    return 0
  loc = make(make(full).dirname)
  // Collapse `./` so the listing and the prompt's dir label stay tidy.
  loc.normalize()
  return loc.ensureSlash()
}

export
function cleanHref
(href) {
  let url

  // `href` is a URL from the Recent list or a path from a dir view, and only the
  // URL's path is encoded: decoding a path would turn a file literally named
  // `a%20b` into `a b`.
  url = href?.startsWith('file://')
  href = U.stripFilePrefix(href)
  if (url)
    href = decodeFileUri(href)

  if (href.startsWith(home()))
    href = ':' + href.slice(home().length)

  return href
}
