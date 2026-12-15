import { divCl, img } from '../../js/dom.mjs'

import * as Buf from '../../js/Buf.mjs'
import * as Cmd from '../../js/cmd.mjs'
import * as Ed from '../../js/ed.mjs'
import * as Icon from '../../js/icon.mjs'
import * as Mess from '../../js/mess.mjs'
import * as Opt from '../../js/opt.mjs'
import * as Pane from '../../js/Pane.mjs'
import * as Tron from '../../js/tron.mjs'
import * as Win from '../../js/win.mjs'

import * as CMJS from '../../lib/@codemirror/lang-javascript.js'
import * as CMLint from '../../lib/@codemirror/lint.js'
import * as CMState from '../../lib/@codemirror/state.js'
import * as CMView from '../../lib/@codemirror/view.js'
import * as EslintConfig from '../../lib/@cookshack/eslint-config.js'
let wexts, part, Eslint, eslintConfig, lspOff

eslintConfig = { languageOptions: EslintConfig.languageOptions,
                 plugins: EslintConfig.plugins,
                 rules: EslintConfig.rules }

// `eslintConfigFor` returns the config for a view's buffer. There used to be one
// exception, the classic `init.js`: Bred wrapped it in a function whose
// parameters it injected, so the file was full of names the linter could not
// resolve and it got a globals table of its own. Startup code is an extension
// now (`ext/init/init.mjs`) and imports what it uses, so the exception is gone
// with the wrapper.
function eslintConfigFor
() {
  return eslintConfig
}

function between
(pos, from, to, side) {
  if (from == to)
    return pos == from
  if ((pos >= from) && (pos <= to)) {
    if (side > 0)
      return pos > from
    if (side < 0)
      return pos < to
    return 1
  }
  return 0
}

function diagTip
(diags) {
  if (diags && diags.length)
    return divCl('bred-tooltip-w bred-open',
                 diags.map(diag => divCl('bred-tooltip bred-' + diag.severity,
                                         [ divCl('bred-diag-icon',
                                                 img(Icon.path('diagnostic'), 'Diagnostic', 'filter-clr-text')),
                                           divCl('bred-diag-text-w',
                                                 [ divCl('bred-diag-text', diag.message),
                                                   divCl('bred-diag-source', diag.source) ]) ])))
}

function maybeLintTooltip
(ed, pos, side) {
  let diags, start, end

  start = 2e8
  end = 0
  diags = []
  CMLint.forEachDiagnostic(ed.state, (diag, from, to) => {
                                       if (between(pos, from, to, side)) {
                                         diags.push(diag)
                                         start = Math.min(start, from)
                                         end = Math.max(to, end)
                                       }
                                     })
  if (diags.length)
    return { pos: start,
             end,
             create
             () {
               return { dom: diagTip(diags) }
             } }
}

function handleTooltipLintGutter
(diags) {
  //diagnose(win, diags.filter(d => d).at(0))
  //diagnose(win, { message: 'test', severity: 'error' })
  return diags
}

function handleTooltipLint
() {
  //diagnose(win, diags.filter(d => d).at(0))
  //tip(win, diags)
  return [] // turn off std tooltip
}

function makeLintGutter
() {
  return CMLint.lintGutter({ tooltipFilter: handleTooltipLintGutter })
}

export
function reconfLintMarker
(view, state) {
  if (view.ele && view.ed) {
    let p

    state = state || view.ed.state
    p = p || Pane.holdingView(view)
    p?.showLintMarker(CMLint.diagnosticCount(state))
  }
}

function updateListener
(view) {
  return CMView.EditorView.updateListener.of(update => {
                                               if (update.docChanged || update.changes)
                                                 reconfLintMarker(view, update.state)
                                             })
}

// The vendored linter's own `hideOn` rule, which is module-local there and so
// cannot be imported: a tooltip goes away when diagnostics are set, or when an
// edit touches the line it points at. Passing `CMLint.hideTooltip` here named
// nothing -- the value was `undefined`, `hoverTooltip` then skipped its
// `options.hideOn` branch, and a stale diagnostic stayed on screen while the
// text under it was edited.
function hideOnLint
(tr, tooltip) {
  let from, to, line

  from = tooltip.pos
  to = tooltip.end || from
  if (tr.effects.some(e => e.is(CMLint.setDiagnosticsEffect)))
    return 1
  line = tr.startState.doc.lineAt(from)
  return tr.changes.touchesRange(line.from, Math.max(line.to, to)) ? 1 : 0
}

function makeLinter
(view) {
  if (Eslint)
    return [ CMLint.linter(CMJS.esLint(new Eslint.Linter(),
                                       eslintConfigFor(view)),
                           { tooltipFilter: handleTooltipLint }),
             CMView.hoverTooltip(maybeLintTooltip, { hideOn: hideOnLint,
                                                     hideOnChange: false }),
             updateListener(view) ]
  return []
}

function makeEffects
(view) {
  let lang, effects

  lang = view.buf.opt('core.lang')
  effects = []
  if (view.buf.opt('core.lint.enabled')) {
    if (Eslint && [ 'javascript', 'jsx' ].includes(lang))
      effects.push(makeLinter(view))
    if (view.buf.opt('core.lint.gutter.enabled'))
      effects.push(makeLintGutter())
  }
  return effects
}

function initEslint
() {
  import('../../lib/eslint-linter-browserify.mjs')
    .then(m => {
            Eslint = m
            Buf.forEach(buf => buf.views.forEach(view => {
                                                   if (view.ed && (view.win == Win.current()))
                                                     view.ed.dispatch({ effects: part.reconfigure(makeEffects(view)) })
                                                 }))
          })
    .catch(err => Mess.log('Failed to load eslint: ' + err.message))
}

function makeCmDiag
(view, diag) {
  let doc, fromLine, toLine

  doc = view.ed.state.doc
  fromLine = diag.range.start.line
  toLine = diag.range.end.line
  if (fromLine >= doc.lines)
    return null
  if (toLine >= doc.lines)
    toLine = doc.lines - 1
  return { from: doc.line(fromLine + 1).from + diag.range.start.character,
           to: doc.line(toLine + 1).from + diag.range.end.character,
           severity: ({ 1: 'error', 2: 'warning', 3: 'info', 4: 'hint' })[diag.severity] || 'error',
           message: diag.message,
           source: diag.source }
}

// An LSP file URI is percent-encoded, so a path with a space arrives as `%20`;
// compare it against Buf.path, which holds the decoded path. A malformed
// escape falls back to the raw text rather than throwing out of the handler.
function uriPath
(uri) {
  if (uri.startsWith('file://')) {
    let path

    path = uri.slice(7)
    try {
      return decodeURIComponent(path)
    }
    catch {
      return path
    }
  }
  return uri
}

function handleLspDiagnostics
(data) {
  let uri, buf

  uri = data.response.params.uri
  buf = Buf.find(b => b.path == uriPath(uri))
  if (buf)
    buf.views.forEach(view => {
                        if (view.ed && view.ele) {
                          let cmDiags

                          cmDiags = data.response.params.diagnostics.map(diag => makeCmDiag(view, diag))
                          cmDiags = cmDiags.filter(diag => diag)
                          view.ed.dispatch(CMLint.setDiagnostics(view.ed.state, cmDiags))
                        }
                      })
}

export
function init
() {
  wexts = []
  part = new CMState.Compartment
  Opt.declare('core.lint.enabled', 'bool', 1)
  Opt.declare('core.lint.gutter.enabled', 'bool', 1)

  wexts.push(Ed.register({ backend: 'cm',
                           part,
                           make: makeEffects,
                           reconfOpts: [ 'core.lang', 'core.lint.enabled', 'core.lint.gutter.enabled' ] }))

  Cmd.add('enable lint', u => Ed.enable(u, 'core.lint.enabled'))
  Cmd.add('enable lint gutter', u => Ed.enable(u, 'core.lint.gutter.enabled'))
  Cmd.add('buffer enable lint', u => Ed.enableBuf(u, 'core.lint.enabled'))
  Cmd.add('buffer enable lint gutter', u => Ed.enableBuf(u, 'core.lint.gutter.enabled'))

  // Keep the off `Tron.on` answers. The listener lives in the preload's channel
  // map, and `Ext.unload` runs `free()` and `Cmd.removeOwned`, neither of which
  // walks it: dropped, the 'lsp' channel kept reaching this module after the
  // extension was gone, and a second load added a second listener.
  lspOff = Tron.on('lsp', (err, data) => {
                            if (data.response?.method == 'textDocument/publishDiagnostics')
                              handleLspDiagnostics(data)
                          })

  initEslint()
}

export
function free
() {
  Cmd.remove('enable lint')
  Cmd.remove('enable lint gutter')
  Cmd.remove('buffer enable lint')
  Cmd.remove('buffer enable lint gutter')
  if (lspOff) {
    lspOff()
    lspOff = 0
  }
  wexts.forEach(b => b?.free())
}

export let _internals

_internals = { eslintConfigFor, makeCmDiag, handleLspDiagnostics }
