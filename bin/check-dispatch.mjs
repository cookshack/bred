#!/usr/bin/env node

// Three mechanical invariants over the UI's dispatch surface, in the shape
// bin/check-layering.mjs established: enumerate the surface, diff it, print
// the offending value and its file, exit non-zero on the first real break.
//
// All three exist because the failure is silent. `Cmd.get` returns nothing for
// an unknown name and `Cmd.run` only warns, so a renamed command is a dead
// click or a dead key that no test notices. A `data-run` value with no command
// is the same defect one layer out -- and `data-after`/`data-afteraux` name a
// command exactly the same way, since `Em.originalHandle` runs them with
// `Cmd.run` after the `data-run` command and after `data-runaux` respectively.
//
// A key bound with `Em.on(key, 'command')` is that defect in its worst form:
// the click at least reaches `Cmd.run` and warns, while a dead key reports only
// once, at the moment somebody presses it.
//
// A menu spec entry is that defect one layer further out again: the row is
// built from a label, and `MenuCommon.item` derives the command from the label
// when the entry names none, so a label that is not also a command name makes a
// menu item that `fill()` can only disable. `'Save As...'` was that item: it
// asked for `Save As...` while `js/ed.mjs` registers `Save As`. The literal
// `data-run` scan cannot see it, because the value is built from a spec array
// rather than written down.
//
// The names are compared after `canon()`, which is what `Cmd.add` and `Cmd.get`
// both use: trim, split on spaces, capitalise each word. A grep that skips this
// step reports `Save` as missing when `save` is registered, which is exactly the
// mistake that made an earlier survey of this surface read 12 dead values
// instead of 0.
//
// This is a `check`, not a `hunt`: its deliverable is "still zero". It files
// nothing when it passes. See doc/Loop-workers.md's "hunt versus check".

import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

// The same normalisation Cmd.add/Cmd.get apply, so a name is compared the way
// it is looked up. Kept in step with js/cmd.mjs's canon().
export
function canon
(name) {
  let words, out, i

  if ((typeof name == 'string') == 0)
    return ''
  if (name.trim().length == 0)
    return ''
  words = name.trim().split(' ')
  out = []
  i = 0

  while (i < words.length) {
    out.push(words[ i ].charAt(0).toUpperCase() + words[ i ].slice(1))
    i += 1
  }

  return out.join(' ')
}

function walk
(dir, out, skip) {
  let names

  if (Fs.existsSync(dir) == 0)
    return
  names = Fs.readdirSync(dir)
  names.forEach(name => visit(dir, out, skip, name))
}

function visit
(dir, out, skip, name) {
  let path

  path = Path.join(dir, name)
  if (Fs.lstatSync(path).isDirectory()) {
    if (skip.includes(name) || name.startsWith('.'))
      return
    walk(path, out, skip)
    return
  }
  if (name.endsWith('.mjs'))
    out.push(path)
}

export
function collect
(root) {
  let files

  files = []
  walk(Path.join(root, 'js'), files, [ 'lib', 'node_modules', 'init' ])
  walk(Path.join(root, 'ext'), files, [ 'lib', 'node_modules', 'init' ])
  // Report paths the way a reader types them: relative to the repository, as
  // check-layering does, rather than as the worktree they happened to live in.
  return files.map(f => Path.relative(root, f))
}

// Mode commands are registered as `<canonical mode key> mode`, so a mode's own
// commands are not literals at the Cmd.add call site. Without this, every
// `data-run` that names a mode command would read as dead.
function modeCommands
(text) {
  let out, re, m

  out = []
  // The regex is hoisted: a literal inside the loop would be a fresh object
  // each time, so lastIndex could never advance and this would spin forever.
  re = /Mode\.add\(\s*'([^']+)'/g
  while ((m = re.exec(text)))
    out.push(canon(m[ 1 ]) + ' Mode')
  return out
}

export
function scan
(root, files) {
  let res

  res = { registered: new Map(),
          runNames: new Map(),
          dataRun: new Map(),
          menuNames: new Map(),
          emNames: new Map() }
  files.forEach(file => readOne(res, root, file))
  return res
}

function readOne
(res, root, file) {
  let text

  text = Fs.readFileSync(Path.join(root, file), 'utf8')
  collectInto(res.registered, text, /Cmd\.add\(\s*'([^']+)'/g, file)
  collectInto(res.runNames, text, /Cmd\.(?:run|exec)\(\s*'([^']+)'/g, file)
  // `data-after` and `data-afteraux` are commands too: `Em.originalHandle` runs
  // them with `Cmd.run` right after the `data-run` command and the
  // `data-runaux` one. Reading only `data-run(?:aux)?` left a renamed after
  // command unchecked, which is the same silent dead click as a dead data-run.
  // The attribute is kept with the file so the message can name which one to fix.
  collectData(res.dataRun, text, file)
  emBindings(text).forEach(b => addName(res.emNames, canon(b.cmd), file, b.key))
  modeCommands(text).forEach(name => addName(res.registered, name, file))
  menuEntries(text).forEach(name => addName(res.menuNames, canon(name), file))
}

// The four attributes whose value is a command name: `data-run`/`data-runaux`
// on the click, and `data-after`/`data-afteraux` on the command that runs after
// it. The attribute is stored beside the file so a failure names the one to fix.
function collectData
(map, text, file) {
  let m, re

  re = /'(data-(?:run|after)(?:aux)?)':\s*'([^']+)'/g
  while ((m = re.exec(text)))
    addName(map, canon(m[ 2 ]), file + ' as ' + m[ 1 ])
}

// `Em.on(key, 'command')` is the third way the code dispatches a command, and
// the one that fails worst: `Cmd.run` only warns and a `data-run` is a dead
// click, but a key bound to a renamed command is reported once, at the moment
// the key is pressed. The mode argument is deliberately ignored -- it is an
// expression as often as a literal, and deciding which of a mode's commands a
// bare string resolves to is a judgement this check does not make. A name
// registered anywhere is not this rule's to call dead.
function emBindings
(text) {
  let out, re, m

  out = []
  // The sequence is usually a literal, but `String.fromCharCode(i)` is the
  // tree's way of binding every printable key, so the second argument is what
  // identifies a binding either way.
  re = /Em\.on\(\s*(('[^']*'|"[^"]*"|[A-Za-z_$][\w$]*\([^)]*\)))\s*,\s*'([^']+)'/g
  while ((m = re.exec(text)))
    out.push({ key: m[ 2 ].replace(/^['"]|['"]$/g, '') || m[ 1 ], cmd: m[ 3 ] })
  return out
}

// A menu entry names the command it dispatches either with `cmd` or, when it
// names none, with its own label lowercased -- `MenuCommon.item` does exactly
// that (`cmd = cmd || name.toLowerCase()`), and `itemsEl` reads a bare string as
// a label and an object as { name, cmd }. So an entry is checked by its `cmd`
// when it has one and by its label when it does not; `{ line: 1 }` is a
// separator and dispatches nothing.
//
// The label is lowercased before `canon()` because that is what the menu does:
// `'Save As...'` looks up `save as...`, not `Save As...`.
function menuEntries
(text) {
  let out

  out = []
  specArrays(text).forEach(entries => entries.forEach(entry => {
                                                        let name

                                                        name = entryCommand(entry.text)
                                                        if (name)
                                                          out.push(name)
                                                      }))
  // `Menu.add(parent, entry)` appends one entry of the same shape to a menu the
  // spec built, so an extension's row is checked by the same rule. It is the
  // only other way an entry reaches a menu.
  return out.concat(addEntries(text))
}

// The command-entry arrays a menu spec holds: `spec: [ { name: 'File',
// items: [ ... ] }, ... ]`. The scan is anchored on the spec array because
// `items:` is not unique to a menu -- `js/man-parse.mjs` names a list block's
// children `items:` and `ext/query` names a JSON schema field the same way --
// so only the `items:` inside a spec's own sections are read.
function specArrays
(text) {
  let out, re, m

  out = []
  re = /\bspec:\s*\[/g
  while ((m = re.exec(text))) {
    let sections, i

    sections = matchArray(text, m.index + m[ 0 ].length - 1).elements
    i = 0
    while (i < sections.length) {
      let at

      at = itemsArrayAt(sections[ i ])
      if (at >= 0)
        out.push(matchArray(text, sections[ i ].start + at).elements)
      i += 1
    }
  }
  return out
}

// The offset of the `[` of a section's `items:` array, or -1 when the section
// has none.
function itemsArrayAt
(section) {
  let m

  m = /\bitems:\s*\[/.exec(section.text)
  return m == undefined ? -1 : m.index + m[ 0 ].length - 1
}

// `Menu.add('Help', { name: 'x', cmd: 'y' })` and
// `Menu.add('Help', 'Label')`: the second argument is one entry.
function addEntries
(text) {
  let out, re, m

  out = []
  re = /Menu\.add\(\s*'[^']*'\s*,\s*(\{[^}]*\}|'[^']*')/g
  while ((m = re.exec(text))) {
    let name

    name = entryCommand(m[ 1 ])
    if (name)
      out.push(name)
  }
  return out
}

// The top-level elements of the array literal that starts at `at`, each as its
// trimmed source and the offset it starts at, with the index of the closing
// bracket. Commas inside a string, a nested collection or a comment do not
// divide elements; a commented-out element is not one at all, so that a line
// somebody disabled is not read as a dispatch that exists.
//
// This is not a parser. It is enough to tell one entry from the next in a
// literal the tree writes by hand, which is what a spec is.
function matchArray
(text, at) {
  let out, i, depth, quote, start

  out = []
  i = at + 1
  depth = 1
  quote = ''
  start = at + 1
  while (i < text.length) {
    let ch

    ch = text[ i ]
    if (quote) {
      if (ch == '\\')
        i += 1
      else if (ch == quote)
        quote = ''
    }
    else if ((ch == "'") || (ch == '"'))
      quote = ch
    else if (ch == '/') {
      let close

      close = commentEnd(text, i)
      if (close > i) {
        pushElement(out, text, start, i)
        start = close
        i = close
        continue
      }
    }
    else if ((ch == '[') || (ch == '{') || (ch == '('))
      depth += 1
    else if ((ch == ']') || (ch == '}') || (ch == ')')) {
      depth -= 1
      if (depth == 0) {
        pushElement(out, text, start, i)
        return { elements: out, end: i }
      }
    }
    else if ((ch == ',') && (depth == 1)) {
      pushElement(out, text, start, i)
      start = i + 1
    }
    i += 1
  }
  return { elements: out, end: text.length }
}

function pushElement
(out, text, from, to) {
  let raw, offset

  raw = text.slice(from, to)
  offset = raw.length - raw.trimStart().length
  if (raw.trim().length)
    out.push({ text: raw.trim(), start: from + offset })
}

// The index after a `//` or `/* */` comment that begins at `at`, or `at` when
// there is no comment there -- a `/` in an expression is not one.
function commentEnd
(text, at) {
  let i

  if (text.slice(at, at + 2) == '//') {
    i = text.indexOf('\n', at)
    return i < 0 ? text.length : i
  }
  if (text.slice(at, at + 2) == '/*') {
    i = text.indexOf('*/', at + 2)
    return i < 0 ? text.length : i + 2
  }
  return at
}

// The command an entry asks for, or undefined when it dispatches nothing.
function entryCommand
(entry) {
  let text

  text = entry.trim()
  if (/^'[^']*'$/.test(text) || /^"[^"]*"$/.test(text))
    return text.slice(1, text.length - 1).toLowerCase()
  if (text.startsWith('{')) {
    let cmd, name

    cmd = property(text, 'cmd')
    if (cmd)
      return cmd
    name = property(text, 'name')
    if (name)
      return name.toLowerCase()
  }
  return undefined
}

// The string value of a `key: 'value'` property in an object literal.
function property
(text, key) {
  let re, m

  re = new RegExp('(?:^|[{,\\s])' + key + ':\\s*([\'"])([^\'"]*)\\1')
  m = re.exec(text)
  return m == undefined ? undefined : m[ 2 ]
}

// `key` is only for a binding, where the reader needs to know which key does
// nothing: the map's values are message fragments, and every other caller's is
// just the file.
function addName
(map, name, file, key) {
  let frag

  if (name.length == 0)
    return
  if (map.has(name) == 0)
    map.set(name, [])
  frag = key ? file + " on '" + key + "'" : file
  if (map.get(name).includes(frag) == 0)
    map.get(name).push(frag)
}

function collectInto
(map, text, re, file) {
  let m

  re.lastIndex = 0
  while ((m = re.exec(text)))
    addName(map, canon(m[ 1 ]), file)
}

// A name is dead when the code dispatches it and nothing registers it. The map
// carries every file that writes the name, so the message can name the source
// rather than the value alone.
export
function check
(root) {
  let res, errors

  res = scan(root, collect(root))
  errors = []

  res.runNames.forEach((where, name) => {
                         if (res.registered.has(name))
                           return
                         errors.push('Cmd.run/exec "' + name + '" is not a registered command (' +
                                     where.join(', ') + ')')
                       })
  res.dataRun.forEach((where, name) => {
                        if (res.registered.has(name))
                          return
                        errors.push('data-run/after "' + name + '" is not a registered command (' +
                                    where.join(', ') + ')')
                      })
  res.menuNames.forEach((where, name) => {
                          if (res.registered.has(name))
                            return
                          errors.push('menu entry "' + name + '" is not a registered command (' +
                                      where.join(', ') + ')')
                        })
  res.emNames.forEach((where, name) => {
                        if (res.registered.has(name))
                          return
                        errors.push('Em.on "' + name + '" is not a registered command (' +
                                    where.join(', ') + ')')
                      })

  return errors
}

function main
() {
  let errors, root

  root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
  errors = check(root)
  if (errors.length == 0)
    return 0
  errors.forEach(e => console.error('dispatch: ' + e))
  return 1
}

if (process.argv[1] && (Path.resolve(process.argv[1]) == Url.fileURLToPath(import.meta.url)))
  process.exit(main())
