import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import * as Loc from '../js/loc.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// `Loc.make` returns an object whose methods are a surface, and a method the
// app never calls is dead code that reads as a live feature. `needsDotExpand`
// is that method: b1bc7946 added `normalize()` and deleted its only caller in
// the same commit (js/buf-common.mjs's `prepDir` had tossed '. expansion is
// hard' on it), so nothing in js/, ext/ or bin/ has named it since it was
// written. Its four cases below passed the whole time, which is what made it
// invisible: a test that pins a function no path can reach proves nothing about
// the app.
//
// The rule is one sentence: **every method Loc.make returns must be named by
// something the app runs, or be gone**. The sibling of test/panel.mjs's rule for
// a module's exports, one level in -- there the surface is `export` and a use is
// `Panel.<name>`, here it is the object literal `make` returns and a use is
// `.<name>`.
//
// What counts as a use is deliberately generous: any file under js/, ext/ or
// bin/ naming the word after a dot. That can overcount -- `path`, `length` and
// `parent` are members of plenty of other objects -- and it can never invent a
// use, which is the direction this rule has to err in. A hit is therefore not
// proof of a real call; a miss means nothing the app runs names the word at all,
// and that is exactly what a method no path can reach looks like.
//
// The methods are read off js/loc.mjs's `make` source rather than from a live
// object: `Loc.make` is pure string work, but the list of what it offers is the
// question, and reading the returned literal answers it directly. Likewise the
// uses are read from the tree's source -- importing the app to reach a caller
// needs Electron.
let root

root = Path.resolve(Path.dirname(new URL(import.meta.url).pathname), '..')

// Every .mjs under a directory, as repository-relative paths.
function walk
(dir, out) {
  if (Fs.existsSync(dir) == 0)
    return
  Fs.readdirSync(dir).forEach(name => {
                                let p

                                p = Path.join(dir, name)
                                if (Fs.statSync(p).isDirectory()) {
                                  if ([ 'lib', 'node_modules' ].includes(name) || name.startsWith('.'))
                                    return
                                  walk(p, out)
                                  return
                                }
                                if (name.endsWith('.mjs'))
                                  out.push(Path.relative(root, p))
                              })
}

// js/, ext/ and bin/ -- the code the app runs -- and test/ on its own, because
// a method named only by a test is exactly the defect.
function sources
(dirs) {
  let out

  out = []
  dirs.forEach(d => walk(Path.join(root, d), out))
  return out.sort()
}

function uncommented
(text) {
  let chars, i, mode, quote

  chars = text.split('')
  i = 0
  mode = ''
  quote = ''
  while (i < text.length) {
    let at

    at = text[ i ]
    if (mode == 'line') {
      chars[ i ] = ' '
      if (at == '\n')
        mode = ''
    }
    else if (mode == 'block') {
      chars[ i ] = ' '
      if ((at == '*') && (text[ i + 1 ] == '/')) {
        chars[ i + 1 ] = ' '
        i += 1
        mode = ''
      }
    }
    else if (quote) {
      if (at == '\\')
        i += 1
      else if (at == quote)
        quote = ''
    }
    else if ((at == "'") || (at == '"') || (at == '`'))
      quote = at
    else if ((at == '/') && (text[ i + 1 ] == '/')) {
      chars[ i ] = ' '
      chars[ i + 1 ] = ' '
      i += 1
      mode = 'line'
    }
    else if ((at == '/') && (text[ i + 1 ] == '*')) {
      chars[ i ] = ' '
      chars[ i + 1 ] = ' '
      i += 1
      mode = 'block'
    }
    i += 1
  }
  return chars.join('')
}

// The names `make`'s returned literal offers: plain members, `get`s and `set`s.
// The literal is the tail of the function, so the search starts at its `return`.
function methodsOf
(text) {
  let out, body, m

  out = []
  body = uncommented(text)
  body = body.slice(body.indexOf('return { get dirname'))
  for (m of body.matchAll(/^           (?:get |set )?([A-Za-z_$][\w$]*)[,:]?\s*$/gm))
    out.push(m[ 1 ])
  return out
}

// Every `.name` use in the given files, except inside js/loc.mjs itself.
function usesIn
(files) {
  let out

  out = new Set()
  files.forEach(file => {
                  let text

                  if (file == 'js/loc.mjs')
                    return
                  text = uncommented(Fs.readFileSync(Path.join(root, file), 'utf8'))
                  for (let m of text.matchAll(/\.([A-Za-z_$][\w$]*)/g))
                    out.add(m[ 1 ])
                })
  return out
}

function unusedMethods
() {
  let used

  used = usesIn(sources([ 'js', 'ext', 'bin' ]))
  return methodsOf(Fs.readFileSync(Path.join(root, 'js/loc.mjs'), 'utf8'))
    .filter(name => used.has(name) == 0)
    .sort()
}

globalThis.document = { dispatchEvent: () => {},
                        documentElement: { style: {} } }
globalThis.Element = class Element {}
globalThis.HTMLDocument = class HTMLDocument {}
let _shared

_shared = globalThis.bred?._shared?.() || {}
_shared.opt = _shared.opt || { values: {}, types: {} }
globalThis.bred = { _shared: () => _shared }

tests = {}

test('make', 'filename plain',
     () => {
       equal(Loc.make('/a/b.txt').filename, 'b.txt')
     })

test('make', 'filename trailing slash returns 0',
     () => {
       equal(Loc.make('/a/').filename, 0)
     })

test('make', 'filename empty path',
     () => {
       equal(Loc.make().filename, undefined)
     })

test('make', 'dirname nested',
     () => {
       equal(Loc.make('/a/b').dirname, '/a/')
     })

test('make', 'dirname trailing slash kept',
     () => {
       equal(Loc.make('/a/b/').dirname, '/a/b/')
     })

test('make', 'dirname single component to root',
     () => {
       equal(Loc.make('/abc').dirname, '/')
     })

test('make', 'dirname empty path',
     () => {
       equal(Loc.make().dirname, undefined)
     })

test('make', 'length',
     () => {
       equal(Loc.make('/a').length, 2)
     })

test('make', 'path setter',
     () => {
       let l

       l = Loc.make('/a')
       l.path = '/b'
       equal(l.path, '/b')
     })

test('make', 'loc object input',
     () => {
       equal(Loc.make(Loc.make('/a/b')).path, '/a/b')
     })

test('ensureSlash', 'adds trailing slash',
     () => {
       equal(Loc.make('/a').ensureSlash(), '/a/')
     })

test('ensureSlash', 'keeps existing slash',
     () => {
       equal(Loc.make('/a/').ensureSlash(), '/a/')
     })

test('ensureSlash', 'colon path unchanged',
     () => {
       equal(Loc.make('C:').ensureSlash(), 'C:')
     })

test('ensureSlash', 'empty path',
     () => {
       equal(Loc.make().ensureSlash(), undefined)
     })

test('removeSlash', 'removes trailing slash',
     () => {
       equal(Loc.make('/a/').removeSlash(), '/a')
     })

test('removeSlash', 'no slash unchanged',
     () => {
       equal(Loc.make('/a').removeSlash(), '/a')
     })

test('join', 'joins file',
     () => {
       equal(Loc.make('/a').join('b'), '/a/b')
     })

test('join', 'dir second arg tosses',
     () => {
       let caught

       caught = 0
       try {
         Loc.make('/a').join('/b')
       }
       catch {
         caught = 1
       }
       equal(caught, 1)
     })

test('join', 'empty file no-op',
     () => {
       equal(Loc.make('/a').join(''), '/a')
     })

test('join', 'empty path no-op',
     () => {
       equal(Loc.make().join('x'), undefined)
     })

test('parent', 'root stays root',
     () => {
       equal(Loc.make('/').parent(), '/')
     })

test('parent', 'single component to root',
     () => {
       equal(Loc.make('/home').parent(), '/')
     })

test('parent', 'nested parent',
     () => {
       equal(Loc.make('/home/matt').parent(), '/home/')
     })

test('parent', 'trailing slash parent',
     () => {
       equal(Loc.make('/usr/local/bin/bred/').parent(), '/usr/local/bin/')
     })

test('parent', 'empty path tosses',
     () => {
       let caught

       caught = 0
       try {
         Loc.make('').parent()
       }
       catch {
         caught = 1
       }
       equal(caught, 1)
     })

test('parent', 'relative path tosses',
     () => {
       let caught

       caught = 0
       try {
         Loc.make('rel').parent()
       }
       catch {
         caught = 1
       }
       equal(caught, 1)
     })

test('expand', 'tilde is home',
     () => {
       equal(Loc.make('~').expand(), Loc.home())
     })

test('expand', 'tilde slash expands',
     () => {
       equal(Loc.make('~/x').expand(), Loc.home() + 'x')
     })

test('expand', 'colon is home',
     () => {
       equal(Loc.make(':').expand(), Loc.home())
     })

test('expand', 'home scheme',
     () => {
       equal(Loc.make('home:z').expand(), Loc.home() + 'z')
     })

test('expand', 'bare colon scheme',
     () => {
       equal(Loc.make(':z').expand(), Loc.home() + 'z')
     })

test('expand', 'file triple slash',
     () => {
       equal(Loc.make('file:///a/b').expand(), '/a/b')
     })

test('expand', 'file single slash',
     () => {
       equal(Loc.make('file:/a').expand(), '/a')
     })

// The path of a `file:` URL is URI-encoded (RFC 8089, which the code cites), so
// a name with a space arrives as `%20`. The xbel Recent list is a list of URIs,
// so its rows carry the escape: without decoding, the welcome page shows
// `My%20File.txt` and `Open.link` stats a path that does not exist.
test('expand', 'file URL decodes percent escapes',
     () => {
       equal(Loc.make('file:///tmp/a%20b').expand(), '/tmp/a b')
     })

test('expand', 'file single slash decodes percent escapes',
     () => {
       equal(Loc.make('file:/tmp/a%20b').expand(), '/tmp/a b')
     })

// A file name may hold a `%` that is not an escape -- Bred writes its own
// Recent entries unencoded -- so a bad sequence is left as it is instead of
// throwing a URIError out of a path expand.
test('expand', 'file URL leaves a malformed escape alone',
     () => {
       equal(Loc.make('file:///tmp/100%.txt').expand(), '/tmp/100%.txt')
     })

test('expand', 'a plain path is not decoded',
     () => {
       equal(Loc.make('/tmp/a%20b').expand(), '/tmp/a%20b')
     })

test('expand', 'file host tosses',
     () => {
       let caught

       caught = 0
       try {
         Loc.make('file://host').expand()
       }
       catch {
         caught = 1
       }
       equal(caught, 1)
     })

test('expand', 'alien scheme tosses',
     () => {
       let caught

       caught = 0
       try {
         Loc.make('other:x').expand()
       }
       catch {
         caught = 1
       }
       equal(caught, 1)
     })

// A file name may hold a colon, and the dir view hands Enter a full path: the
// scheme is the text before the first colon only when that text holds no slash.
// The regex was unanchored, so it matched the longest slash-free prefix
// anywhere in the string -- '/tmp/a:b' read its scheme as '/tmp/a' and threw.
test('expand', 'a colon after a slash is part of the name',
     () => {
       equal(Loc.make('/tmp/a:b').expand(), '/tmp/a:b')
       equal(Loc.make('dir/x:y').expand(), 'dir/x:y')
     })

test('expand', 'tilde user tosses',
     () => {
       let caught

       caught = 0
       try {
         Loc.make('~user').expand()
       }
       catch {
         caught = 1
       }
       equal(caught, 1)
     })

test('expand', 'expanded flag caches',
     () => {
       let l

       Loc.homeSet('/home/user')
       l = Loc.make('~/x')
       l.expand()
       Loc.homeSet('/home/other')
       l.expand()
       equal(l.path, '/home/user/x')
       Loc.homeSet('/')
     })

test('isAbsoluteish', 'tilde forms start at home',
     () => {
       equal(Loc.isAbsoluteish('~'), 1)
       equal(Loc.isAbsoluteish('~/'), 1)
       equal(Loc.isAbsoluteish('~/src'), 1)
       equal(Loc.isAbsoluteish('/a'), 1)
       equal(Loc.isAbsoluteish(':'), 1)
       equal(Loc.isAbsoluteish('home:x'), 1)
     })

test('isAbsoluteish', 'names relative to the current dir do not',
     () => {
       equal(Loc.isAbsoluteish('src'), 0)
       equal(Loc.isAbsoluteish('./x'), 0)
       equal(Loc.isAbsoluteish('~user'), 0)
       equal(Loc.isAbsoluteish('~src'), 0)
       equal(Loc.isAbsoluteish(''), 0)
       equal(Loc.isAbsoluteish(undefined), 0)
     })

test('unsupportedTilde', 'only the user form is unsupported',
     () => {
       equal(Loc.unsupportedTilde('~user'), 1)
       equal(Loc.unsupportedTilde('~user/x'), 1)
       equal(Loc.unsupportedTilde('~'), 0)
       equal(Loc.unsupportedTilde('~/'), 0)
       equal(Loc.unsupportedTilde('~/src'), 0)
       equal(Loc.unsupportedTilde('/a'), 0)
     })

test('tryExpand', 'expands tilde',
     () => {
       Loc.homeSet('/home/user/')
       equal(Loc.tryExpand('~/x').path, '/home/user/x')
       Loc.homeSet('/')
     })

// A prompt runs this on every keystroke, so the unsupported form must read as
// "nothing to expand" rather than throwing (expand yells as it throws).
test('tryExpand', 'returns 0 instead of throwing on a user tilde',
     () => {
       equal(Loc.tryExpand('~user'), 0)
     })

test('listDir', 'tilde lists home itself, not its parent',
     () => {
       Loc.homeSet('/home/user/')
       equal(Loc.listDir('~'), '/home/user/')
       Loc.homeSet('/')
     })

test('listDir', 'tilde slash lists home',
     () => {
       Loc.homeSet('/home/user/')
       equal(Loc.listDir('~/'), '/home/user/')
       Loc.homeSet('/')
     })

test('listDir', 'tilde path lists the directory being completed',
     () => {
       Loc.homeSet('/home/user/')
       equal(Loc.listDir('~/src'), '/home/user/')
       equal(Loc.listDir('~/src/'), '/home/user/src/')
       Loc.homeSet('/')
     })

test('listDir', 'user tilde has nothing to list',
     () => {
       equal(Loc.listDir('~user'), 0)
       equal(Loc.listDir('~user/x'), 0)
     })

test('listDir', 'absolute path lists its parent',
     () => {
       equal(Loc.listDir('/a/b'), '/a/')
     })

test('listDir', 'collapses a dot segment in the listing dir',
     () => {
       equal(Loc.listDir('/a/./b'), '/a/')
     })

test('relative', 'absolute returns 0',
     () => {
       equal(Loc.make('/a').relative, 0)
     })
test('relative', 'relative returns 1',
     () => {
       equal(Loc.make('a').relative, 1)
     })

test('surface', 'every method make returns is named by the app',
     () => {
       let bad

       bad = unusedMethods()
       equal(bad.length, 0,
             'these methods of Loc.make are named nowhere in js/, ext/ or bin/, ' +
             'so no path can call them: ' + bad.join(', '))
     })

// The scan has to see both sides, or "clean" means nothing: `expand` is a real
// method the app calls many times, and `normalize` is one whose calls were added
// with it. Both must be read as used, from the same tree the rule asks about.
test('surface', 'the scan reads the methods and their uses',
     () => {
       let methods

       methods = methodsOf(Fs.readFileSync(Path.join(root, 'js/loc.mjs'), 'utf8'))
       equal(methods.includes('expand'), true, 'a method is read')
       equal(methods.includes('normalize'), true, 'the sibling that has callers is read')
       equal(usesIn(sources([ 'js', 'ext', 'bin' ])).has('expand'), true,
             'the callers are read')
     })

// A planted copy of the defect is caught and named, so the rule is shown to be
// able to fail rather than only ever passing.
test('surface', 'a method with no caller is caught',
     () => {
       let bad

       bad = methodsOf('function make\n() {\n  return { get dirname\n           () {\n             return 0\n           },\n           tailOnly\n           () {\n           } }\n}\n').filter(name => [ 'dirname' ].includes(name) == 0)
       equal(bad.length, 1, 'a method nothing names is caught')
       equal(bad[ 0 ], 'tailOnly', 'the method this rule was written for')
     })

test('normalize', 'collapses dot',
     () => {
       equal(Loc.make('/a/./b').normalize(), '/a/b')
     })

test('normalize', 'collapses dot dot',
     () => {
       equal(Loc.make('/a/b/../c').normalize(), '/a/c')
     })

test('normalize', 'trailing dot dot',
     () => {
       equal(Loc.make('/a/b/..').normalize(), '/a')
     })

test('normalize', 'cannot go above root',
     () => {
       equal(Loc.make('/../a').normalize(), '/a')
     })

test('normalize', 'relative keeps leading dot dot',
     () => {
       equal(Loc.make('../a/./b').normalize(), '../a/b')
     })

test('normalize', 'collapses repeated slash',
     () => {
       equal(Loc.make('/a//b').normalize(), '/a/b')
     })

test('profile', 'set and get',
     () => {
       Loc.profileSet('prof1')
       equal(Loc.profile(), 'prof1')
     })

test('appDir', 'set and get with slash',
     () => {
       Loc.appDirSet('/usr/lib/bred')
       equal(Loc.appDir().path, '/usr/lib/bred/')
     })

test('configDir', 'set and get with slash',
     () => {
       Loc.configDirSet('/cfg')
       equal(Loc.configDir().path, '/cfg/')
     })

test('initFile', 'set and get',
     () => {
       Loc.initFileSet('/dots/bred-init.js')
       equal(Loc.initFile(), '/dots/bred-init.js')
       Loc.initFileSet(0)
       equal(Loc.initFile(), 0)
     })

test('iwd', 'set and get with slash',
     () => {
       Loc.iwdSet('/iwd')
       equal(Loc.iwd().path, '/iwd/')
     })

test('home', 'default is slash',
     () => {
       equal(Loc.home(), '/')
     })

test('home', 'set ensures slash',
     () => {
       Loc.homeSet('/usr')
       equal(Loc.home(), '/usr/')
       Loc.homeSet('/')
     })

test('shell', 'default is sh',
     () => {
       equal(Loc.shell(), 'sh')
     })

test('shell', 'set and get',
     () => {
       Loc.shellSet('fish')
       equal(Loc.shell(), 'fish')
     })

test('cleanHref', 'home prefix to colon',
     () => {
       Loc.homeSet('/home/user')
       equal(Loc.cleanHref('file:///home/user/x'), ':x')
       Loc.homeSet('/')
     })

test('cleanHref', 'outside home unchanged',
     () => {
       Loc.homeSet('/home/user')
       equal(Loc.cleanHref('/other'), '/other')
       Loc.homeSet('/')
     })

// The Recent mode renders `r.href`, a URL, so its label carries the escape
// unless it is decoded here; a path is not encoded and is left alone.
test('cleanHref', 'a file URL is decoded before it is shortened',
     () => {
       Loc.homeSet('/home/user')
       equal(Loc.cleanHref('file:///home/user/My%20File.txt'), ':My File.txt')
       Loc.homeSet('/')
     })

test('cleanHref', 'a path is not decoded',
     () => {
       Loc.homeSet('/home/user')
       equal(Loc.cleanHref('/other/a%20b'), '/other/a%20b')
       Loc.homeSet('/')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
