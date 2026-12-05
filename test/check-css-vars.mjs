import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'

import * as ThemeDark from '../js/theme-solarized-dark.mjs'
import * as ThemeLight from '../js/theme-solarized-light.mjs'

// A var() the stylesheet reads and nothing defines resolves to the property's
// initial value, and that failure is silent: the page renders, the rule applies,
// and the colour or width the author asked for is simply not there.
//
// Two are read today and defined by nothing:
//
//   - `--clr-busy` is `.shell-exit-w`'s background. `.shell-exit-w` is built with
//     `shell-busy` by js/shell.mjs's `divW`, and `markBusy`/`setExit` add and
//     remove that class on the same element -- so the class is the *only* signal
//     that a command is running, and it has no stylesheet rule, while the
//     background reads a name no stylesheet and no theme defines.
//   - `--clr-transparent` is read by `.bred-float`, `.bred-overlay-w`,
//     `.execute-needle`, `.switch-needle` and others, and defined only inside
//     the commented-out `:root` block at the top of css/bred.css. So it is not
//     defined at runtime at all.
//
// The rule is: every var a stylesheet reads is defined by a stylesheet, or by a
// theme, which is where js/ed.mjs's `initTheme` writes `--clr-*`, `--rule-clr-*`
// and the filters. It is checked as a set rather than per file, because the
// theme is the definition for most of them and the `:root` block only for the
// rest.
//
// "Every stylesheet" is not just css/: js/ext.mjs's `loadExt` imports each
// extension's own `<name>.css` at runtime when the file exists, so `ext/*/*.css`
// is loaded exactly like css/*.css and has the same silent failure. Reading only
// css/ left those sheets unread, and a planted `var(--not-defined-anywhere)` in
// ext/code/code.css passed this check.
//
// A second rule is specific and is the one with a visible consequence: a class
// js/shell.mjs adds while a command runs must have a rule, or it changes nothing.

let tests, root, filterRe

tests = {}

root = Path.resolve(Path.dirname(new URL(import.meta.url).pathname), '..')

// The first function of a CSS filter chain, which is what a `filter-clr-*`
// theme entry has to be: `initTheme` writes the value into the sheet, and
// anything else (an undefined key, a colour, a mistyped name) computes to the
// property's initial value, which is no filter at all.
filterRe = /^(invert|sepia|saturate|hue-rotate|brightness|contrast)\(/

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// A commented-out declaration is not a definition: the `:root` block at the top
// of css/bred.css is entirely commented out, and that is exactly the block that
// named `--clr-transparent`.
function strip
(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '')
}

// The stylesheets the app actually loads: css/*.css by js/style.mjs's `initCss`,
// and ext/<name>/<name>.css by js/ext.mjs's `loadExt`, which imports an
// extension's own sheet at runtime when the file exists. Both are keyed by their
// path from the repository, because a name is not unique across the two trees
// and a reader needs to know which sheet to fix.
function sheets
() {
  let out

  out = {}
  Fs.readdirSync(Path.join(root, 'css'))
    .filter(f => f.endsWith('.css'))
    .forEach(f => {
               out[ 'css/' + f ] = strip(Fs.readFileSync(Path.join(root, 'css', f), 'utf8'))
             })
  Fs.readdirSync(Path.join(root, 'ext'))
    .filter(d => (d == 'init') ? 0 : Fs.statSync(Path.join(root, 'ext', d)).isDirectory())
    .forEach(d => {
               let f

               // `loadExt` names the sheet after the extension, so a sheet at
               // any other path in the directory is never loaded and is not
               // this rule's to read.
               f = Path.join('ext', d, d + '.css')
               if (Fs.existsSync(Path.join(root, f)))
                 out[ f ] = strip(Fs.readFileSync(Path.join(root, f), 'utf8'))
             })
  return out
}

// `name => --name` is the spelling js/ed.mjs's `initTheme` writes, and the one
// the theme objects are keyed by.
function cssName
(name) {
  return name.split(/(?=[A-Z])/).join('-').toLowerCase()
}

// `initTheme` writes an entry's *value* into the sheet, so the value is what
// defines the var: an undefined value lands as the literal token `undefined`,
// which is not a colour and not a filter, and a rule that reads the var still
// applies with a value that computes to nothing. A name with no value is the
// same silent failure as a name nothing defines, one step later.
function usable
(v) {
  return ((typeof v == 'string') && (v.trim().length > 0)) ? 1 : 0
}

// The variables js/ed.mjs's `initTheme` writes into a `:root` block appended to
// the document: the clrs, the meanings, the rule tokens and the filter sets.
function themeVars
(theme) {
  let vars

  vars = new Set()
  Object.keys(theme.clrs).filter(k => usable(theme.clrs[ k ]))
    .forEach(k => vars.add('--theme-clr-' + cssName(k)))
  Object.keys(theme.meanings).filter(k => usable(theme.meanings[ k ]))
    .forEach(k => vars.add('--clr-' + cssName(k)))
  theme.rules.forEach(rule => {
                        if (rule?.token?.length && usable(rule.foreground))
                          vars.add('--rule-clr-' + rule.token)
                      })
  Object.keys(theme.filters).filter(k => usable(theme.filters[ k ]))
    .forEach(k => vars.add('--theme-filter-clr-' + cssName(k)))
  Object.keys(theme.filterMeanings).filter(k => usable(theme.filterMeanings[ k ]))
    .forEach(k => vars.add('--filter-clr-' + cssName(k)))
  return vars
}

// One theme is active at a time: `initTheme` is handed the one the user chose,
// and only its vars reach `:root`. Checking the union of both themes masks a
// var one theme defines and the other does not -- a colour that disappears when
// the user switches -- so each is asked on its own.
function definedVars
(all, theme) {
  let defined

  defined = new Set()
  Object.values(all).forEach(text => {
                               let re, m

                               re = /(--[A-Za-z0-9_-]+)\s*:/g
                               while ((m = re.exec(text)))
                                 defined.add(m[ 1 ])
                             })
  themeVars(theme).forEach(v => defined.add(v))
  return defined
}

function readVars
(all) {
  let reads

  reads = new Map()
  Object.entries(all).forEach(kv => {
                                let re, m

                                re = /var\(\s*(--[A-Za-z0-9_-]+)/g
                                while ((m = re.exec(kv[ 1 ]))) {
                                  if (reads.has(m[ 1 ]) == 0)
                                    reads.set(m[ 1 ], [])
                                  if (reads.get(m[ 1 ]).includes(kv[ 0 ]) == 0)
                                    reads.get(m[ 1 ]).push(kv[ 0 ])
                                }
                              })
  return reads
}

// The declarations of the `:root` block in css/bred.css, the sheet `js/style.mjs`
// loads first for every window. This is where the app's own variables are
// declared, as opposed to the `--clr-*`/`--filter-clr-*` ones `initTheme`
// writes at runtime, so a name here is the app's to keep or delete.
function rootProps
() {
  let css, m, out

  css = sheets()[ 'css/bred.css' ]
  out = []
  m = /:root\s*\{([^}]*)\}/.exec(css)
  if (m)
    for (let decl of m[ 1 ].matchAll(/(--[A-Za-z0-9_-]+)\s*:/g))
      out.push(decl[ 1 ])
  return out
}

// The places a variable can be read back: `var(--x)` in a stylesheet, and the
// two calls Javascript uses to read or write one, `getPropertyValue('--x')` and
// `setProperty('--x', ...)`. The Javascript matters because a variable nothing
// reads in CSS can still be written and read by an extension -- and because one
// that is read by vendored code (ext/highlight-indent's indentation markers) is
// live without any sheet of bred's naming it.
//
// The scan covers the code the app ships -- js/, ext/ (its vendored lib/
// included) and the entry pages -- and deliberately not test/ or doc/. A test
// that names a variable in prose or builds one to inspect it does not read it
// at runtime, and counting it would let the pin excuse the very declaration it
// is asking about: this file's own comment about `--z-menu-item` was read as a
// `var(--z-menu-item)` use until test/ was left out.
function varReaders
() {
  let reads, dirs

  function note
  (text) {
    let res

    res = [ /var\(\s*(--[A-Za-z0-9_-]+)/g,
            /getPropertyValue\(\s*(--[A-Za-z0-9_-]+)/g,
            /(?:set|remove)Property\(\s*(--[A-Za-z0-9_-]+)/g,
            // A `'--name'` literal is the other way JS names one -- an option
            // key, a theme entry, a style table. It is a use rather than
            // necessarily a read, but a name nothing spells again is dead
            // either way.
            /'(--[A-Za-z0-9_-]+)'/g ]
    res.forEach(re => {
                  let m

                  re.lastIndex = 0
                  while ((m = re.exec(text)))
                    reads.add(m[ 1 ])
                })
  }

  function walk
  (dir) {
    Fs.readdirSync(dir, { withFileTypes: true }).forEach(e => {
                                                           let p

                                                           p = Path.join(dir, e.name)
                                                           if (e.isDirectory()) {
                                                             // `init` is the user's own
                                                             // startup extension: its module is
                                                             // normally a symlink into a private
                                                             // checkout, absent here.
                                                             if ([ 'node_modules', '.git', 'out', 'verify-land', 'init' ].includes(e.name) == 0)
                                                               walk(p)
                                                             return
                                                           }
                                                           if (/[.](mjs|js|css|html)$/.test(e.name))
                                                             note(Fs.readFileSync(p, 'utf8'))
                                                         })
  }

  reads = new Set()
  // The code the app ships, and not test/ or doc/: a test that names a variable
  // in prose, or builds one to inspect it, does not read it at runtime. Counting
  // test/ let this file's own comment about `--z-menu-item` excuse the
  // declaration it was asking about.
  dirs = [ 'css', 'js', 'ext', 'lib' ]
  dirs.forEach(d => {
                 if (Fs.existsSync(Path.join(root, d)))
                   walk(Path.join(root, d))
               })
  Fs.readdirSync(root)
    .filter(f => f.endsWith('.html'))
    .forEach(f => note(Fs.readFileSync(Path.join(root, f), 'utf8')))
  return reads
}

// The declarations of the rule whose selector list is exactly `selector`, for a
// single-class selector. Parsed rather than substring-matched, so a rule that
// merely mentions `shell-busy` in its selector (eg `.shell-busy .x`) is not it.
function rulesFor
(text, cls) {
  let out, re, m

  out = []
  re = /([^{}]+)\{([^{}]*)\}/g
  while ((m = re.exec(text))) {
    let selectors

    selectors = m[ 1 ].split(',').map(s => s.replace(/\s+/g, ' ').trim())
    if (selectors.includes('.' + cls))
      out.push(m[ 2 ])
  }
  return out
}

test('vars', 'every var a stylesheet reads is defined by a stylesheet or the active theme',
     () => {
       let all, reads, names, themes, bad

       all = sheets()
       reads = [ ...readVars(all).keys() ]
       names = [ 'solarized-light', 'solarized-dark' ]
       themes = [ ThemeLight.theme, ThemeDark.theme ]
       bad = []
       themes.forEach((th, i) => {
                        let defined, undef

                        defined = definedVars(all, th)
                        undef = reads.filter(v => defined.has(v) == 0).sort()
                        if (undef.length > 0)
                          bad.push(names[ i ] + ': ' + undef.join(', '))
                      })
       equal(bad.length, 0, 'these vars are read and their theme does not define them: ' + bad.join('; '))
     })

// The rule's population, which is what the row was about: reading only css/ made
// the check green over a planted `var(--not-defined-anywhere)` in an extension
// sheet. The test asserts the scan covers both trees rather than trusting the
// count -- a count that only sees one tree still reads 0 and still passes.
test('vars', 'reads the stylesheets the app loads, css/ and every ext sheet',
     () => {
       let all

       all = sheets()
       equal(Object.keys(all).some(f => f.startsWith('css/')), true,
             'reads no stylesheet from css/')
       equal(Object.keys(all).includes('ext/code/code.css'), true,
             'an extension stylesheet the app loads is not read')
       equal(Object.keys(all).every(f => (f.startsWith('css/') || /^ext\/[^/]+\/[^/]+\.css$/.test(f))),
             true,
             'reads a path the app never loads: ' + Object.keys(all).join(', '))
     })

// The theme is a second place a colour is asked for by name, and it fails the
// same silent way: js/wode-theme.mjs's `themeStyles` names a token in every
// `Theme.fg('...')`, and a token no rule defines resolves to undefined, which
// CodeMirror drops from the style -- the tag then renders in the editor's default
// colour and nothing says why. Two were asked for that no rule defined:
//
//   - `attribute.name` was made with `copy()`, and the second argument is the
//     *alias token*, not a colour: `copy('attribute.name', meanings.syntax3)`
//     files a colour where `fixup` looks up a token, finds nothing, and leaves
//     the rule with no foreground.
//   - `text` is a meanings entry, and its rule is the empty token; asking `fg` for
//     the meanings name finds no rule either.
//
// So the rule is the token spelling of the one above: every token this file asks
// `fg` for is a rule with a foreground, in both themes. `fg('')` is the base
// rule, which is why the stylesheet line for links can ask for it.
function themeTokens
() {
  let src, re, m, out

  src = Fs.readFileSync(Path.join(root, 'js', 'wode-theme.mjs'), 'utf8')
  out = new Set()
  re = /Theme\.fg\('([^']*)'\)/g
  while ((m = re.exec(src)))
    out.add(m[ 1 ])
  return [ ...out ]
}

test('theme', 'every token js/wode-theme.mjs asks Theme.fg for has a colour, in both themes',
     () => {
       let tokens, names, themes

       tokens = themeTokens()
       names = [ 'solarized-light', 'solarized-dark' ]
       themes = [ ThemeLight.theme, ThemeDark.theme ]
       equal(tokens.length > 0, true, 'read no Theme.fg token from js/wode-theme.mjs')
       themes.forEach((th, i) => {
                        let missing

                        missing = tokens.filter(t => th.fg(t) == undefined).sort()
                        equal(missing.length, 0,
                              names[ i ] + ' defines no colour for: ' + missing.join(', '))
                      })
     })

// The filter meanings are the theme half of `filter-clr-*` (css/bred.css's
// `.filter-clr-emph` and the code view's hover arrows in ext/code/code.css), and
// they fail the same way: the light theme's `emph` asks `Theme.filters.base03`,
// a key the shared table never had. The *name* survives -- `fillFilterMeanings`
// copies the key -- so the theme looks complete, but the value is undefined and
// `initTheme` writes `--filter-clr-emph: undefined`, which is not a filter. The
// rule still applies and the property computes to its initial value, so the
// arrow keeps the icon's own colour and nothing says why.
// Every filter a theme supplies: its named filter chains and the meanings that
// point at them, each with the key it came from.
function themeFilters
(theme) {
  let out

  out = []
  Object.entries(theme.filters).forEach(kv => out.push({ group: 'filters', name: kv[ 0 ], value: kv[ 1 ] }))
  Object.entries(theme.filterMeanings)
    .forEach(kv => out.push({ group: 'filterMeanings', name: kv[ 0 ], value: kv[ 1 ] }))
  return out
}

test('theme', 'every filter a theme supplies is a filter, in both themes',
     () => {
       let themes, all, bad

       themes = [ [ 'solarized-light', ThemeLight.theme ], [ 'solarized-dark', ThemeDark.theme ] ]
       all = themes.flatMap(t => themeFilters(t[ 1 ]).map(f => ({ theme: t[ 0 ], ...f })))
       bad = all.filter(f => filterRe.test(String(f.value)) == 0)
       equal(bad.length, 0,
             'these theme entries are not a filter: ' +
             bad.map(f => f.theme + ' ' + f.group + '.' + f.name).join(', '))
     })

// The specific consequence: js/shell.mjs makes the bar busy by adding the class,
// and the bar is `.shell-exit-w`. Without a rule the class cannot draw anything,
// and the row that filed this said the busy and idle bars measure identically.
test('vars', 'the class that marks a shell bar busy has a rule that changes it',
     () => {
       let css, busy, base

       css = sheets()[ 'css/bred.css' ]
       busy = rulesFor(css, 'shell-busy')
       base = rulesFor(css, 'shell-exit-w')
       equal(busy.length > 0, true, 'no stylesheet rule selects .shell-busy')
       equal(base.length > 0, true, 'no stylesheet rule selects .shell-exit-w')
       equal(/(^|;)\s*background(-color)?\s*:/.test(busy.join(';')),
             true, '.shell-busy sets no background, so the busy bar looks idle')
     })

// The other direction of the same failure. The rules above ask "is every var
// read defined"; nothing asked "is every var defined read", so a name whose last
// reader was deleted stays in the `:root` block looking like live API for a view
// that no longer exists. ch136 deleted `bred-qr`, the rule that read
// `--height-menu`, and left the declaration behind; `--z-menu-item` lost its
// `z-index: var(--z-menu-item)` in the same sheet and stayed; and
// `--z-below-selection` never had one.
//
// The check has to count a reader outside the stylesheets. `--z-indent-marker`
// sits in the same block and looks identical, but
// ext/highlight-indent's vendored indentation markers read it, so it is live
// and this pin must keep it. That is why `varReaders` walks the whole tree
// rather than just css/: the question is whether anything names the variable,
// not which sheet it is in.
test('vars', 'every variable the root block defines is read by something',
     () => {
       let defined, reads, dead

       defined = rootProps()
       // Without this the assertion below would pass over a scan that read no
       // sheet at all.
       equal(defined.length > 0, true, 'read no declarations from css/bred.css :root')
       reads = varReaders()
       dead = defined.filter(v => reads.has(v) == 0).sort()
       equal(dead.length, 0,
             'these variables are declared in css/bred.css :root and nothing reads them: ' +
             dead.join(', '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
