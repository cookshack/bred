import { equal } from 'node:assert/strict'
import Fs from 'node:fs'

// The assist sidebar's retracted rules are one grouped selector list ending in
// `{ display: none }`. `.assist-main-body.retracted` lost its trailing comma in
// 69b679b6 ("assist mode") when `.assist-mode.retracted` was appended, so the
// list's last entry became the DESCENDANT selector
//
//     .assist-main-body.retracted .assist-mode.retracted
//
// which matches a `.assist-mode.retracted` inside a `.assist-main-body.retracted`
// and neither of the two elements the author meant to hide. Both rules are
// therefore unreachable: the entry is not a class-selector list at all, it is
// one selector with a combinator in it.
//
// This reads the stylesheet rather than the DOM for the same reason
// test/options-css.mjs does: what is being pinned is a declaration in the CSS,
// a browser is not part of the suite, and a happy-dom element resolves no rule.
// The assertion is on the parsed selector list, not on a substring, so
// reformatting the file cannot make it pass and a rule that names the class in
// a comment cannot either.

let tests, css, bred

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// Comments are stripped first: a commented-out rule that names one of these
// selectors must not be mistaken for the rule itself.
function strip
(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '')
}

// Every comma-separated entry of every selector list whose block sets
// `display: none`, with runs of whitespace collapsed so the entries compare the
// way a browser reads them.
function hiddenSelectors
(source) {
  let out, re, m

  out = []
  re = /([^{}]+)\{([^{}]*)\}/g
  while ((m = re.exec(strip(source))))
    if (/(^|;)\s*display\s*:\s*none\s*(;|$)/.test(m[ 2 ]))
      m[ 1 ].split(',').forEach(sel => out.push(sel.replace(/\s+/g, ' ').trim()))
  return out
}

// Every selector list with its declaration block, in source order.
function ruleList
(source) {
  let out, re, m

  out = []
  re = /([^{}]+)\{([^{}]*)\}/g
  while ((m = re.exec(strip(source))))
    out.push({ selectors: m[ 1 ].split(',').map(s => s.replace(/\s+/g, ' ').trim()),
               decls: m[ 2 ] })
  return out
}

// Every `.mjs` under `dir`, skipping vendored `lib/` and `node_modules`.
function sourceFiles
(dir) {
  let out

  out = []
  for (let e of Fs.readdirSync(dir, { withFileTypes: 1 })) {
    let path

    path = new URL(e.name + (e.isDirectory() ? '/' : ''), dir)
    if (e.isDirectory()) {
      // `init` is the user's own startup extension: its module is normally a
      // symlink into a private checkout, absent here.
      if ((e.name == 'lib') || (e.name == 'node_modules') || (e.name == 'init'))
        continue
      out = out.concat(sourceFiles(path))
    }
    else if (e.name.endsWith('.mjs'))
      out.push(path)
  }
  return out
}

// The `assist-*-current` classes the source adds. Scanning the adds rather than
// naming the classes means a new current marker is caught the day it is added.
function currentClasses
(files) {
  let out

  out = new Set()
  for (let file of files) {
    let re, m, text

    re = /Css\.add\([^,]+,\s*'(assist-[a-z0-9-]*-current)'\)/g
    text = Fs.readFileSync(file, 'utf8')
    while ((m = re.exec(text)))
      out.add(m[ 1 ])
  }
  return [ ...out ]
}

function hasRule
(parsed, cls) {
  let hit

  hit = 0
  for (let rule of parsed)
    for (let sel of rule.selectors)
      if (new RegExp('\\.' + cls + '($|[^a-z0-9-])').test(sel))
        hit = 1
  return hit
}

// The declarations in `selectors`, merged in source order like the cascade.
function declarations
(parsed, selectors) {
  let out

  out = {}
  for (let rule of parsed)
    for (let sel of rule.selectors)
      if (selectors.includes(sel))
        for (let one of rule.decls.split(';')) {
          let colon

          colon = one.indexOf(':')
          if (colon > 0) {
            let prop, value

            prop = one.slice(0, colon).trim()
            value = one.slice(colon + 1).trim()
            if (prop.length)
              out[ prop ] = value
          }
        }
  return out
}

function differs
(base, current) {
  let keys, same

  keys = Object.keys(current)
  same = keys.filter(k => current[ k ] == base[ k ])
  return keys.length > same.length
}

function fail
(msg) {
  throw new Error(msg)
}

tests = {}
bred = Fs.readFileSync(new URL('../css/bred.css', import.meta.url), 'utf8')
css = Fs.readFileSync(new URL('../ext/assist/assist.css', import.meta.url), 'utf8')

test('selectors', 'the retracted rules are separate entries, not one descendant selector',
     () => {
       let hits

       hits = hiddenSelectors(css)
       // Every hide rule in this stylesheet names one element, so a space in an
       // entry is two intended selectors joined by a missing comma: the entry
       // can only match an element nested inside another, and the outer one is
       // never hidden at all.
       hits.forEach(sel => {
                      if (/\s/.test(sel))
                        fail('display:none entry has a descendant selector: [' + sel + ']')
                    })
     })

test('selectors', 'the sidebar body and its mode line are each hidden when retracted',
     () => {
       let hits

       hits = hiddenSelectors(css)
       equal(hits.includes('.assist-main-body.retracted'), true,
             'a retracted sidebar body hides (entries: ' + hits.join(' | ') + ')')
       equal(hits.includes('.assist-mode.retracted'), true,
             'a retracted mode line hides (entries: ' + hits.join(' | ') + ')')
     })

test('current', 'every assist current class the code adds is named by a rule',
     () => {
       let parsed, wanted, missing

       wanted = currentClasses(sourceFiles(new URL('../js/', import.meta.url)).concat(sourceFiles(new URL('../ext/', import.meta.url))))
       parsed = ruleList(css)
       missing = wanted.filter(cls => hasRule(parsed, cls) == 0)
       equal(missing.length, 0, 'current classes with no rule: ' + missing.join(', '))
     })

test('current', 'the patch files current row looks different from the other rows',
     () => {
       let parsed, base, current

       parsed = ruleList(bred + '\n' + css)
       base = declarations(parsed, [ 'div[data-run]', '.assist-mode-patch-files div[data-run]' ])
       current = declarations(parsed, [ 'div[data-run]', '.assist-mode-patch-files div[data-run]', '.assist-mode-patch-files .assist-patch-files-current > div[data-run]' ])
       equal(differs(base, current), true,
             'the current row changes a declaration: base ' + JSON.stringify(base) +
             ', current ' + JSON.stringify(current))
     })

// The lane rows are one list with headings over two of the three sections. The
// container and the row both padded their left edge, so a name began 4px right
// of the heading it sat under while Main, with no heading, kept its own inset.
test('layout', 'an item under a heading sits where the heading text does',
     () => {
       let parsed, rows

       parsed = ruleList(css)
       rows = declarations(parsed, [ '.assist-extra.assist-mode-subagents .assist-subagent',
                                     '.assist-extra.assist-mode-subsessions .assist-subagent' ])
       equal(rows[ 'padding-left' ], '0',
             'the rows under the headings keep their own left padding: ' + JSON.stringify(rows))
     })

// A long list has to scroll itself. The body is a full-height flex column, so
// the two declarations together are what bound the list: `overflow-y` gives it
// a scroll box, and `min-height: 0` lets the flex item shrink into it instead of
// growing the body and scrolling the whole sidebar.
test('layout', 'a long lane list scrolls instead of stretching the sidebar',
     () => {
       let lists, parsed

       parsed = ruleList(css)
       lists = [ '.assist-extra.assist-mode-subagents',
                 '.assist-extra.assist-mode-subsessions' ]
       lists.forEach(selector => {
                       let decls

                       decls = declarations(parsed, [ selector ])
                       equal(decls[ 'overflow-y' ], 'auto',
                             selector + ' has no scroll of its own: ' + JSON.stringify(decls))
                       equal(decls[ 'min-height' ], '0',
                             selector + ' cannot shrink into the room left: ' + JSON.stringify(decls))
                     })
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
