#!/usr/bin/env node

// Two mechanical invariants over the UI's dispatch surface, in the shape
// bin/check-layering.mjs established: enumerate the surface, diff it, print
// the offending value and its file, exit non-zero on the first real break.
//
// Both exist because the failure is silent. `Cmd.get` returns nothing for an
// unknown name and `Cmd.run` only warns, so a renamed command is a dead click
// or a dead key that no test notices. A `data-run` value with no command is the
// same defect one layer out.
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
  if (Fs.statSync(path).isDirectory()) {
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
  walk(Path.join(root, 'js'), files, [ 'lib', 'node_modules' ])
  walk(Path.join(root, 'ext'), files, [ 'lib', 'node_modules' ])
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

  res = { registered: new Map(), runNames: new Map(), dataRun: new Map() }
  files.forEach(file => readOne(res, root, file))
  return res
}

function readOne
(res, root, file) {
  let text

  text = Fs.readFileSync(Path.join(root, file), 'utf8')
  collectInto(res.registered, text, /Cmd\.add\(\s*'([^']+)'/g, file)
  collectInto(res.runNames, text, /Cmd\.(?:run|exec)\(\s*'([^']+)'/g, file)
  collectInto(res.dataRun, text, /'data-run(?:aux)?':\s*'([^']+)'/g, file)
  modeCommands(text).forEach(name => addName(res.registered, name, file))
}

function addName
(map, name, file) {
  if (name.length == 0)
    return
  if (map.has(name) == 0)
    map.set(name, [])
  if (map.get(name).includes(file) == 0)
    map.get(name).push(file)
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
                        errors.push('data-run "' + name + '" is not a registered command (' +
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
