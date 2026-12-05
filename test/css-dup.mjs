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
// Two things are deliberately not this rule:
//
//   - a custom property (`--x`) may be re-declared; it is a variable, and a
//     later value for it is an override with a reader, not a dead declaration;
//   - the same property in two *different* blocks is the ordinary cascade and
//     is correct, so the comparison is per block, not per selector.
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

// Every declaration block in `source`: { selector, line, decls: [ { prop, val, line } ] }.
// Selectors may contain `{` only inside a nested rule, so the outermost braces
// are the blocks; a nested rule is read as its own block too, which is what the
// browser does with it.
function blocks
(source) {
  let found, re, m

  found = []
  re = /([^{}]+)\{([^{}]*)\}/g
  while ((m = re.exec(source))) {
    let line, decls, dl

    line = source.slice(0, m.index).split('\n').length
    decls = []
    dl = 0
    m[ 2 ].split(';').forEach(decl => {
                                let i, prop, val

                                i = decl.indexOf(':')
                                if (i < 0)
                                  return
                                prop = decl.slice(0, i).trim()
                                val = decl.slice(i + 1).trim()
                                if (prop.length == 0)
                                  return
                                if (prop.startsWith('--'))
                                  return
                                decls.push({ prop, val, line: line + dl })
                                dl += decl.split('\n').length - 1
                              })
    found.push({ selector: m[ 1 ].replace(/\s+/g, ' ').trim(), line, decls })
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

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
