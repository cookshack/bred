import { deepEqual, equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

// The profile's two stores behind the app are real IPC surfaces, and each is a
// literal object of members: `hist = { add, get, filter, suggest }` and
// `prompt = { add, load }`. A member no `onAcmd` arm answers is a channel a
// client can write down and that resolves to `{ err: 'onAcmd: Missing: …' }` --
// a resolved value, not a rejection -- so the caller reads it as an empty
// answer. `bin/check-tron-channels.mjs` checks the other direction (a literal
// channel a caller names is in the table); nothing asks whether every member is
// reachable, so a member can sit in the object with no route at all.
//
// `filter` was that member. It was added by 935fa163 as the term search over the
// old `urls` table, and `suggest()` (same commit) took its place: `suggest`
// ranks with fuse over `get()`, and no client ever asked for `filter`. Its query
// also grew a second placeholder with the `href OR title` match without the
// `.all()` call following -- `all('%q%')` against two placeholders -- so the
// function throws `Too few parameter values were provided` if anything reaches
// it. Unreachable and broken is dead code, and the two rules below pin both
// halves.
//
// The rules are one sentence each: **every member of `hist`/`prompt` in
// js/main-profile.mjs is routed by an `onAcmd` arm in js/main.mjs**, and **a
// prepared statement in js/main-*.mjs is given as many values as its SQL has
// placeholders**. Both are checks: their deliverable is "still zero".
//
// The test reads the tree's source rather than importing the modules: js/main-*
// runs in Electron's main process and opens a sqlite database at load. The
// comparison is the same one a reader makes, and the failures name the file and
// the line.

let root, tests

root = Path.join(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function read
(path) {
  return Fs.readFileSync(Path.join(root, path), 'utf8')
}

// Comments blanked, offsets preserved, so a member named in a comment is not a
// member and a line number still means what it did.
export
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

// The members of one `name = { a, b }` literal in a source, in order.
export
function membersOf
(text, name) {
  let m, body

  text = uncommented(text)
  m = new RegExp('\\b' + name + '\\s*=\\s*\\{([^}]*)\\}').exec(text)
  if (m == undefined)
    return []
  body = m[ 1 ].replace(/\/\/[^\n]*/g, '')
  return body.split(',')
    .map(s => s.trim())
    .filter(s => /^\w+$/.test(s))
}

// The `profile.<store>.<member>` channels an `onAcmd` table answers, as
// `<store>.<member>`.
export
function routesIn
(text) {
  let out

  out = []
  ;[ ...uncommented(text).matchAll(/name\s*==\s*'profile\.(hist|prompt)\.(\w+)'/g) ]
    .forEach(m => out.push(m[ 1 ] + '.' + m[ 2 ]))
  return out
}

// Count the top-level arguments starting at the `(` whose index is `open`.
export
function argCount
(text, open) {
  let i, depth, commas

  depth = 0
  commas = 0
  i = open
  while (i < text.length) {
    let c

    c = text[ i ]
    if ((c == "'") || (c == '"') || (c == '`')) {
      let q

      q = c
      i += 1
      while ((i < text.length) && (text[ i ] == q) == 0) {
        if (text[ i ] == '\\')
          i += 1
        i += 1
      }
      i += 1
      continue
    }
    if (c == '(' || c == '[' || c == '{')
      depth += 1
    else if (c == ')' || c == ']' || c == '}') {
      depth -= 1
      if (depth == 0)
        return commas + ((text.slice(open + 1, i).trim().length > 0) ? 1 : 0)
    }
    else if ((c == ',') && (depth == 1))
      commas += 1
    i += 1
  }
  return 0
}

// Each `.prepare(...)` and the values the `.run(...)`/`.all(...)`/`.get(...)`
// that consumes it is given, as `{ file, line, placeholders, args }`. The
// consumer is the next one within a few lines, because the ordinary shape
// assigns the statement to `st` first (`st = db.prepare(...)` then `st.all(...)`).
// A statement consumed by nothing is not a mismatch, and a template literal with
// a `${…}` interpolation is skipped: the `?` its JavaScript holds is not a SQL
// placeholder.
// One prepared statement as `{ file, line, placeholders, args }`, given the
// statement's own match, the text, and the end of the statement whose `prepare`
// follows it. A value list is the next `.run/.all/.get` at the same level: the
// ordinary shape assigns the statement to `st` first (`st = db.prepare(...)`
// then `st.all(...)`).
function bindingOf
(file, text, m, next) {
  let sql, close, call

  sql = m[ 1 ].slice(1, -1)
  // A template literal with a `${…}` interpolation is skipped: the `?` its
  // JavaScript holds is not a SQL placeholder.
  if (sql.includes('${'))
    return 0
  close = m.index + m[ 0 ].length
  call = /\.(run|all|get|iterate|pluck)\(/.exec(text.slice(close, next))
  if (call == undefined)
    return 0
  return { file,
           line: text.slice(0, m.index).split('\n').length,
           placeholders: (sql.match(/\?(?!\?)/g) || []).length,
           args: argCount(text, close + call.index + call[ 0 ].length - 1) }
}

export
function bindsIn
(files) {
  let out, f

  out = []
  for (f of files) {
    let text, ms, i

    text = uncommented(read(f))
    ms = [ ...text.matchAll(/\bprepare\(\s*(`[^`]*`|'[^']*')/g) ]
    for (i = 0; i < ms.length; i++) {
      let b

      b = bindingOf(f, text, ms[ i ], (i + 1 < ms.length) ? ms[ i + 1 ].index : text.length)
      if (b)
        out.push(b)
    }
  }
  return out
}

// The members with no route, as `['hist.filter']`.
export
function unrouted
() {
  let profile, main, routes, stores, out, store

  profile = read('js/main-profile.mjs')
  main = read('js/main.mjs')
  routes = routesIn(main)
  stores = [ 'hist', 'prompt' ]
  out = []
  for (store of stores) {
    let member

    for (member of membersOf(profile, store))
      if (routes.includes(store + '.' + member) == 0)
        out.push(store + '.' + member)
  }
  return out
}

// The statements whose values and placeholders disagree, out of a list of
// bindings. A statement with no placeholder is not this rule's.
export
function mismatched
(bindings) {
  let out, s

  out = []
  for (s of bindings)
    if ((s.placeholders > 0) && ((s.args == s.placeholders) == 0))
      out.push(s.file + ':' + s.line + '  ' + s.placeholders + ' placeholder(s), ' +
               s.args + ' value(s)')
  return out
}

function allBindings
() {
  let files

  files = Fs.readdirSync(Path.join(root, 'js')).filter(f => /^main-.*\.mjs$/.test(f)).map(f => 'js/' + f)
  return bindsIn(files)
}

function membersAreRead
() {
  deepEqual(membersOf('hist = { add,\n           get,\n           suggest }\n', 'hist'),
            [ 'add', 'get', 'suggest' ])
  deepEqual(membersOf('prompt = { add, load }\n', 'prompt'), [ 'add', 'load' ])
}

function commentIsNotAMember
() {
  equal(membersOf('hist = { add, // filter,\n           get }\n', 'hist').includes('filter'), false)
}

function routeIsRead
() {
  deepEqual(routesIn("  if (name == 'profile.hist.add')\n    return 1\n"), [ 'hist.add' ])
}

function plantedArityIsCaught
() {
  deepEqual(mismatched([ { file: 'x.mjs', line: 1, placeholders: 1, args: 2 },
                         { file: 'x.mjs', line: 2, placeholders: 2, args: 2 },
                         { file: 'x.mjs', line: 3, placeholders: 0, args: 3 } ]),
            [ 'x.mjs:1  1 placeholder(s), 2 value(s)' ])
}

function plantedArgsAreCounted
() {
  // `st.all(a, b)` is two values and `st.all()` none; a comma inside a string or
  // a nested call is not a second argument.
  equal(argCount('st.all(a, b)', 'st.all('.length - 1), 2)
  equal(argCount('st.all()', 'st.all('.length - 1), 0)
  equal(argCount("st.all(',' , f(1, 2))", 'st.all('.length - 1), 2)
}

function treeIsRouted
() {
  let bad

  bad = unrouted()
  deepEqual(bad, [], 'no onAcmd arm answers: ' + bad.join(', '))
}

function treeArityIsRight
() {
  let bad

  bad = mismatched(allBindings())
  deepEqual(bad, [], 'placeholders and values disagree: ' + bad.join('; '))
}

test('members', 'the literal members are read in order', membersAreRead)
test('members', 'a member named in a comment is not a member', commentIsNotAMember)
test('routes', 'the onAcmd arms are read as store.member', routeIsRead)
test('args', 'a call is counted by its top-level arguments', plantedArgsAreCounted)
test('arity', 'a planted two-placeholder statement with one value is caught', plantedArityIsCaught)
test('route', 'every profile store member is routed by an onAcmd arm', treeIsRouted)
test('arity', 'a prepared statement is given one value per placeholder', treeArityIsRight)

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ], () => group[ 1 ].forEach(t => globalThis.it(t.name, t.cb))))
