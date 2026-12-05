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
// js/main-profile.mjs is routed by an `onAcmd` arm in js/main.mjs**, **a
// prepared statement in js/main-*.mjs is given as many values as its SQL has
// placeholders**, and **every export of js/main-profile.mjs is named by a
// `Profile.<name>` use outside it**. All three are checks: their deliverable is
// "still zero".
//
// The third rule is the one `test/module-exports.mjs` states for js/vc.mjs and
// js/ed.mjs, applied here: an export is a promise that a caller may reach in.
// A function called only from its own file's `init` is not a caller of the
// surface -- it is a piece of `init`, and the `export` says a stranger may run
// it on its own, which no stranger does. `onSave` is the other half of the
// shape. It was the handler behind the `profile.save` channel, and th22
// (66b21c9f) deleted that channel because `profile.set` superseded it -- but
// kept the handler, so the module still exports a function whose one caller is
// gone. `initHist` is the same shape as `Vc.initStash` in ch336: called once
// from `init` at line 282, named nowhere outside. The comparison is
// `Profile.<name>` because that is the only spelling the tree uses (`import * as
// Profile` in js/main.mjs and js/main-browse.mjs), and a second alias would have
// to be added here. The population includes test/, as ch336's does for these two
// modules: a testing seam exported on purpose is read by its unit test, and this
// rule is about an export read by nobody on either side.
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

// The names a module exports, from its `export` lines and its `export { ... }`
// lists -- both spellings, for the reason test/module-exports.mjs gives: a
// module can re-export its whole surface through a block, and a reader that
// knows only the first form reports nothing while the block is unread.
export
function exportsOf
(text) {
  let out, m, re

  out = []
  text = uncommented(text)
  re = /export\s*\n(async\s+)?(function|let|const|var|class)\s+([A-Za-z_$][\w$]*)/g
  while ((m = re.exec(text)))
    out.push(m[ 3 ])
  re = /export\s*\{([^}]*)\}/g
  while ((m = re.exec(text)))
    m[ 1 ].split(',').forEach(part => {
                                let bits

                                bits = part.trim().split(/\s+as\s+/)
                                if (bits[ 0 ].trim().length)
                                  out.push(bits[ bits.length - 1 ].trim())
                              })
  return out.filter(n => /^[A-Za-z_$][\w$]*$/.test(n))
}

// Every `Profile.<name>` use under `dirs` except the module's own file, as a
// Set. A commented-out use is not a use, which `uncommented` already gives.
export
function profileUses
(dirs) {
  let out, files

  out = new Set()
  files = []
  dirs.forEach(d => walk(Path.join(root, d), files))
  files.forEach(f => usesIn(f, out))
  return out
}

// One file's `Profile.<name>` names added to `out`, skipping the module itself.
function usesIn
(f, out) {
  let rel, text

  rel = Path.relative(root, f)
  if (rel == Path.join('js', 'main-profile.mjs'))
    return
  text = uncommented(Fs.readFileSync(f, 'utf8'))
  for (let m of text.matchAll(/\bProfile\.([A-Za-z_$][\w$]*)/g))
    out.add(m[ 1 ])
}

function walk
(dir, out) {
  if (Fs.existsSync(dir) == 0)
    return
  Fs.readdirSync(dir).forEach(name => pushEntry(dir, name, out))
}

function pushEntry
(dir, name, out) {
  let p

  p = Path.join(dir, name)
  if (Fs.statSync(p).isDirectory()) {
    if ([ 'lib', 'node_modules', 'init' ].includes(name) || name.startsWith('.'))
      return
    walk(p, out)
    return
  }
  if (name.endsWith('.mjs'))
    out.push(p)
}

// The names in `names` that nothing outside the module reads. Both export
// spellings are compared, so `init` (named from js/main.mjs) and `hist` (read as
// `Profile.hist.add` in js/main-browse.mjs) are live while `initHist`, called
// only from the module's own `init`, is not: a call from inside is not a caller
// of the surface.
export
function unreached
(names, used) {
  return names.filter(name => used.has(name) == 0).sort()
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

// The export rule against the real module: every name it exports is named
// outside it.
function treeExportsAreReached
() {
  let bad

  bad = unreached(exportsOf(read('js/main-profile.mjs')),
                  profileUses([ 'js', 'ext', 'bin', 'test' ]))
  deepEqual(bad, [], 'exports no caller outside the module can reach: ' + bad.join(', '))
}

// The scan has to see the export list and the callers, or "clean" means nothing:
// `init` is named from js/main.mjs, and `hist` is read as `Profile.hist.add`.
// A call from inside the module is not a caller, which is the difference between
// `init` (live) and `initHist` (a piece of `init`).
function scanSeesBothSides
() {
  let text

  text = 'export\nfunction init\n() { initHist() }\nexport\nfunction initHist\n() {}\n'
  deepEqual(exportsOf(text), [ 'init', 'initHist' ], 'both exports are read')
  deepEqual(profileUses([ 'js' ]).has('init'), true, 'the caller outside is read')
  deepEqual(profileUses([ 'js' ]).has('initHist'), false, 'a call from inside is not a caller')
  deepEqual(unreached([ 'init', 'initHist' ], new Set([ 'init' ])), [ 'initHist' ],
            'the export only its own init calls is still dead')
}

// A planted copy of the defect is caught and named, so the rule is shown able to
// fail rather than only ever passing: `onSave` is exported and named nowhere,
// which is exactly th22's leftover.
function plantedDeadExportIsCaught
() {
  let text

  text = 'export\nfunction onSave\n(e, ch, args) { return {} }\n'
  deepEqual(unreached(exportsOf(text), new Set()), [ 'onSave' ],
            'an export with no caller is caught')
  deepEqual(unreached(exportsOf('export { onSave as saved }\n'), new Set()), [ 'saved' ],
            'the block spelling is read under its exported name')
}

test('members', 'the literal members are read in order', membersAreRead)
test('members', 'a member named in a comment is not a member', commentIsNotAMember)
test('routes', 'the onAcmd arms are read as store.member', routeIsRead)
test('args', 'a call is counted by its top-level arguments', plantedArgsAreCounted)
test('arity', 'a planted two-placeholder statement with one value is caught', plantedArityIsCaught)
test('route', 'every profile store member is routed by an onAcmd arm', treeIsRouted)
test('arity', 'a prepared statement is given one value per placeholder', treeArityIsRight)
test('exports', 'every export of js/main-profile.mjs is named outside it', treeExportsAreReached)
test('exports', 'the export scan reads the list and the callers', scanSeesBothSides)
test('exports', 'a planted dead export is caught and named', plantedDeadExportIsCaught)

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ], () => group[ 1 ].forEach(t => globalThis.it(t.name, t.cb))))
