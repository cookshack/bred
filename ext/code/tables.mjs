import * as CMState from '../../lib/@codemirror/state.js'
import * as CMView from '../../lib/@codemirror/view.js'
import { syntaxTree } from '../../lib/@codemirror/language.js'
import { mathFrom, mathHTML } from './md.mjs'
import { append, create } from '../../js/dom.mjs'

function splitCells
(line) {
  let cells, cur, i

  cells = []
  cur = ''
  i = 0
  while (i < line.length) {
    let c

    c = line[i]
    if ((c == '\\') && (line[i + 1] == '|')) {
      cur += '|'
      i += 2
    }
    else if (c == '|') {
      cells.push(cur.trim())
      cur = ''
      i++
    }
    else {
      cur += c
      i++
    }
  }
  cells.push(cur.trim())
  return cells
}

function rowCells
(line) {
  let s

  s = line.trim()
  if (s.startsWith('|'))
    s = s.slice(1)
  if (s.endsWith('|'))
    if (s.endsWith('\\|') == 0)
      s = s.slice(0, -1)
  return splitCells(s)
}

// A cell's text with the escapes a bare ' | ' join would eat made safe again. The
// pad joins cells with a plain ' | ', so a cell that holds a literal pipe (which
// the source wrote as \|) would come back as a column break: the row would gain a
// cell the header does not have, and the transcript would draw one table as a
// two-column header over a three-column body. Re-escape only the pipes, leaving
// every other escape the cell holds exactly as it was.
function keepCell
(cell) {
  return cell.replace(/(^|[^\\])\|/g, '$1\\|')
}

function isDelimiter
(line) {
  let cells

  if (line.indexOf('-') < 0)
    return 0
  cells = rowCells(line)
  if (cells.length == 0)
    return 0
  return cells.every(c => /^:?-+:?$/.test(c))
}

function looksLikeRow
(line) {
  return line.trimStart().startsWith('|')
}

export
function padTableText
(text) {
  let lines, out, i

  lines = text.split('\n')
  out = []
  i = 0
  while (i < lines.length)
    if ((i + 1 < lines.length) && (isDelimiter(lines[i]) == 0) && looksLikeRow(lines[i]) && isDelimiter(lines[i + 1])) {
      let rows, j, numCols, width

      rows = [ lines[i], lines[i + 1] ]
      j = i + 2
      while ((j < lines.length) && looksLikeRow(lines[j])) {
        rows.push(lines[j])
        j++
      }
      numCols = rowCells(lines[i]).length
      width = Array(numCols).fill(0)
      for (let row of rows)
        if (isDelimiter(row) == 0) {
          let cells

          cells = rowCells(row)
          if (cells.length == numCols)
            for (let c = 0; c < numCols; c++)
              // The cell is widened as it will be written, which is what keeps a
              // cell holding an escaped pipe lined up with its delimiter row.
              if (keepCell(cells[c]).length > width[c])
                width[c] = keepCell(cells[c]).length
        }
      for (let row of rows) {
        let lead

        lead = row.match(/^\s*/)[0]
        if (isDelimiter(row)) {
          let cells, parts

          cells = rowCells(row)
          // lezer only parses a table when the delimiter has the same number of
          // cells as the header, and models sometimes emit an extra/stray cell
          while (cells.length < numCols)
            cells.push('---')
          // The ':' markers are what lezer reads as a column's alignment, and
          // this text is what the transcript draws (ui.mjs pads before it builds
          // the editor), so rebuilding the row from bare dashes left every
          // aligned column left-aligned. Keep each cell's own markers.
          parts = cells.slice(0, numCols).map((c, ci) => (c.startsWith(':') ? ':' : '')
                                                         + '-'.repeat(Math.max(width[ci] || 0, 1))
                                                         + (c.endsWith(':') ? ':' : ''))
          out.push(lead + '| ' + parts.join(' | ') + ' |')
        }
        else {
          let cells

          cells = rowCells(row)
          if (cells.length == numCols)
            out.push(lead + '| ' + cells.map((c, ci) => keepCell(c.padEnd(width[ci]))).join(' | ') + ' |')
          else
            out.push(row)
        }
      }
      i = j
    }
    else {
      out.push(lines[i])
      i++
    }
  return out.join('\n')
}

let hiddenMarks

hiddenMarks = [ 'EmphasisMark', 'StrikethroughMark', 'CodeMark', 'LinkMark', 'LinkTitle' ]

function linkAttrs
(href) {
  return { 'data-run': 'open link',
           'data-runaux': 'open externally',
           'data-path': href,
           'data-url': href }
}

// A node's children with its math cut out of the source text. A cell's TeX
// cannot be rebuilt from the tokens: markdown eats a backslash before
// punctuation, so `\{` arrives as `{` and the TeX would be mangled before it
// was ever rendered. The span is taken from the raw text instead, and the
// children it covers are skipped with it.
function appendInlineChildren
(state, node, out, skip) {
  let pos, text

  text = state.doc.sliceString(node.from, node.to)
  pos = node.from
  for (let child = node.firstChild; child; child = child.nextSibling) {
    let span

    if (child.to <= pos)
      continue
    span = mathFrom(text, pos - node.from, node.to - node.from)
    if (span && (span.from + node.from <= child.from)) {
      if (span.from + node.from > pos)
        out.push(text.slice(pos - node.from, span.from))
      out.push({ math: span.src })
      pos = span.to + node.from
      continue
    }
    if (child.from > pos)
      out.push(text.slice(pos - node.from, child.from - node.from))
    if (skip.includes(child.name) == 0)
      appendInline(state, child, out)
    pos = child.to
  }
  while (pos < node.to) {
    let span

    span = mathFrom(text, pos - node.from, node.to - node.from)
    if (span == undefined) {
      out.push(text.slice(pos - node.from))
      break
    }
    if (span.from + node.from > pos)
      out.push(text.slice(pos - node.from, span.from))
    out.push({ math: span.src })
    pos = span.to + node.from
  }
}

function appendInline
(state, node, out) {
  let name

  name = node.name
  if (name == 'InlineCode') {
    let first, last

    first = node.firstChild
    last = node.lastChild
    out.push({ code: state.doc.sliceString(first?.name == 'CodeMark' ? first.to : node.from,
                                           last?.name == 'CodeMark' ? last.from : node.to) })
  }
  else if (name == 'Escape')
    out.push(state.doc.sliceString(node.from + 1, node.to))
  else if (name == 'HardBreak')
    out.push({ tag: 'br' })
  else if (name == 'URL') {
    let href

    href = state.doc.sliceString(node.from, node.to)
    if (href.startsWith('http://') || href.startsWith('https://'))
      out.push({ tag: 'span',
                 class: 'code-md-link',
                 attrs: linkAttrs(href),
                 children: [ href ] })
    else
      out.push(href)
  }
  else if ((name == 'Link') || (name == 'Autolink')) {
    let url, href, children

    url = node.getChild('URL')
    href = url ? state.doc.sliceString(url.from, url.to) : ''
    children = []
    appendInlineChildren(state, node, children, hiddenMarks.concat('URL'))
    out.push({ tag: 'span',
               class: 'code-md-link',
               attrs: linkAttrs(href),
               children })
  }
  else if (name == 'Image')
    appendInlineChildren(state, node, out, hiddenMarks.concat('URL'))
  else if ((name == 'Emphasis') || (name == 'StrongEmphasis') || (name == 'Strikethrough')) {
    let tag, children

    if (name == 'Emphasis')
      tag = 'em'
    else if (name == 'StrongEmphasis')
      tag = 'strong'
    else
      tag = 's'
    children = []
    appendInlineChildren(state, node, children, hiddenMarks)
    out.push({ tag, children })
  }
  else if (node.firstChild)
    appendInlineChildren(state, node, out, [])
  else
    out.push(state.doc.sliceString(node.from, node.to))
}

function appendBreakable
(parent, text) {
  let parts

  parts = text.split(/([/\\_-])/)
  for (let i = 0; i < parts.length; i++) {
    append(parent, parts[i])
    if (i % 2)
      append(parent, create('wbr', '', ''))
  }
}

function appendTokens
(parent, tokens) {
  for (let token of tokens)
    if (typeof token == 'string')
      appendBreakable(parent, token)
    else if (token.math) {
      let el

      el = create('span', '', 'code-md-math')
      el.innerHTML = mathHTML(token.math, 0)
      append(parent, el)
    }
    else if (token.code == null) {
      let el

      el = create(token.tag, '', token.class)
      if (token.attrs)
        for (let name in token.attrs)
          el.setAttribute(name, token.attrs[name])
      append(parent, el)
      if (token.children)
        appendTokens(el, token.children)
    }
    else {
      let code

      code = create('code', '', 'code-md-inline')
      appendBreakable(code, token.code)
      append(parent, code)
    }
}

// A row's cells, placed by the column each one sits in rather than by the order
// lezer visits them. lezer writes no TableCell at all for an empty cell, so a
// row like '| | Name | Age |' yields two cells, not three: pushing them in visit
// order drew the header two columns wide over a three-column body, moved every
// later cell one column left, and gave each of them the previous column's
// alignment. Counting the delimiters before a cell recovers its column, so an
// empty cell leaves a hole and the columns stay put.
function cellTokensOf
(state, node) {
  let tokens

  tokens = []
  if (node)
    appendInlineChildren(state, node, tokens, [])
  return tokens
}

function cellTokens
(state, row) {
  let delims, cells

  delims = []
  cells = []
  for (let child = row.firstChild; child; child = child.nextSibling)
    if (child.name == 'TableDelimiter') {
      // the pipe that opens the row is a border, not a column break
      if (child.from > row.from)
        delims.push(child.from)
    }
    else if (child.name == 'TableCell')
      cells[ delims.filter(from => from < child.from).length ] = child
  return Array.from(cells, child => cellTokensOf(state, child))
}

function alignOf
(cell) {
  let left, right

  left = cell.startsWith(':')
  right = cell.endsWith(':')
  if (left && right)
    return 'center'
  if (right)
    return 'right'
  return 'left'
}

// lezer also writes no TableCell after a row's last pipe, so '| a | b | |' loses
// its trailing empty column. A row is drawn with as many cells as the delimiter
// row declares, which is the only column count the source states outright.
function fitCols
(cells, cols) {
  if ((cols == 0) || (cells.length == cols))
    return cells
  return Array.from({ length: cols }, (x, i) => cells[i] ?? [])
}

function tableData
(state, node) {
  let delim, aligns, cols, header, rows

  delim = node.getChild('TableDelimiter')
  aligns = delim ? rowCells(state.doc.sliceString(delim.from, delim.to)).map(alignOf) : []
  cols = aligns.length
  header = []
  rows = []
  for (let child = node.firstChild; child; child = child.nextSibling)
    if (child.name == 'TableHeader')
      header = fitCols(cellTokens(state, child), cols)
    else if (child.name == 'TableRow')
      rows.push(fitCols(cellTokens(state, child), cols))
  return { aligns, header, rows }
}

class TableWidget extends CMView.WidgetType {
  constructor
  (text, data) {
    super()
    this.text = text
    this.data = data
  }
  eq
  (other) {
    return this.text == other.text
  }
  get estimatedHeight
  () {
    let rows

    rows = this.data.rows.length + (this.data.header.length ? 1 : 0)
    return rows * 28
  }
  toDOM
  () {
    let wrap, table, thead, tbody

    wrap = create('div', '', 'code-md-table')
    table = create('table', '', '')
    thead = create('thead', '', '')
    tbody = create('tbody', '', '')
    if (this.data.header.length) {
      let tr

      tr = create('tr', '', '')
      for (let i = 0; i < this.data.header.length; i++) {
        let th

        th = create('th', '', '')
        th.style.textAlign = this.data.aligns[i] || 'left'
        appendTokens(th, this.data.header[i])
        append(tr, th)
      }
      append(thead, tr)
    }
    for (let row of this.data.rows) {
      let tr

      tr = create('tr', '', '')
      for (let i = 0; i < row.length; i++) {
        let td

        td = create('td', '', '')
        td.style.textAlign = this.data.aligns[i] || 'left'
        appendTokens(td, row[i])
        append(tr, td)
      }
      append(tbody, tr)
    }
    append(table, [ thead, tbody ])
    append(wrap, table)
    return wrap
  }
}

function tableDeco
(state) {
  let builder

  builder = new CMState.RangeSetBuilder()
  syntaxTree(state).iterate({ enter
                              (node) {
                                if (node.name == 'Table') {
                                  let from

                                  from = state.doc.lineAt(node.from).from
                                  // skip tables nested in quotes/lists
                                  if (state.doc.sliceString(from, node.from).trim() == '')
                                    builder.add(from, node.to,
                                                CMView.Decoration.replace({ block: true,
                                                                            widget: new TableWidget(state.doc.sliceString(node.from, node.to),
                                                                                                    tableData(state, node.node)) }))
                                  return false
                                }
                              } })
  return builder.finish()
}

export let extTables

extTables = CMState.StateField.define({ create: tableDeco,
                                        update
                                        (value, tr) {
                                          if (tr.docChanged)
                                            return tableDeco(tr.state)
                                          return value
                                        },
                                        provide: field => CMView.EditorView.decorations.from(field) })
