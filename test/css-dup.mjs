import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'

// A declaration block that names the same property twice has a dead first
// declaration: the browser applies the last one, and the earlier one plus the
// comment above it describe a value the renderer never uses. That is how a
// comment can say "match left pad of .cm-line" and the value it explains can be
// unreachable two lines later, which is the shape ch343 was filed for.
//
// The rule is one sentence: **no declaration block in any stylesheet declares
// the same property twice.** It is checked across every sheet the app loads --
// css/*.css and ext/*/*.css, since js/ext.mjs's `loadExt` imports an extension's
// own sheet at runtime exactly like css/ -- because the failure is in the sheet,
// not in one file.
//
// The second half is the same rule one level out. Two blocks with the *same*
// selector, in the same sheet and the same at-rule context, have equal
// specificity, so the later declaration of a property wins and the earlier one
// can never take effect -- it is the same dead value, written twice instead of
// twice in one block. Two blocks with *different* selectors are the ordinary
// cascade and are correct. That is what css/bred.css's `#mini` was: a grid rule
// whose `display: grid` (line 1017) was overridden by a second `#mini` with
// `display: flex` (line 1052), leaving the grid and its grid-template-columns
// unreachable.
//
// The third half is the same dead value with two different names. A shorthand
// resets every longhand it covers, so `padding: 0` after `padding-top: 0.3rem`
// is an override: the longhand can never take effect. css/ed.css's `.edMl`
// carried exactly that pair from the initial commit, so the modeline's padding
// was never drawn, and the repeat rule above cannot see it because no property
// is named twice.
//
// Three things are deliberately not this rule:
//
//   - a custom property (`--x`) may be re-declared; it is a variable, and a
//     later value for it is an override with a reader, not a dead declaration;
//   - the same property in two blocks with different selectors is the ordinary
//     cascade and is correct;
//   - the same selector in two different at-rule contexts is not an override:
//     a rule inside `@media` only applies there, so it is a separate block.
//
// The count is asserted > 0 first: a scan that parsed no blocks would otherwise
// pass over the whole tree and report nothing.

let root, tests

tests = {}

root = Path.resolve(Path.dirname(new URL(import.meta.url).pathname), '..')

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function walk
(dir, out) {
  if (Fs.existsSync(dir) == 0)
    return
  Fs.readdirSync(dir).forEach(name => {
                                let p

                                p = Path.join(dir, name)
                                if (Fs.statSync(p).isDirectory()) {
                                  // `ext/init` is the user's own startup
                                  // extension: its module is normally a
                                  // symlink into a private checkout, absent
                                  // here.
                                  if ([ 'lib', 'node_modules', 'init' ].includes(name) || name.startsWith('.'))
                                    return
                                  walk(p, out)
                                  return
                                }
                                if (name.endsWith('.css'))
                                  out.push(p)
                              })
}

function sheets
() {
  let out

  out = []
  walk(Path.join(root, 'css'), out)
  walk(Path.join(root, 'ext'), out)
  return out.map(f => Path.relative(root, f)).sort()
}

// Comments are stripped first, so a `prop: value` inside one is not read as a
// declaration. They are replaced by their newlines, not by nothing, so the line
// number a failure names is the line in the real file.
function strip
(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '))
}

function normalize
(text) {
  return text.replace(/\s+/g, ' ').trim()
}

// The 1-based line of `index` in `source`.
function lineAt
(source, index) {
  let count, i

  count = 1
  for (i = 0; i < index; i += 1)
    if (source[ i ] == '\n')
      count += 1
  return count
}

// The at-rule context of every `{` in `source`: the preludes of the at-rules
// still open at that brace. A selector block inside `@media x` and the same
// selector outside it are separate blocks, so the override rule below must not
// compare them. The regex in `blocks` finds every brace, so this maps the brace
// offset to what encloses it.
function atContexts
(source) {
  let i, open, out, segStart, stack

  open = []
  out = new Map()
  stack = []
  i = 0
  segStart = 0
  while (i < source.length) {
    let ch

    ch = source[ i ]
    if (ch == '{') {
      let prelude

      prelude = normalize(source.slice(segStart, i))
      out.set(i, stack.slice())
      if (prelude.startsWith('@')) {
        stack.push(prelude)
        open.push(1)
      }
      else
        open.push(0)
      segStart = i + 1
    }
    else if (ch == '}') {
      if (open.length > 0 && open.pop())
        stack.pop()
      segStart = i + 1
    }
    i += 1
  }
  return out
}

// Every declaration block in `source`: { selector, context, line, decls: [ { prop, val, line } ] }.
// Selectors may contain `{` only inside a nested rule, so the outermost braces
// are the blocks; a nested rule is read as its own block too, which is what the
// browser does with it.
//
// A declaration's line is the line of the property in the real file: the block
// prelude's own offset is not where the declaration is, and a value may span
// lines (the #mini grid-template-columns did), so the position of each piece is
// carried in source offsets and converted once.
function blocks
(source) {
  let contexts, found, re, m

  contexts = atContexts(source)
  found = []
  re = /([^{}]+)\{([^{}]*)\}/g
  while ((m = re.exec(source))) {
    let bodyStart, decls, line, pieceStart

    line = lineAt(source, m.index + m[ 1 ].length)
    bodyStart = m.index + m[ 1 ].length + 1
    decls = []
    pieceStart = 0
    m[ 2 ].split(';').forEach(decl => {
                                let at, i, prop, start, val

                                start = pieceStart
                                pieceStart = start + decl.length + 1
                                at = decl.search(/\S/)
                                i = decl.indexOf(':')
                                if (i < 0 || at < 0)
                                  return
                                prop = decl.slice(0, i).trim()
                                val = decl.slice(i + 1).trim()
                                if (prop.length == 0)
                                  return
                                if (prop.startsWith('--'))
                                  return
                                decls.push({ prop, val, line: lineAt(source, bodyStart + start + at) })
                              })
    found.push({ selector: m[ 1 ].replace(/\s+/g, ' ').trim(),
                 context: contexts.get(m.index + m[ 1 ].length) || [],
                 line,
                 decls })
  }
  return found
}

// The duplicate properties in one block, as `prop` with both values.
function repeated
(decls) {
  let seen, out

  seen = new Map()
  out = []
  decls.forEach(d => {
                  if (seen.has(d.prop))
                    out.push({ prop: d.prop,
                               first: seen.get(d.prop).val,
                               firstLine: seen.get(d.prop).line,
                               last: d.val,
                               lastLine: d.line })
                  seen.set(d.prop, d)
                })
  return out
}

// Every duplicate in the tree, as a readable line.
function duplicates
() {
  let out

  out = []
  sheets().forEach(file => {
                     let source, all

                     source = strip(Fs.readFileSync(Path.join(root, file), 'utf8'))
                     all = blocks(source)
                     all.forEach(b => repeated(b.decls).forEach(r => out.push(file + ':' + r.lastLine +
                                                                           ' ' + b.selector +
                                                                           ' repeats ' + r.prop +
                                                                           ' (' + r.first +
                                                                           ' at line ' + r.firstLine +
                                                                           ', then ' + r.last + ')')))
                   })
  return out
}

// Whether `x` is a later block for the same selector in the same at-rule
// context as `b`.
function sameBlock
(x, b) {
  return (x.selector == b.selector) && (x.context.join('|') == b.context.join('|'))
}

// The declaration in `decls` that gives `d`'s property a different value, if
// there is one.
function overriding
(decls, d) {
  return decls.filter(z => (z.prop == d.prop) && ((z.val == d.val) == 0))[ 0 ]
}

// The overriding pairs in `source`: for every selector (in one at-rule context),
// an earlier declaration of a property that a later block for the same selector
// gives a different value. The earlier value is the dead one.
function crossRepeats
(source) {
  let all, out

  all = blocks(source)
  out = []
  all.forEach((b, i) => crossOne(b, all.slice(i + 1), out))
  return out
}

function crossOne
(b, later, out) {
  let same

  same = later.filter(x => sameBlock(x, b))
  b.decls.forEach(d => {
                    let y

                    if (d.prop.startsWith('--'))
                      return
                    y = same.map(x => overriding(x.decls, d)).filter(z => z)[ 0 ]
                    if (y == undefined)
                      return
                    out.push({ selector: b.selector,
                               context: b.context,
                               prop: d.prop,
                               first: d.val,
                               firstLine: d.line,
                               last: y.val,
                               lastLine: y.line })
                  })
}

// Every override in the tree, as a readable line.
function overrides
() {
  let out

  out = []
  sheets().forEach(file => {
                     let source

                     source = strip(Fs.readFileSync(Path.join(root, file), 'utf8'))
                     crossRepeats(source).forEach(r => out.push(file + ':' + r.firstLine +
                                                                ' ' + r.selector + ' declares ' + r.prop +
                                                                ': ' + r.first + ' (at line ' + r.firstLine +
                                                                '), then again as ' + r.last +
                                                                ' at line ' + r.lastLine))
                   })
  return out
}

// Which properties a shorthand resets. An entry may name another shorthand --
// `border` resets `border-top` and, through `border-color`, `border-top-color`
// -- and `covered` walks that, so the table stays as long as the CSS itself.
let shorthands

shorthands = { margin: [ 'margin-top', 'margin-right', 'margin-bottom', 'margin-left' ],
               padding: [ 'padding-top', 'padding-right', 'padding-bottom', 'padding-left' ],
               inset: [ 'inset-block', 'inset-inline', 'top', 'right', 'bottom', 'left' ],
               'inset-block': [ 'inset-block-start', 'inset-block-end' ],
               'inset-inline': [ 'inset-inline-start', 'inset-inline-end' ],
               border: [ 'border-width', 'border-style', 'border-color',
                         'border-top', 'border-right', 'border-bottom', 'border-left' ],
               'border-width': [ 'border-top-width', 'border-right-width',
                                 'border-bottom-width', 'border-left-width' ],
               'border-style': [ 'border-top-style', 'border-right-style',
                                 'border-bottom-style', 'border-left-style' ],
               'border-color': [ 'border-top-color', 'border-right-color',
                                 'border-bottom-color', 'border-left-color' ],
               'border-top': [ 'border-top-width', 'border-top-style', 'border-top-color' ],
               'border-right': [ 'border-right-width', 'border-right-style', 'border-right-color' ],
               'border-bottom': [ 'border-bottom-width', 'border-bottom-style', 'border-bottom-color' ],
               'border-left': [ 'border-left-width', 'border-left-style', 'border-left-color' ],
               'border-radius': [ 'border-top-left-radius', 'border-top-right-radius',
                                  'border-bottom-right-radius', 'border-bottom-left-radius' ],
               font: [ 'font-style', 'font-variant', 'font-weight', 'font-stretch',
                       'font-size', 'line-height', 'font-family' ],
               background: [ 'background-image', 'background-position', 'background-size',
                             'background-repeat', 'background-origin', 'background-clip',
                             'background-attachment', 'background-color' ],
               flex: [ 'flex-grow', 'flex-shrink', 'flex-basis' ],
               'flex-flow': [ 'flex-direction', 'flex-wrap' ],
               overflow: [ 'overflow-x', 'overflow-y' ],
               gap: [ 'row-gap', 'column-gap' ],
               'place-items': [ 'align-items', 'justify-items' ],
               'place-content': [ 'align-content', 'justify-content' ],
               'list-style': [ 'list-style-type', 'list-style-position', 'list-style-image' ],
               outline: [ 'outline-width', 'outline-style', 'outline-color' ],
               'text-decoration': [ 'text-decoration-line', 'text-decoration-style', 'text-decoration-color' ],
               transition: [ 'transition-property', 'transition-duration',
                             'transition-timing-function', 'transition-delay' ],
               animation: [ 'animation-name', 'animation-duration', 'animation-timing-function',
                            'animation-delay', 'animation-iteration-count', 'animation-direction',
                            'animation-fill-mode', 'animation-play-state' ] }

// Whether the shorthand `sh` resets `prop`, directly or through the table.
function covered
(sh, prop) {
  let list

  list = shorthands[ sh ]
  if (list == undefined)
    return 0
  if (list.includes(prop))
    return 1
  return list.some(x => covered(x, prop))
}

// The dead longhands in one block: every declaration of a property that a
// shorthand later in the same block resets. `!important` on the longhand is the
// one pair that stays alive -- an important declaration beats a normal one
// whatever the order -- so it is left alone rather than judged.
function resetByShorthand
(decls) {
  let out, i

  out = []
  i = 0
  while (i < decls.length) {
    let d, j

    d = decls[ i ]
    j = i + 1
    while (j < decls.length) {
      if ((covered(decls[ j ].prop, d.prop) == 1) && (d.val.includes('!important') == 0))
        out.push({ prop: d.prop,
                   val: d.val,
                   firstLine: d.line,
                   shorthand: decls[ j ].prop,
                   shorthandVal: decls[ j ].val,
                   lastLine: decls[ j ].line })
      j += 1
    }
    i += 1
  }
  return out
}

// Every longhand a shorthand resets, in the tree, as a readable line.
function resets
() {
  let out

  out = []
  sheets().forEach(file => {
                     let source, all

                     source = strip(Fs.readFileSync(Path.join(root, file), 'utf8'))
                     all = blocks(source)
                     all.forEach(b => resetByShorthand(b.decls).forEach(r => out.push(file + ':' + r.firstLine +
                                                                                  ' ' + b.selector + ' sets ' + r.prop +
                                                                                  ': ' + r.val + ', then ' +
                                                                                  r.shorthand + ': ' + r.shorthandVal +
                                                                                  ' at line ' + r.lastLine +
                                                                                  ' resets it')))
                   })
  return out
}

test('blocks', 'the scan parses declaration blocks from every sheet',
     () => {
       let all

       all = []
       sheets().forEach(file => all.push(...blocks(strip(Fs.readFileSync(Path.join(root, file), 'utf8')))))
       equal(sheets().length > 0, true, 'found no stylesheets at all')
       equal(all.length > 100, true, 'parsed only ' + all.length + ' declaration blocks')
     })

test('blocks', 'a planted duplicate is caught',
     () => {
       let b, r

       b = blocks('.a {\n  left: 6px;\n  left: 2px;\n}')
       r = repeated(b[ 0 ].decls)
       equal(r.length, 1)
       equal(r[ 0 ].prop, 'left')
       equal(r[ 0 ].first, '6px')
       equal(r[ 0 ].last, '2px')
     })

test('blocks', 'a custom property re-declared is not a duplicate',
     () => {
       let b

       b = blocks('.a {\n  --x: 1;\n  --x: 2;\n}')
       equal(repeated(b[ 0 ].decls).length, 0)
     })

test('blocks', 'no declaration block declares the same property twice',
     () => {
       let dup

       dup = duplicates()
       equal(dup.length, 0,
             'these blocks declare a property twice, so the first value is dead:\n' + dup.join('\n'))
     })

test('selectors', 'a planted override in a later block is caught',
     () => {
       let r

       r = crossRepeats('.a {\n  left: 6px;\n}\n\n.a {\n  left: 2px;\n}')
       equal(r.length, 1)
       equal(r[ 0 ].prop, 'left')
       equal(r[ 0 ].first, '6px')
       equal(r[ 0 ].last, '2px')
       equal(r[ 0 ].lastLine, 6)
     })

test('selectors', 'the same value again is not an override',
     () => {
       equal(crossRepeats('.a {\n  left: 6px;\n}\n.a {\n  left: 6px;\n}').length, 0)
     })

test('selectors', 'a different selector is not an override',
     () => {
       equal(crossRepeats('.a {\n  left: 6px;\n}\n.b {\n  left: 2px;\n}').length, 0)
     })

test('selectors', 'a rule inside @media is a separate context',
     () => {
       equal(crossRepeats('@media (min-width: 10px) {\n.a {\n  left: 6px;\n}\n}\n.a {\n  left: 2px;\n}').length,
             0)
     })

test('selectors', 'no selector overrides its own property in one sheet',
     () => {
       let over

       over = overrides()
       equal(over.length, 0,
             'these selectors declare a property twice, so the first value is dead:\n' + over.join('\n'))
     })

test('shorthands', 'a planted longhand under a later shorthand is caught',
     () => {
       let r

       r = resetByShorthand(blocks('.a {\n  padding-top: 4px;\n  padding: 0;\n}')[ 0 ].decls)
       equal(r.length, 1)
       equal(r[ 0 ].prop, 'padding-top')
       equal(r[ 0 ].shorthand, 'padding')
       equal(r[ 0 ].lastLine, 3)
     })

test('shorthands', 'a longhand after the shorthand is not reset',
     () => {
       equal(resetByShorthand(blocks('.a {\n  padding: 0;\n  padding-top: 4px;\n}')[ 0 ].decls).length, 0)
     })

test('shorthands', 'a longhand split by the shorthand table is caught through it',
     () => {
       let r

       r = resetByShorthand(blocks('.a {\n  border-top-color: red;\n  border: 1px solid;\n}')[ 0 ].decls)
       equal(r.length, 1)
       equal(r[ 0 ].prop, 'border-top-color')
     })

test('shorthands', 'an important longhand survives a normal shorthand',
     () => {
       equal(resetByShorthand(blocks('.a {\n  padding-top: 4px !important;\n  padding: 0;\n}')[ 0 ].decls).length,
             0)
     })

test('shorthands', 'no block sets a longhand a later shorthand resets',
     () => {
       let dead

       dead = resets()
       equal(dead.length, 0,
             'these blocks set a longhand a later shorthand resets, so the value is dead:\n' + dead.join('\n'))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
