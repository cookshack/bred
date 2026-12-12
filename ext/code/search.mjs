// A web search's output is a stream of records, one per hit: a Title/URL/
// Published/Author header, then "Highlights:", then a markdown body. Drawn as it
// arrives it is a wall of labels with the markdown showing through; this turns
// each hit into a bold title, a clickable URL, its provenance and the body, so a
// tool line reads as results and its links open.
//
// The body is a page snippet, not a document: its headings are demoted so a
// "## ..." inside one hit does not dwarf the transcript, and a heading that only
// repeats the record's title is dropped. Fenced code is left alone -- a shell
// comment is not a heading.

let authorRe, fenceRe, headRe, highlightsRe, publishedRe, titleRe, urlRe

authorRe = /^Author: /
fenceRe = /^\s*(```|~~~)/
headRe = /^(#{1,6}) (.*)$/
highlightsRe = /^Highlights: *$/
publishedRe = /^Published: /
titleRe = /^Title: /
urlRe = /^URL: /

export
function isWebTool
(tool) {
  return (tool == 'websearch') || (tool == 'webfetch')
}

// The markdown a web tool's output draws as. A search's records become a result
// list, a fetched page is already markdown, and a provider that formats its
// results some other way keeps the text it sent.
export
function webMarkdown
(tool, text) {
  if (tool == 'websearch')
    return searchMarkdown(text) || text
  return text
}

export
function searchMarkdown
(text) {
  let hits

  hits = parseSearch(text)
  if (hits == 0)
    return 0
  return hits.map(hitMarkdown).join('\n\n')
}

// The hits a record stream names, or 0 when the text is not one. A header is a
// Title line with its URL on the next one and a field or its Highlights within
// the next few; anything else before the first header means the caller keeps the
// text as it came. The lookahead is what a snippet's own prose cannot fake: a
// scraped page may well say "Title:" and then a link.
function parseSearch
(text) {
  let hits, i, lines, rec

  lines = (text || '').split('\n')
  hits = []
  rec = 0
  for (i = 0; i < lines.length; i += 1) {
    let line, next

    line = lines[i]
    next = lines[ i + 1 ] || ''
    if (isHeader(lines, i)) {
      rec = { title: line.slice(7).trim(),
              url: next.slice(5).trim(),
              published: '',
              author: '',
              body: [],
              started: 0 }
      hits.push(rec)
      i += 1
    }
    else if (rec == 0)
      return 0
    else if (rec.started)
      rec.body.push(line)
    else if (publishedRe.test(line))
      rec.published = line.slice(11).trim()
    else if (authorRe.test(line))
      rec.author = line.slice(8).trim()
    else if (highlightsRe.test(line))
      rec.started = 1
    else if (line.trim()) {
      // A provider that drops the "Highlights:" label still gets its text drawn.
      rec.started = 1
      rec.body.push(line)
    }
  }
  return hits
}

function isHeader
(lines, at) {
  let i

  if ((titleRe.test(lines[at]) == 0) || (urlRe.test(lines[ at + 1 ] || '') == 0))
    return 0
  for (i = at + 2; i < Math.min(at + 5, lines.length); i += 1)
    if (publishedRe.test(lines[i]) || authorRe.test(lines[i]) || highlightsRe.test(lines[i]))
      return 1
  return 0
}

function hitMarkdown
(hit) {
  let head, meta

  meta = [ fmtDate(hit.published), fmtField(hit.author) ].filter(v => Boolean(v))
  head = [ '**' + hit.title + '**' ]
  if (hit.url)
    head.push(hit.url)
  if (meta.length)
    head.push('*' + meta.join(' · ') + '*')
  return [ head.join('\n'), bodyMarkdown(hit.body, hit.title) ].filter(v => Boolean(v)).join('\n\n')
}

function bodyMarkdown
(lines, title) {
  let deduped, i, inFence, out, started

  out = []
  inFence = 0
  started = 0
  deduped = 0
  for (i = 0; i < lines.length; i += 1) {
    let line, m

    line = lines[i]
    if (fenceRe.test(line)) {
      inFence = inFence ? 0 : 1
      started = 1
      out.push(line)
      continue
    }
    m = (inFence == 0) ? line.match(headRe) : 0
    if (m) {
      if ((deduped == 0) && (started == 0) && repeatsTitle(m[2], title)) {
        deduped = 1
        continue
      }
      line = '#'.repeat(Math.min(6, m[1].length + 3)) + ' ' + m[2]
    }
    if (line.trim())
      started = 1
    if (started)
      out.push(line)
  }
  while (out.length && (out[ out.length - 1 ].trim() == ''))
    out.pop()
  return out.join('\n')
}

// A snippet usually opens with the record's own title as a heading. A short
// heading is left alone: "Tools" is a word a page may use for its own section.
function repeatsTitle
(heading, title) {
  let a, b

  a = heading.toLowerCase().trim()
  b = (title || '').toLowerCase().trim()
  return (a.length >= 12) && (b.length > 0)
         && ((b.indexOf(a) == 0) || (a.indexOf(b) == 0))
}

// The server writes N/A for what it does not know.
function fmtField
(value) {
  return ((value == null) || (value == 'N/A')) ? '' : value
}

// The server writes a full timestamp; a reader scanning results needs the date.
function fmtDate
(date) {
  return /^\d{4}-\d\d-\d\d/.test(date || '') ? date.slice(0, 10) : fmtField(date)
}
