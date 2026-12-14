import { equal } from 'node:assert/strict'
import * as Cmd from '../js/cmd.mjs'
import * as Ed from '../js/ed.mjs'
import * as Em from '../js/Em.mjs'
import * as Opt from '../js/opt.mjs'
import * as WodeMode from '../js/wode-mode.mjs'
import * as CMLang from '../lib/@codemirror/language.js'
import * as CMState from '../lib/@codemirror/state.js'
import { tags } from '../lib/@lezer/highlight.js'

// `M-x dark mode` (js/welcome.mjs's dark mode button) writes core.theme.mode.
// js/wode-theme.mjs's `init` built the CodeMirror extensions and the `:root`
// sheet once from the opt's value, and the register spec lists the opt in
// `reconfOpts` so a change re-runs `make` -- which returned the same prebuilt
// extension and never called `Ed.initTheme` again. The running window therefore
// kept solarized-light, page sheet included, until a restart, while the button
// flipped.
//
// The observable state is the sheet: `--clr-bg` is the window's background, and
// after the opt changes it must be the other theme's. Asserting the sheet rather
// than the extension identity is deliberate, because the sheet is what the
// chrome reads and the extension is a mechanism the fix may replace.

let sheets, tests, _shared

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function themeSheet
() {
  let found

  found = sheets.filter(s => s.innerHTML.includes('--clr-bg:'))
  return found[ found.length - 1 ]
}

function noteSheet
(el) {
  sheets.push(el)
  return el
}

_shared = globalThis.bred?._shared?.() || {}
_shared.opt = { values: {},
                types: {},
                onSets: {},
                onSetAlls: [],
                onSetBufs: {},
                onSetBufAlls: [] }
_shared.buf = _shared.buf || {}
_shared.buf.buffers = _shared.buf.buffers || []
_shared.buf.ring = _shared.buf.ring || []
globalThis.bred = { _shared: () => _shared }

sheets = []
globalThis.document = { dispatchEvent: () => {},
                        documentElement: { style: {} },
                        head: { appendChild: noteSheet },
                        createElement: () => ({ style: {}, innerHTML: '' }) }
globalThis.Element = class Element {}
globalThis.HTMLElement = class HTMLElement {}
globalThis.HTMLDocument = class HTMLDocument {}
globalThis.tron = { cmd: async () => ({ err: 0, ch: 0 }),
                    receive: (ch, cb2) => cb2({ err: 0, exists: 0 }),
                    acmd: async () => ({}) }

if (Cmd.hist == undefined)
  Cmd.init()
try {
  Em.init()
}
catch {}

await new Promise((res, rej) => Ed.init('codemirror',
                                        err => err ? rej(err) : res()))
await new Promise(r => setTimeout(r, 200))

tests = {}

test('theme', 'the window starts in the light theme',
     () => {
       // solarized base3, the light theme's bg
       equal(themeSheet()?.innerHTML.includes('--clr-bg: #fdf6e3'), true,
             'no sheet defines the light background at startup')
     })

test('theme', 'changing core.theme.mode re-themes the running window',
     () => {
       let sheet

       // solarized base03, the dark theme's bg
       Opt.set('core.theme.mode', 'dark')
       sheet = themeSheet()
       equal(sheet?.innerHTML.includes('--clr-bg: #002b36'), true,
             'the window still reads the light background after core.theme.mode became dark')
       Opt.set('core.theme.mode', 'light')
       sheet = themeSheet()
       equal(sheet?.innerHTML.includes('--clr-bg: #fdf6e3'), true,
             'the window did not go back to the light background')
     })

// The reconfOpts path is the editor half: the extension the mode change hands a
// view has to be a different one. A view is not needed to see it -- `make` is
// what `reconfigureOpt` calls, and the theme is chosen inside it.
test('theme', 'the wext for core.theme.mode builds a fresh extension for the new mode',
     () => {
       let wext, before, after

       wext = WodeMode.wexts.find(b => b.spec.reconfOpts?.includes('core.theme.mode'))
       equal(wext ? 1 : 0, 1, 'no wext reconfigures on core.theme.mode')
       before = wext.spec.make({})
       Opt.set('core.theme.mode', 'dark')
       after = wext.spec.make({})
       equal(before[ 0 ] == after[ 0 ], false,
             'the extension handed to a view is the one built for the light theme')
       Opt.set('core.theme.mode', 'light')
     })

// `initTheme` wrote every `theme.clrs` entry into the sheet, including the
// `*Rgb` ones, which are objects and landed as the token `[object Object]`. That
// is not a colour, so the declaration is dead: the var resolves to nothing and a
// rule that reads it computes to its initial value.
test('theme', 'the sheet declares no variable whose value is an object',
     () => {
       let bad

       bad = (themeSheet()?.innerHTML.match(/--[A-Za-z0-9_-]+: \[object Object\]/g) || [])
       equal(bad.length, 0,
             'these declarations are objects, not values: ' + bad.join(', '))
     })

// The CSS the highlighter emits for a tag: CodeMirror turns the theme's
// HighlightStyle into a StyleModule whose rules are keyed by generated class
// names, and `highlightingFor` answers which class a tag is given in a state
// that carries the extension. Between them they are what a markdown `*x*` is
// drawn with, without a DOM.
function highlightCss
(tagList) {
  let wext, made, state, all, style, mod, cls, rules

  wext = WodeMode.wexts.find(b => b.spec.reconfOpts?.includes('core.theme.mode'))
  made = wext.spec.make({})
  state = CMState.EditorState.create({ extensions: made })
  all = made.flat(4)
  style = all.find(e => e?.value?.specs)
  mod = all.find(e => e?.value?.getRules)
  equal(style ? 1 : 0, 1, 'the theme extension carries no HighlightStyle')
  equal(mod ? 1 : 0, 1, 'the theme extension carries no style module')
  cls = CMLang.highlightingFor(state, tagList)
  rules = mod.value.getRules().split('\n')
  return rules.filter(l => l.includes('.' + cls) && l.includes('{')).join(' ')
}

// `themeStyles` gave tags.emphasis and tags.strong the same entry -- a colour
// and nothing else -- so a markdown `*x*` and a `**x**` were drawn identically:
// no slant, no weight, both in the emph colour. TRY.md's italic hourglass was
// the same class of bug one layer up. This asks the highlighter what it emitted,
// which is the CSS the parser's own tags end up with: emphasis has to say
// font-style: italic and strong font-weight: bold.
test('theme', 'markdown emphasis is slanted and strong is heavy',
     () => {
       let emph, strong

       emph = highlightCss([ tags.emphasis ])
       strong = highlightCss([ tags.strong ])
       equal(/font-style:\s*italic/.test(emph), true,
             'tags.emphasis is drawn without a slant: ' + emph)
       equal(/font-weight:\s*bold/.test(strong), true,
             'tags.strong is drawn without weight: ' + strong)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
