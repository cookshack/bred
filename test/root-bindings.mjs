import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'

// A binding written into the root map names a command every buffer must be able
// to run.
//
// `Em.mainGetActive` stacks `[ minors..., mode, parents..., root ]`, so a root
// binding is the last thing looked at and the only thing a *div* buffer (Dir,
// Welcome, Messages, the Options page) can reach: those modes bind their own
// keys, but a key they leave alone falls to the root map. `Cmd.run` resolves
// that name against the buffer's own mode stack and only then the global
// registry, so a root binding to a command that exists *only on a mode* fires
// in an Ed buffer and fails in every div buffer -- `Cmd.run` warns
// ('run missing: <name>') and the key does nothing.
//
// That was `A-%` (js/bred.mjs's `initBindings`): it named `query replace`, which
// js/ed.mjs adds on the Ed mode and nowhere else, so the key warned in Dir and
// Welcome. The rule is one sentence -- **a `Em.on(seq, 'name')` with no third
// argument must name a command that is registered with no mode** -- and it is
// the general form of ch265/ch267, which were the same defect for a key bound on
// a mode that could not see the command.
//
// The test reads the tree's source rather than importing it: the binding is
// written by a private `initBindings`, and importing the app to reach it needs
// Electron. Reading the literals is the same comparison the lookup makes at run
// time, because both spellings it accepts are literal strings. It lives in test/
// and owns no bin/ helper for the reason test/opt-read.mjs gives: the merge
// gate's red check copies only the lane's test/ files onto base, so a new bin/
// helper would fail at base on a missing import rather than on the defect.

let root, tests

tests = {}

root = Path.resolve(Path.dirname(new URL(import.meta.url).pathname), '..')

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// Every .mjs under js/ and ext/, as repository-relative paths.
function files
() {
  let out

  out = []
  ;[ 'js', 'ext' ].forEach(dir => walk(Path.join(root, dir), out))
  return out.map(f => Path.relative(root, f)).sort()
}

function walk
(dir, out) {
  if (Fs.existsSync(dir) == 0)
    return
  Fs.readdirSync(dir).forEach(name => {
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
                              })
}

// Comments are masked so a disabled line is not read as a live binding or a
// live registration. Offsets are preserved, so nothing shifts.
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

// The text from an opening `(` to its matching `)`, so an argument list is read
// as a whole rather than by a line-oriented regex: a `Cmd.add` callback is
// usually several lines, and the mode argument is at the end of it.
function callArgs
(text, open) {
  let depth, i

  depth = 0
  i = open
  while (i < text.length) {
    if (text[ i ] == '(')
      depth += 1
    else if (text[ i ] == ')') {
      depth -= 1
      if (depth == 0)
        return text.slice(open + 1, i)
    }
    i += 1
  }
  return ''
}

// Top-level arguments of an argument list: commas inside brackets, braces or
// string literals do not split.
function splitArgs
(args) {
  let out, depth, quote, cur, i

  out = []
  depth = 0
  quote = ''
  cur = ''
  i = 0
  while (i < args.length) {
    let at

    at = args[ i ]
    if (quote) {
      cur += at
      if (at == '\\') {
        cur += args[ i + 1 ] || ''
        i += 2
        continue
      }
      if (at == quote)
        quote = ''
      i += 1
      continue
    }
    if ((at == "'") || (at == '"') || (at == '`')) {
      quote = at
      cur += at
      i += 1
      continue
    }
    if ('([{'.includes(at))
      depth += 1
    else if (')]}'.includes(at))
      depth -= 1
    if ((at == ',') && (depth == 0)) {
      out.push(cur)
      cur = ''
      i += 1
      continue
    }
    cur += at
    i += 1
  }
  out.push(cur)
  return out.map(a => a.trim())
}

// A quoted string literal, or undefined for anything computed at run time.
function literal
(arg) {
  let m

  m = /^'([^']*)'$/.exec(arg)
  return m ? m[ 1 ] : undefined
}

// The normalisation Cmd.add and Cmd.get both apply: trim, split on spaces,
// capitalise each word. Kept in step with js/cmd.mjs's canon().
function canon
(name) {
  if ((name || '').trim().length == 0)
    return ''
  return name.trim().split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
}

// `{ root: [ { name, file } ], scoped: Set<string> }` over the tree's source:
// every `Em.on` with two arguments is a root binding, and every `Cmd.add` with
// three is mode-scoped. A command registered globally is one registered with
// two arguments anywhere.
function scan
() {
  let res

  res = { root: [], registered: new Set(), scoped: new Set() }
  files().forEach(file => {
                    let text

                    text = uncommented(Fs.readFileSync(Path.join(root, file), 'utf8'))
                    eachCall(text, 'Em\\.on', open => {
                                                let args

                                                args = splitArgs(callArgs(text, open))
                                                if (args.length == 2) {
                                                  args = literal(args[ 1 ])
                                                  if (args == undefined)
                                                    return
                                                  res.root.push({ name: canon(args), file })
                                                }
                                              })
                    eachCall(text, 'Cmd\\.add', open => {
                                                  let args, name

                                                  args = splitArgs(callArgs(text, open))
                                                  name = literal(args[ 0 ])
                                                  if (name == undefined)
                                                    return
                                                  // The third argument is the mode, and its
                                                  // presence is what makes the command scoped:
                                                  // `Cmd.add(name, cb, mo)` writes into `mo.cmds`,
                                                  // which only a buffer carrying that mode reaches.
                                                  if (args.length < 3)
                                                    res.registered.add(canon(name))
                                                  else
                                                    res.scoped.add(canon(name))
                                                })
                  })
  return res
}

function eachCall
(text, nameRe, cb) {
  let re, m

  re = new RegExp(nameRe + '\\(', 'g')
  while ((m = re.exec(text)))
    cb(m.index + m[ 0 ].length - 1)
}

// Every root binding whose command is registered only on a mode. That is the
// defect: the key resolves in the root map for every buffer, and a div buffer
// has no way to find the command.
function unreachable
() {
  let res

  res = scan()
  return res.root.filter(b => (res.registered.has(b.name) == 0) && res.scoped.has(b.name))
}

// The scan has to see both sides, or "clean" means nothing. `bury` is an
// ordinary root binding, and `query replace` is registered only on a mode. This
// asserts the reader works and not that a particular defect is present: the
// assertions below are what the fix turns green.
function scanSeesTheTree
() {
  let res

  res = scan()
  equal(res.root.length > 50, true, 'the root map is read')
  equal(res.root.some(b => b.name == 'Bury'), true, 'an ordinary root binding is read')
  equal(res.registered.has('Bury'), true, 'an ordinary global command is read')
  equal(res.registered.has('Query Replace'), false,
        'a mode-scoped command is not mistaken for a global one')
  equal(res.scoped.has('Query Replace'), true, 'its mode-scoped registration is read')
}

test('root bindings', 'the scan reads root bindings and both registration shapes',
     scanSeesTheTree)

function realTreeIsReachable
() {
  let bad

  bad = unreachable()
  equal(bad.length, 0,
        'every root binding names a command registered with no mode; these name a ' +
        'command only a mode registers, so a div buffer cannot run them: ' +
        bad.map(b => b.name + ' (' + b.file + ')').join(', '))
}

test('root bindings', 'every root binding reaches a command a div buffer can run',
     realTreeIsReachable)

// A planted copy of the defect is caught and named, so this rule is shown to be
// able to fail rather than only ever passing.
function plantedIsCaught
() {
  let res, bad

  res = { root: [ { name: 'Query Replace', file: 'js/bred.mjs' } ],
          registered: new Set([ 'Bury' ]),
          scoped: new Set([ 'Query Replace' ]) }
  bad = res.root.filter(b => (res.registered.has(b.name) == 0) && res.scoped.has(b.name))
  equal(bad.length, 1, 'a root binding to a mode-only command is caught')
  equal(bad[ 0 ].name, 'Query Replace', 'the binding this rule was written for')
}

test('root bindings', 'a planted root binding to a mode-only command is caught',
     plantedIsCaught)

// The fix must keep the key, on the mode that owns the command: deleting the
// binding would satisfy the rule above while taking A-% away from Ed buffers,
// where it works today.
function queryReplaceKept
() {
  let res

  res = scan()
  equal(res.root.some(b => b.name == 'Query Replace'), false,
        'A-% is no longer a root binding')
  equal(boundOn('Query Replace') ? 1 : 0, 1,
        'A-% still names query replace, on a mode that registers it')
}

// Every `Em.on` with three arguments whose command is `name`, as the mode
// argument it was given.
function boundOn
(name) {
  let out

  out = []
  files().forEach(file => {
                    let text

                    text = uncommented(Fs.readFileSync(Path.join(root, file), 'utf8'))
                    eachCall(text, 'Em\\.on', open => {
                                                let args

                                                args = splitArgs(callArgs(text, open))
                                                if (args.length < 3)
                                                  return
                                                if (canon(literal(args[ 1 ])) == name)
                                                  out.push({ file, mode: args[ 2 ] })
                                              })
                  })
  return out.length > 0
}

test('root bindings', 'A-% still runs query replace from an Ed buffer',
     queryReplaceKept)

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
