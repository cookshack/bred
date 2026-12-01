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

let tests, root

tests = {}

root = Path.resolve(Path.dirname(new URL(import.meta.url).pathname), '..')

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
    .filter(d => Fs.statSync(Path.join(root, 'ext', d)).isDirectory())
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

// The variables js/ed.mjs's `initTheme` writes into a `:root` block appended to
// the document: the clrs, the meanings, the rule tokens and the filter sets.
function themeVars
(theme) {
  let vars

  vars = new Set()
  Object.keys(theme.clrs).forEach(k => vars.add('--theme-clr-' + cssName(k)))
  Object.keys(theme.meanings).forEach(k => vars.add('--clr-' + cssName(k)))
  theme.rules.forEach(rule => {
                        if (rule?.token?.length && rule.foreground)
                          vars.add('--rule-clr-' + rule.token)
                      })
  Object.keys(theme.filters).forEach(k => vars.add('--theme-filter-clr-' + cssName(k)))
  Object.keys(theme.filterMeanings).forEach(k => vars.add('--filter-clr-' + cssName(k)))
  return vars
}

function definedVars
(all) {
  let defined

  defined = new Set()
  Object.values(all).forEach(text => {
                               let re, m

                               re = /(--[A-Za-z0-9_-]+)\s*:/g
                               while ((m = re.exec(text)))
                                 defined.add(m[ 1 ])
                             })
  themeVars(ThemeLight.theme).forEach(v => defined.add(v))
  themeVars(ThemeDark.theme).forEach(v => defined.add(v))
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

test('vars', 'every var a stylesheet reads is defined by a stylesheet or a theme',
     () => {
       let all, defined, undef

       all = sheets()
       defined = definedVars(all)
       undef = [ ...readVars(all).keys() ].filter(v => defined.has(v) == 0).sort()
       equal(undef.length, 0, 'these vars are read and nothing defines them: ' + undef.join(', '))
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

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
