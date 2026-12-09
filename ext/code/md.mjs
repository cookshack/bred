import * as CMState from '../../lib/@codemirror/state.js'
import * as CMView from '../../lib/@codemirror/view.js'
import { syntaxTree } from '../../lib/@codemirror/language.js'
import * as Katex from '../../lib/katex.mjs'
import { create } from '../../js/dom.mjs'

// Mark nodes whose punctuation is hidden in rendered markdown (eg the ** of
// bold). The syntax tree and highlighting stay, only the marks disappear.
// Code also gets a fill background so it stands out from prose.
let decorationCode, decorationCodeStart, decorationHidden, decorationInline, hiddenNodes, excludedNodes

decorationCode = CMView.Decoration.line({ class: 'code-md-code' })
decorationCodeStart = CMView.Decoration.line({ class: 'code-md-code code-md-code-start' })
decorationHidden = CMView.Decoration.replace({})
decorationInline = CMView.Decoration.mark({ class: 'code-md-inline' })
hiddenNodes = [ 'EmphasisMark', 'CodeMark', 'HeaderMark', 'StrikethroughMark' ]
// Code spans, fences and tables are not math, and a table is drawn by its own
// widget: decorating inside one would fight that widget's block replace.
excludedNodes = [ 'InlineCode', 'FencedCode', 'CodeBlock', 'Table' ]

// middle click opens a link (via auxclick); don't let it paste the primary
// selection into whatever editable buf currently has focus
export
function blockPaste
(event) {
  if (event.button == 1) {
    event.preventDefault()
    return 1
  }
  return 0
}

function linkDeco
(href) {
  return CMView.Decoration.mark({ class: 'code-md-link',
                                  attributes: { 'data-run': 'open link',
                                                'data-runaux': 'open externally',
                                                'data-path': href,
                                                'data-url': href } })
}

function makeMarks
(view) {
  let plugin

  function build
  (v) {
    let len, ranges, spans, text

    function enter
    (node) {
      // math is replaced whole (see extMath), so its marks are not ours to hide
      if (overlaps(spans, node.from, node.to))
        return
      if (node.name == 'Table') {
        let line

        line = v.state.doc.lineAt(node.from)
        // top-level tables are replaced by a block widget (see tables.mjs)
        if (v.state.doc.sliceString(line.from, node.from).trim() == '')
          return false
      }
      if (hiddenNodes.includes(node.name)) {
        let end

        // also hide the space after a heading mark
        end = node.name == 'HeaderMark' ? Math.min(node.to + 1, len) : node.to
        ranges.push(decorationHidden.range(node.from, end))
      }
      else if (node.name == 'InlineCode') {
        let first, last

        first = node.node.firstChild
        last = node.node.lastChild
        if (first?.name == 'CodeMark' && last?.name == 'CodeMark') {
          let from, to

          from = node.from + (first.to - first.from)
          to = node.to - (last.to - last.from)
          if (to > from)
            ranges.push(decorationInline.range(from, to))
        }
      }
      else if (node.name == 'Link' || node.name == 'Autolink') {
        let url

        url = node.node.getChild('URL')
        if (url) {
          let href

          href = v.state.doc.sliceString(url.from, url.to)
          ranges.push(linkDeco(href).range(node.from, node.to))
        }
      }
      else if (node.name == 'URL') {
        // Bare url autolinked by GFM. Skip when Link/Autolink already handled
        // it as a child, and only make http(s) clickable (Open.link does not
        // know what to do with www. or bare emails).
        let href, parent

        parent = node.node.parent?.name
        if ((parent == 'Link') || (parent == 'Autolink'))
          // handled when the parent was visited
          return

        href = v.state.doc.sliceString(node.from, node.to)
        if (href.startsWith('http://') || href.startsWith('https://'))
          ranges.push(linkDeco(href).range(node.from, node.to))
      }
      else if ((node.name == 'FencedCode') || (node.name == 'CodeBlock')) {
        let pos, start

        pos = node.from
        start = node.name == 'FencedCode' ? 1 : 0
        for (; pos <= node.to;) {
          let line

          line = v.state.doc.lineAt(pos)
          ranges.push((start ? decorationCodeStart : decorationCode).range(line.from))
          start = 0
          pos = line.to + 1
        }
      }
    }

    ranges = []
    len = v.state.doc.length
    text = v.state.doc.toString()
    spans = mathSpans(text)
    for (let { from, to } of v.visibleRanges)
      syntaxTree(v.state).iterate({ from, to, enter })
    return CMView.Decoration.set(ranges, true)
  }

  function update
  (u) {
    if (u.docChanged || u.viewportChanged)
      plugin.decorations = build(u.view)
  }

  plugin = { decorations: build(view), update }
  return plugin
}

export let hideMarks

hideMarks = CMView.ViewPlugin.define(makeMarks,
                                     { decorations: v => v.decorations,
                                       eventHandlers: { mousedown: blockPaste } })

// Maths. Markdown has none of its own, so an agent writes TeX between the
// delimiters its favourite renderer takes: \( \) inline, \[ \] and $$ $$
// display. KaTeX only parses here -- the MathML output it writes needs no CSS
// and no fonts, which is what lets it live in the one file copied to lib/ (see
// `sync-others` in the Makefile).
//
// The delimiters are found in the source text, not in the syntax tree, because
// markdown eats the backslash of an escape: `\{` reaches the tree as `{`, and
// most TeX would be mangled before it was ever rendered.

// An odd number of backslashes before `at` means the one at `at` is escaped.
function escapedAt
(text, at) {
  let n

  n = 0
  while ((at - n - 1 >= 0) && (text[at - n - 1] == '\\'))
    n += 1
  return n % 2
}

// The first math span between `from` and `to`, or undefined when there is no
// whole span left to take. `display` marks the forms that want a block: \[ \],
// $$ $$, and a \( \) split across lines, which no inline widget can cover.
export
function mathFrom
(text, from, to) {
  let i

  i = from
  while (i < to) {
    let c

    c = text[i]
    if ((c == '\\') && (escapedAt(text, i) == 0) && ((text[i + 1] == '(') || (text[i + 1] == '['))) {
      let close, end

      close = text[i + 1] == '(' ? '\\)' : '\\]'
      end = text.indexOf(close, i + 2)
      if ((end >= 0) && (end + 2 <= to)) {
        let src

        src = text.slice(i + 2, end)
        return { from: i,
                 to: end + 2,
                 src,
                 display: (text[i + 1] == '[') || src.includes('\n') ? 1 : 0 }
      }
      i += 2
    }
    else if ((c == '$') && (text[i + 1] == '$')) {
      let end

      end = text.indexOf('$$', i + 2)
      if ((end >= 0) && (end + 2 <= to))
        return { from: i, to: end + 2, src: text.slice(i + 2, end), display: 1 }
      i += 2
    }
    else
      i += 1
  }
}

// Every span in a text, in order. An unterminated opener is not a span: a
// message being streamed shows it as the plain text it still is, and the span
// appears once its closer arrives.
export
function mathSpans
(text) {
  let out, at

  out = []
  at = 0
  while (at < text.length) {
    let span

    span = mathFrom(text, at, text.length)
    if (span == undefined)
      break
    out.push(span)
    at = span.to
  }
  return out
}

export
function mathHTML
(src, display) {
  return Katex.renderToString(src, { output: 'mathml',
                                     displayMode: display,
                                     throwOnError: 0,
                                     strict: 'ignore' })
}

function overlaps
(spans, from, to) {
  return spans.some(s => (s.from < to) && (s.to > from))
}

class MathWidget extends CMView.WidgetType {
  constructor
  (src, display) {
    super()
    this.src = src
    this.display = display
  }
  eq
  (other) {
    return (this.src == other.src) && (this.display == other.display)
  }
  get estimatedHeight
  () {
    return this.display ? 48 : -1
  }
  toDOM
  () {
    let el

    el = create('span', '', this.display ? 'code-md-math code-md-math-block' : 'code-md-math')
    el.innerHTML = mathHTML(this.src, this.display)
    return el
  }
}

function mathSkip
(state) {
  let out

  out = []
  syntaxTree(state).iterate({ enter
                              (node) {
                                if (excludedNodes.includes(node.name)) {
                                  out.push({ from: node.from, to: node.to })
                                  return false
                                }
                              } })
  return out
}

function mathDeco
(state) {
  let added, builder, skip, spans, text

  added = -1
  builder = new CMState.RangeSetBuilder()
  skip = mathSkip(state)
  text = state.doc.toString()
  spans = mathSpans(text)
  for (let span of spans) {
    let block, from, to

    if (overlaps(skip, span.from, span.to))
      continue
    from = state.doc.lineAt(span.from).from
    to = state.doc.lineAt(span.to).to
    // A display span on a line of its own is the block; one inside a quote, a
    // list or a sentence keeps its markers as inline maths, because a block
    // widget there would swallow them. `added` keeps two spans on one line from
    // claiming the same line start twice.
    block = span.display && (state.doc.sliceString(from, span.from).trim() == '') && (from >= added)
    if (block) {
      builder.add(from, to,
                  CMView.Decoration.replace({ block: true, widget: new MathWidget(span.src, 1) }))
      added = to
    }
    else if (state.doc.lineAt(span.from).number == state.doc.lineAt(span.to).number) {
      builder.add(span.from, span.to,
                  CMView.Decoration.replace({ widget: new MathWidget(span.src, 0) }))
      added = span.to
    }
  }
  return builder.finish()
}

export let extMath

extMath = CMState.StateField.define({ create: mathDeco,
                                      update
                                      (value, tr) {
                                        if (tr.docChanged)
                                          return mathDeco(tr.state)
                                        return value
                                      },
                                      provide: field => CMView.EditorView.decorations.from(field) })
