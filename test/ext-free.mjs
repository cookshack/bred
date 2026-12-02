import { deepEqual, equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import { fileURLToPath } from 'node:url'

// An extension's free() must take back the commands its init() registered on
// the GLOBAL registry (Cmd.add with no mode): Ext.remove deletes the module and
// hands it `free`, but the command object outlives both, so the command still
// runs against a mode that no longer exists. A command added on a mode is a
// different case -- it goes with the mode -- so the rule does not ask free() to
// remove it, and must not: Cmd.remove deletes by name from the global registry
// and every mode, so removing a mode command called 'line start' would take
// core's with it.
//
// The rule is therefore: every literal name handed to a two-argument Cmd.add
// must be handed to Cmd.remove in the same file's free(), and every Cmd.remove
// in free() must name a command that file registers, since a stray remove is a
// typo that eats a core command. Both directions are scans over the source,
// because these extensions cannot be initialised without a real browser: their
// init() wants Buf, Ed, Prompt and a DOM, not a registry.
//
// The same rule covers a mode, one layer in. `Mode.add` registers the mode and
// the global '<key> mode' command, and nothing else takes either back:
// `Cmd.removeOwned` walks commands and never a mode, and a mode's own `cmds`
// live on the object, so a free() that forgets `Mode.remove` leaves an unloaded
// extension's mode reachable and its '<key> mode' command in the list. A file
// with no free() at all is outside this rule -- there is no teardown to be
// incomplete -- so the scan only asks a file that defines one.

let tests, root, exts

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}
root = Path.join(Path.dirname(fileURLToPath(import.meta.url)), '..')
exts = [ 'assist', 'hex', 'rich', 'search-files', 'spell', 'step', 'query' ]

function skipString
(text, i) {
  let q

  q = text[ i ]
  i += 1
  while (i < text.length)
    if (text[ i ] == '\\')
      i += 2
    else if (text[ i ] == q)
      return i + 1
    else
      i += 1
  return i
}

function lineEnd
(text, i) {
  let nl

  nl = text.indexOf('\n', i)
  return (nl < 0) ? text.length : nl
}

function blockEnd
(text, i) {
  let end

  end = text.indexOf('*/', i + 2)
  return (end < 0) ? text.length : end + 2
}

// The top-level arguments of the call whose '(' is at `open`, and the index just
// past its ')'. `end` 0 means the parentheses never closed: a truncated file
// ends the scan rather than throwing.
function argsOf
(text, open) {
  let args, start, i, depth

  args = []
  depth = 0
  start = open + 1
  i = open
  while (i < text.length) {
    let c

    c = text[ i ]
    if ((c == "'") || (c == '"'))
      i = skipString(text, i)
    else if (text.startsWith('//', i))
      i = lineEnd(text, i)
    else if (text.startsWith('/*', i))
      i = blockEnd(text, i)
    else if ((c == '(') || (c == '[') || (c == '{')) {
      depth += 1
      i += 1
    }
    else if ((c == ')') || (c == ']') || (c == '}')) {
      depth -= 1
      if (depth == 0) {
        args.push(text.slice(start, i))
        return { end: i + 1, args: args.map(a => a.trim()) }
      }
      i += 1
    }
    else if ((c == ',') && (depth == 1)) {
      args.push(text.slice(start, i))
      start = i + 1
      i += 1
    }
    else
      i += 1
  }
  return { end: 0, args: [] }
}

// Every `<ns>.<which>(...)` call in the source, with comments and strings
// skipped so a commented-out call, or a help line quoting one, is not counted.
// `ns` defaults to Cmd, which is what the command rules read.
function calls
(text, which, ns) {
  let out, i, needle

  out = []
  needle = (ns || 'Cmd') + '.' + which + '('
  i = 0
  while (i < text.length)
    if (text.startsWith('//', i))
      i = lineEnd(text, i)
    else if (text.startsWith('/*', i))
      i = blockEnd(text, i)
    else if ((text[ i ] == "'") || (text[ i ] == '"'))
      i = skipString(text, i)
    else if (text.startsWith(needle, i)) {
      let res

      res = argsOf(text, i + needle.length - 1)
      if (res.end == 0)
        i = text.length
      else {
        out.push({ line: text.slice(0, i).split('\n').length, args: res.args })
        i = res.end
      }
    }
    else
      i += 1
  return out
}

function quoted
(text) {
  let body

  body = text.trim()
  if (body.length < 2)
    return undefined
  if ((body[ 0 ] == "'") && (body.at(-1) == "'"))
    return body.slice(1, -1).split("\\'").join("'")
  if ((body[ 0 ] == '"') && (body.at(-1) == '"'))
    return body.slice(1, -1).split('\\"').join('"')
  return undefined
}

// A command is global when Cmd.add got two arguments: the name and the
// callback. A third argument is the mode the command lives on.
function globals
(text) {
  let out

  out = []
  for (let c of calls(text, 'add')) {
    let name

    name = (c.args.length == 2) ? quoted(c.args[ 0 ]) : undefined
    if (name == undefined)
      continue
    out.push(name)
  }
  return out
}

function added
(text) {
  let out

  out = []
  for (let c of calls(text, 'add')) {
    let name

    name = quoted(c.args[ 0 ])
    if (name == undefined)
      continue
    out.push(name)
  }
  return out
}

function removed
(text) {
  let out

  out = []
  for (let c of calls(text, 'remove')) {
    let name

    name = quoted(c.args[ 0 ])
    if (name == undefined)
      continue
    out.push(name)
  }
  return out
}

// `free()` runs from its opening brace to the matching one; slicing to the end
// of the file would count the next function's Cmd.remove as free's.
function freeBody
(text) {
  let m, depth, i

  m = /function\s+free\s*\(\s*\)\s*\{/.exec(text)
  if (m == undefined)
    return ''
  depth = 0
  i = m.index + m[ 0 ].length - 1
  while (i < text.length) {
    let c

    c = text[ i ]
    if ((c == "'") || (c == '"'))
      i = skipString(text, i)
    else if (text.startsWith('//', i))
      i = lineEnd(text, i)
    else if (text.startsWith('/*', i))
      i = blockEnd(text, i)
    else if (c == '{') {
      depth += 1
      i += 1
    }
    else if (c == '}') {
      depth -= 1
      i += 1
      if (depth == 0)
        return text.slice(m.index + m[ 0 ].length, i - 1)
    }
    else
      i += 1
  }
  return text.slice(m.index + m[ 0 ].length)
}

function extPath
(name) {
  return Path.join(root, 'ext', name, name + '.mjs')
}

function extSource
(name) {
  return Fs.readFileSync(extPath(name), 'utf8')
}

function leftovers
(name) {
  let text, out, gone

  text = extSource(name)
  gone = removed(freeBody(text))
  out = globals(text).filter(c => gone.includes(c) == 0)
  return out.map(c => 'ext/' + name + '/' + name + '.mjs: ' + c)
}

function strays
(name) {
  let text, out, have

  text = extSource(name)
  have = added(text)
  out = removed(freeBody(text)).filter(c => have.includes(c) == 0)
  return out.map(c => 'ext/' + name + '/' + name + '.mjs: ' + c)
}

function hasFree
(text) {
  return /function\s+free\s*\(\s*\)/.test(text)
}

function modesAdded
(text) {
  let out

  out = []
  for (let c of calls(text, 'add', 'Mode')) {
    let name

    name = quoted(c.args[ 0 ])
    if (name == undefined)
      continue
    out.push(name)
  }
  return out
}

function modesRemoved
(text) {
  let out

  out = []
  for (let c of calls(text, 'remove', 'Mode')) {
    let name

    name = quoted(c.args[ 0 ])
    if (name == undefined)
      continue
    out.push(name)
  }
  return out
}

function modesNotRemoved
(text) {
  let gone

  if (hasFree(text) == 0)
    return []
  gone = modesRemoved(freeBody(text))
  return modesAdded(text).filter(m => gone.includes(m) == 0)
}

function modeLeftovers
(name) {
  return modesNotRemoved(extSource(name))
    .map(m => 'ext/' + name + '/' + name + '.mjs: ' + m)
}

function modeStrays
(name) {
  return modesExtra(extSource(name))
    .map(m => 'ext/' + name + '/' + name + '.mjs: ' + m)
}

function modesExtra
(text) {
  let out, have

  if (hasFree(text) == 0)
    return []
  have = modesAdded(text)
  out = modesRemoved(freeBody(text)).filter(m => have.includes(m) == 0)
  return out
}

test('free', 'a global command left registered after free',
     () => {
       let bad

       bad = []
       for (let name of exts)
         bad = bad.concat(leftovers(name))
       deepEqual(bad, [], 'free() does not remove: ' + bad.join('; '))
     })

test('free', 'a remove in free names no command the file adds',
     () => {
       let bad

       bad = []
       for (let name of exts)
         bad = bad.concat(strays(name))
       deepEqual(bad, [], 'free() removes a name init() never adds: ' + bad.join('; '))
     })

test('free', 'a mode left registered after free',
     () => {
       let bad

       bad = []
       for (let name of exts)
         bad = bad.concat(modeLeftovers(name))
       deepEqual(bad, [], 'free() does not remove: ' + bad.join('; '))
     })

test('free', 'a Mode.remove in free names no mode the file adds',
     () => {
       let bad

       bad = []
       for (let name of exts)
         bad = bad.concat(modeStrays(name))
       deepEqual(bad, [], 'free() removes a mode init() never adds: ' + bad.join('; '))
     })

test('scan', 'a two-argument add is global and a three-argument one is not',
     () => {
       let text

       text = "function init() {\n  Cmd.add('one', fn)\n  Cmd.add('two', fn, mo)\n}\n"
       deepEqual(globals(text), [ 'one' ])
       deepEqual(added(text), [ 'one', 'two' ])
     })

test('scan', 'a leftover is reported and a mode remove does not clear it',
     () => {
       let text, left

       text = "function init() {\n  Cmd.add('one', fn)\n  Cmd.add('two', fn, mo)\n}\n" +
              "function free() {\n  Cmd.remove('two')\n}\n"
       left = globals(text).filter(c => removed(freeBody(text)).includes(c) == 0)
       deepEqual(left, [ 'one' ])
     })

test('scan', 'a commented-out add and one inside a string are not counted',
     () => {
       let text

       text = "// Cmd.add('dead', fn)\n" +
              "/* Cmd.add('alsoDead', fn) */\n" +
              "let help = \"use Cmd.add('inAString', fn)\"\n" +
              "function init() {\n  Cmd.add('live', fn)\n}\n"
       deepEqual(globals(text), [ 'live' ])
     })

test('scan', 'free ends at its own brace, not at the next function',
     () => {
       let text

       text = "function free() {\n  Cmd.remove('one')\n}\n" +
              "function other() {\n  Cmd.remove('two')\n}\n"
       deepEqual(removed(freeBody(text)), [ 'one' ])
     })

test('scan', 'a mode add is undone only by Mode.remove in free',
     () => {
       let text

       text = "function init() {\n  Mode.add('Chat', { minor: 1 })\n}\n" +
              "function free() {\n  Cmd.remove('Chat')\n}\n"
       deepEqual(modesNotRemoved(text), [ 'Chat' ], 'a command remove is not a mode remove')
       text = "function init() {\n  Mode.add('Chat', { minor: 1 })\n}\n" +
              "function free() {\n  Mode.remove('Chat')\n}\n"
       deepEqual(modesNotRemoved(text), [])
     })

test('scan', 'a mode remove in free names a mode the file adds',
     () => {
       let text

       text = "function init() {\n  Mode.add('Dom', { viewInit })\n}\n" +
              "function free() {\n  Mode.remove('Dom')\n  Mode.remove('Gone')\n}\n"
       deepEqual(modesRemoved(freeBody(text)), [ 'Dom', 'Gone' ])
       deepEqual(modesExtra(text), [ 'Gone' ])
     })

test('scan', 'a file with no free is not asked to remove its modes',
     () => {
       let text

       text = "function init() {\n  Mode.add('code', { viewInit })\n}\n"
       deepEqual(modesNotRemoved(text), [])
       deepEqual(hasFree(text), false)
     })

test('scan', 'every extension is found where the test looks for it',
     () => {
       let missing

       missing = exts.filter(name => Fs.existsSync(extPath(name)) == 0)
       deepEqual(missing, [], 'missing extension sources: ' + missing.join(', '))
       equal(exts.length, 7)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ], () => group[ 1 ].forEach(t => globalThis.it(t.name, t.cb))))
