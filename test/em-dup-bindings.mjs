import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

// An event map is a table of `key -> command`, and `Em.on` writes into it with
// `ons[key] = { key, to }` (js/em.mjs). So a second `Em.on` for a key already
// bound in the *same* map does not add a binding: it replaces the first, and
// the command it named can never be reached from that key.
//
// js/vc.mjs's hub map did exactly that. Its block that says "should use view
// mode" binds `Enter` to `Shrug` beside `Tab -> Shrug`, and ten lines later the
// same map binds `Enter` to `show`, so Enter reaches `show` and the `Shrug`
// binding is dead -- while the sibling `Tab -> Shrug` still fires, which is what
// makes the dead one read as live.
//
// The rule is one sentence: **in one file, two `Em.on` calls for the same key
// on the same map must name the same command** -- the same command twice is
// redundant but harmless, two different commands is a binding the later call
// silently destroys. `js/ed.mjs` binds `Escape` to `cancel` twice and that is
// the allowed shape, so the rule is about disagreement, not repetition.
//
// The map is identified the way `Em.on` resolves its third argument: a literal
// mode object assigned by `Mode.add` is that mode's map, an `Em.make` submaps
// variable is that submap, and no third argument is the root map. Only a
// third argument naming a variable assigned earlier in the same file is read;
// anything else (a mode passed in as a parameter) is skipped rather than
// guessed, which is why `js/bred.mjs`'s `Em.on(…, …, mo)` bindings and
// `ext/ruler`'s `Em.on(…, …, ed)` are not this rule's to compare.

let root

root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')

// Every .mjs under js/ and ext/, the trees the app loads. Comments are blanked
// so a binding that is commented out is not read as a live second binding.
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
  Fs.readdirSync(dir, { withFileTypes: true }).forEach(e => {
                                                         let p

                                                         p = Path.join(dir, e.name)
                                                         if (e.isDirectory()) {
                                                           if ([ 'lib', 'node_modules', 'init' ].includes(e.name) || e.name.startsWith('.'))
                                                             return
                                                           walk(p, out)
                                                           return
                                                         }
                                                         if (e.name.endsWith('.mjs'))
                                                           out.push(p)
                                                       })
}

// Comment bodies blanked to spaces, offsets preserved, so a line number and an
// offset still mean what they did in the original.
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

// The maps a file defines before each binding, in source order: `Mode.add`
// gives `x = Mode.add('key', …)` a map per mode, and `Em.make` gives
// `x = Em.make(…)` its own submaps variable.
export
function mapsIn
(text) {
  let out

  out = []
  for (let m of text.matchAll(/([A-Za-z_$][\w$]*)\s*=\s*Mode\.add\(\s*'([^']+)'/g))
    out.push({ at: m.index,
               name: m[ 1 ],
               id: 'mode:' + m[ 2 ].toLowerCase() })
  for (let m of text.matchAll(/([A-Za-z_$][\w$]*)\s*=\s*Em\.make\(/g))
    out.push({ at: m.index,
               name: m[ 1 ],
               id: 'em:' + m[ 1 ] })
  return out
}

// Every live `Em.on(key, 'command'[, map])` in a file as
// `{ map, key, cmd, line }`. A third argument that names no map assigned
// earlier in the file is skipped: it is not this rule's to resolve.
export
function bindings
(text) {
  let out, assigns

  out = []
  assigns = mapsIn(text)
  for (let m of text.matchAll(/\bEm\.on\(\s*'([^']*)'\s*,\s*'([^']+)'\s*(?:,\s*([A-Za-z_$][\w$]*)\s*)?\)/g)) {
    let at, id, key

    at = m.index
    key = m[ 1 ]
    if (m[ 3 ] == undefined)
      id = 'root'
    else {
      let cands

      cands = assigns.filter(a => (a.name == m[ 3 ]) && (a.at < at))
      if (cands.length == 0)
        continue
      id = cands[ cands.length - 1 ].id
    }
    out.push({ map: id,
               key,
               cmd: m[ 2 ],
               line: text.slice(0, at).split('\n').length })
  }
  return out
}

// The clashes: for each map and key, the pairs of bindings that name different
// commands. Same command twice is not a clash, so a deliberate re-bind of one
// key to one command does not report.
export
function clashes
(file, text) {
  let by, out

  by = new Map()
  bindings(uncommented(text)).forEach(b => {
                                        let id

                                        id = b.map + '\u0000' + b.key
                                        if (by.has(id) == 0)
                                          by.set(id, [])
                                        by.get(id).push(b)
                                      })
  out = []
  by.forEach(arr => {
               if (new Set(arr.map(b => b.cmd.toLowerCase())).size > 1)
                 out.push({ map: arr[ 0 ].map,
                            key: arr[ 0 ].key,
                            bindings: arr.map(b => ({ cmd: b.cmd, at: file + ':' + b.line })) })
             })
  return out
}

// Every clash in the tree -- what the tree gate below asserts is empty.
export
function treeClashes
() {
  let out

  out = []
  files().forEach(file => {
                    let text

                    text = Fs.readFileSync(Path.join(root, file), 'utf8')
                    clashes(file, text).forEach(c => out.push(c))
                  })
  return out
}

// A planted clash is caught, so this rule is shown able to fail rather than
// only ever passing: the same map binds Enter to two commands.
function plantedIsCaught
() {
  let src, got

  src = [ 'function init',
          '() {',
          '  let mo',
          '',
          "  mo = Mode.add('Hub', {})",
          "  Em.on('Enter', 'Shrug', mo)",
          "  Em.on('Tab', 'Shrug', mo)",
          "  Em.on('Enter', 'show', mo)",
          '}' ].join('\n')
  got = clashes('x.mjs', src)
  equal(got.length, 1, 'the clashing key is reported')
  equal(got[ 0 ].key, 'Enter', 'the key is named')
  equal(got[ 0 ].bindings.map(b => b.cmd).join(','), 'Shrug,show', 'both commands are named')
}

// Two bindings for one key that name the same command are not a clash: that is
// what js/ed.mjs does with Escape, and a rule that reported it would have to be
// ignored on the tree it runs against.
function sameCommandIsFine
() {
  let src

  src = [ 'function init',
          '() {',
          '  let mo',
          '',
          "  mo = Mode.add('Ed', {})",
          "  Em.on('Escape', 'cancel', mo)",
          "  Em.on('Escape', 'cancel', mo)",
          '}' ].join('\n')
  equal(clashes('x.mjs', src).length, 0)
}

// Different maps may bind one key to different commands: a mode's Enter and the
// root map's Enter are different maps, which is how the whole app works.
function differentMapsAreFine
() {
  let src

  src = [ 'function init',
          '() {',
          '  let mo',
          '',
          "  mo = Mode.add('Hub', {})",
          "  Em.on('Enter', 'show', mo)",
          "  Em.on('Enter', 'open buffer')",
          '}' ].join('\n')
  equal(clashes('x.mjs', src).length, 0)
}

// A commented-out binding is not a binding.
function commentsDoNotCount
() {
  let src

  src = [ 'function init',
          '() {',
          '  let mo',
          '',
          "  mo = Mode.add('Hub', {})",
          "  Em.on('Enter', 'Shrug', mo)",
          "  //Em.on('Enter', 'show', mo)",
          '}' ].join('\n')
  equal(clashes('x.mjs', src).length, 0)
}

let tests

tests = {}

function test
(group, name, cb) {
  tests[ group ] = tests[ group ] || []
  tests[ group ].push({ name, cb })
}

test('em dup bindings', 'a planted same-map clash is caught', plantedIsCaught)
test('em dup bindings', 'one key bound twice to one command is not a clash', sameCommandIsFine)
test('em dup bindings', 'the same key in two maps is not a clash', differentMapsAreFine)
test('em dup bindings', 'a commented-out binding is not a binding', commentsDoNotCount)
test('em dup bindings', 'no map binds one key to two different commands', () => {
                                                                            let bad

                                                                            bad = treeClashes()
                                                                            equal(bad.length, 0, bad.map(c => c.map + ' ' + c.key + ': ' +
                                        c.bindings.map(b => b.cmd + ' (' + b.at + ')').join(' vs ')).join('\n'))
                                                                          })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
