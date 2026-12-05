import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

// An object literal that names the same key twice has a dead first entry: the
// later member wins, and the earlier one plus any comment above it describe a
// value the program never reads. That is ch343's shape one language over --
// there it was `left` declared twice in one CSS block, here it is `Aq` twice in
// the same table -- and the mechanism is the same in both: the last one applies,
// so the earlier one is unreachable and nothing warns.
//
// js/man-parse.mjs's predefinedStrings did exactly that. `'Aq': '’'` sat at
// line 36 beside the other quote names and again at line 83 after `Sq`, which
// is also `’`. An object literal keeps the last value, so the entry at 36 could
// never be read -- and because both values happen to be the same character the
// duplicate is invisible in rendered output as well, which is what let it sit
// there.
//
// The rule is one sentence: **no object literal in js/ or ext/ names the same
// data key twice.** It is checked across both trees because the app loads both,
// and because the defect is in the literal, not in one file.
//
// Three things are deliberately not this rule:
//
//   - a `get`/`set` pair (`get row()` beside `set row(v)`) is two accessors for
//     one property, not a duplicate, and neither has a colon so neither is read
//     as a key;
//   - a shorthand member (`{ a, b }`) carries no `key:` for this scan to read,
//     so a literal that is all shorthand is outside the surface;
//   - an object literal inside a template literal's `${ }` is skipped, because
//     the scanner steps over a backtick as a string.
//
// The count is asserted > 0 first: a scan that parsed no literals would
// otherwise pass over the whole tree and report nothing.

let root, tests

tests = {}

root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')

function test
(group, name, cb) {
  tests[ group ] = tests[ group ] || []
  tests[ group ].push({ name, cb })
}

function walk
(dir, out) {
  if (Fs.existsSync(dir) == 0)
    return
  Fs.readdirSync(dir, { withFileTypes: true }).forEach(e => {
                                                         let p

                                                         p = Path.join(dir, e.name)
                                                         if (e.isDirectory()) {
                                                           // `ext/init` is the user's own startup
                                                           // extension: its module is normally a
                                                           // symlink into a private checkout, absent
                                                           // here.
                                                           if ([ 'lib', 'node_modules', 'init' ].includes(e.name) || e.name.startsWith('.'))
                                                             return
                                                           walk(p, out)
                                                           return
                                                         }
                                                         if (e.name.endsWith('.mjs'))
                                                           out.push(p)
                                                       })
}

function files
() {
  let out

  out = []
  walk(Path.join(root, 'js'), out)
  walk(Path.join(root, 'ext'), out)
  return out.map(f => Path.relative(root, f)).sort()
}

// Comments blanked to spaces, offsets and newlines preserved, so the line a
// failure names is the line in the real file. A block comment's terminator is
// blanked too, so the two characters of `*/` cannot be read as an operator.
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

// The index just past the string that starts at `i`, so its own braces, commas
// and colons are never read as structure.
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

// `name:`, `'name':` or `"name":` at `i`, or undefined where what starts there
// is not a member with a value.
function keyAt
(text, i) {
  let m

  m = /^(?:'([^'\\]*)'|"([^"\\]*)"|([A-Za-z_$][\w$]*)|(\d+))\s*:/.exec(text.slice(i, i + 200))
  if (m == undefined)
    return undefined
  return { name: (m[ 1 ] ?? m[ 2 ] ?? m[ 3 ] ?? m[ 4 ]),
           length: m[ 0 ].length }
}

// Is the `{` at `open` an object literal, or does it open a statement block?
// The last significant character decides: after `=`, `(`, `,`, `:`, `[` or `=>`
// it is a literal, and after `return`/`typeof`/`case`/`await` it is too; after
// `)`, `else`, `try`, `do` or `;` it is a block. A block is skipped because a
// block's `case x:` labels and its `default:` are not object members.
function literalAt
(text, open) {
  let j, c, m

  j = open - 1
  while ((j >= 0) && /\s/.test(text[ j ]))
    j -= 1
  if (j < 0)
    return 1
  c = text[ j ]
  if ('=(,:['.includes(c) || (c == '>'))
    return 1
  m = /([A-Za-z_$][\w$]*)$/.exec(text.slice(Math.max(0, j - 10), j + 1))
  if (m)
    return [ 'return', 'typeof', 'in', 'of', 'case', 'yield', 'await' ].includes(m[ 1 ]) ? 1 : 0
  return 0
}

// The `key: value` members at the top level of the literal whose `{` is at
// `open`, and where the literal ends. A member is a key at group depth 0
// directly after the `{` or a `,`, which is what keeps a getter's parameter
// list and a nested literal's keys out of this list -- the nested literal is
// scanned as its own group.
function members
(text, open) {
  let keys, i, depth

  keys = []
  i = open + 1
  depth = 0
  while (i < text.length) {
    let ch

    ch = text[ i ]
    if ((depth == 0) && (/[\s,]/.test(ch))) {
      i += 1
      continue
    }
    if (depth == 0) {
      let k

      k = keyAt(text, i)
      if (k) {
        keys.push({ name: k.name, at: i })
        i += k.length
        // Step over the value to the next depth-0 comma or the closing brace.
        while (i < text.length) {
          let c

          c = text[ i ]
          if ((c == "'") || (c == '"') || (c == '`')) {
            i = skipString(text, i)
            continue
          }
          if ('([{'.includes(c)) {
            depth += 1
            i += 1
            continue
          }
          if (')]}'.includes(c)) {
            if ((c == '}') && (depth == 0))
              return { keys, end: i }
            depth -= 1
            i += 1
            continue
          }
          if ((c == ',') && (depth == 0)) {
            i += 1
            break
          }
          i += 1
        }
        continue
      }
    }
    // A getter, setter or method, or anything else this rule does not read:
    // step over it, tracking nesting so its internal commas are not member
    // breaks.
    if ((ch == "'") || (ch == '"') || (ch == '`')) {
      i = skipString(text, i)
      continue
    }
    if ('([{'.includes(ch))
      depth += 1
    else if (')]}'.includes(ch)) {
      if ((ch == '}') && (depth == 0))
        return { keys, end: i }
      depth -= 1
    }
    i += 1
  }
  return { keys, end: text.length }
}

// Every object literal in `text`, as its top-level key list.
function literals
(text) {
  let out, i

  out = []
  i = 0
  while (i < text.length) {
    let ch

    ch = text[ i ]
    if ((ch == "'") || (ch == '"') || (ch == '`')) {
      i = skipString(text, i)
      continue
    }
    if (ch == '{') {
      if (literalAt(text, i)) {
        let g

        g = members(text, i)
        if (g.keys.length)
          out.push(g)
      }
      i += 1
      continue
    }
    i += 1
  }
  return out
}

// The repeated keys in one text, each as `{ name, first, last }` (offsets).
function duplicates
(text) {
  let out

  out = []
  literals(uncommented(text)).forEach(g => {
                                        let seen

                                        seen = new Map()
                                        g.keys.forEach(k => {
                                                         if (seen.has(k.name))
                                                           out.push({ name: k.name,
                                                                      first: seen.get(k.name),
                                                                      last: k.at })
                                                         else
                                                           seen.set(k.name, k.at)
                                                       })
                                      })
  return out
}

function lineOf
(text, at) {
  return text.slice(0, at).split('\n').length
}

// Every duplicate in the tree, as a readable line.
function treeDuplicates
() {
  let out

  out = []
  files().forEach(file => {
                    let text

                    text = Fs.readFileSync(Path.join(root, file), 'utf8')
                    duplicates(text).forEach(d => out.push(file + ':' + lineOf(text, d.last) +
                                                          ' repeats "' + d.name + '"' +
                                                          ' (first at line ' + lineOf(text, d.first) + ')'))
                  })
  return out
}

test('literals', 'the scan parses object literals from js/ and ext/',
     () => {
       let count

       count = 0
       files().forEach(file => {
                         count += literals(uncommented(Fs.readFileSync(Path.join(root, file), 'utf8'))).length
                       })
       equal(files().includes('js/man-parse.mjs'), true, 'the file the row names is in the surface')
       equal(files().includes('ext/code/code.mjs'), true, 'an extension is in the surface')
       equal(count > 100, true, 'parsed only ' + count + ' object literals')
     })

test('literals', 'a planted duplicate is caught with both lines',
     () => {
       let text, d

       text = "let t\n\nt = { 'a': 1,\n  'b': 2,\n  'a': 3 }\n"
       d = duplicates(text)
       equal(d.length, 1)
       equal(d[ 0 ].name, 'a')
       equal(lineOf(text, d[ 0 ].first), 3)
       equal(lineOf(text, d[ 0 ].last), 5)
     })

test('literals', 'an unquoted and a quoted spelling of one key clash',
     () => {
       equal(duplicates("t = { a: 1, 'a': 2 }\n").length, 1)
     })

test('literals', 'a get/set pair is not a duplicate',
     () => {
       equal(duplicates('t = { get row() { return 1 }, set row(v) { } }\n').length, 0)
     })

test('literals', 'shorthand members are outside the surface',
     () => {
       equal(duplicates('t = { a, b }\n').length, 0)
     })

test('literals', 'a nested literal is its own group',
     () => {
       equal(duplicates('t = { a: 1, b: { c: 2 } }\n').length, 0)
       equal(duplicates('t = { a: { b: 1, b: 2 } }\n').length, 1)
     })

test('literals', 'a commented-out duplicate is not a duplicate',
     () => {
       equal(duplicates('t = { a: 1,\n  // a: 2,\n  b: 3 }\n').length, 0)
     })

test('literals', "a block's case labels and default are not object members",
     () => {
       equal(duplicates('switch (x) {\ncase 1:\n  break\ndefault:\n  break\n}\n').length, 0)
     })

test('literals', 'no object literal in the tree names a key twice',
     () => {
       let dup

       dup = treeDuplicates()
       equal(dup.length, 0,
             'these literals name a key twice, so the first entry is dead:\n' + dup.join('\n'))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
