import { equal } from 'node:assert/strict'
import Fs from 'node:fs'

// The session list is a four-column grid (`code-sessions-w`): delete, id,
// last activity, title. Every class a row writes into it has a rule in
// ext/code/code.css, including `code-sessions-del`, the ✗ delete button that
// ext/code/sessions.mjs writes in all three of its row shapes. Its siblings in
// the same row (`code-sessions-id`, `code-sessions-age`, `code-sessions-agent`,
// `code-sessions-snippet`) all have rules, and the two other buttons in the
// buffer's header (`code-sessions-search` and `code-sessions-subagents`) both
// say they are clickable and give hover feedback. Without a rule the ✗ drew in
// the default font inside a row of monospace columns, so the first
// (min-content) track sized itself to a glyph that did not match the columns
// beside it, and nothing said it could be clicked.
//
// These tests read the stylesheet rather than the DOM because what is being
// pinned is the declaration that makes the column part of the grid: a browser
// is not part of the suite. The assertions are on parsed values, not on
// substrings, so reformatting the file cannot make one pass and a rule that
// names a property but not the value cannot either.

let css, sources, tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// Comments are stripped first: the rules this file pins carry comments of their
// own, and a scanner that leaves one in the selector sees `.code-sessions-del`
// as part of a comment and finds no rule at all.
function strip
(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '')
}

function selectorList
(text) {
  return text.split(',').map(s => s.replace(/\s+/g, ' ').trim())
}

// The declaration blocks of `selector`, in source order, so a later rule
// overrides an earlier one exactly as the browser would. Empty when no rule
// names it.
function blocks
(source, selector) {
  let found, re, m

  found = []
  re = /([^{}]+)\{([^{}]*)\}/g
  while ((m = re.exec(strip(source))))
    if (selectorList(m[ 1 ]).includes(selector))
      found.push(m[ 2 ])
  return found
}

// The value of `prop` for `selector`, last declaration winning.
function value
(source, selector, prop) {
  let decls, i

  decls = blocks(source, selector).join(';')
  i = decls.split(';').length - 1
  while (i >= 0) {
    let one, colon

    one = decls.split(';')[ i ].trim()
    colon = one.indexOf(':')
    if ((colon > 0) && (one.slice(0, colon).trim() == prop))
      return one.slice(colon + 1).trim()
    i -= 1
  }
  return undefined
}

// The `code-` classes a selector names, comments stripped first, so a class
// only mentioned in a comment is not mistaken for one a rule dresses.
function selectorClasses
(source) {
  let out, re, m

  out = []
  re = /([^{}]+)\{/g
  while ((m = re.exec(strip(source))))
    (m[ 1 ].match(/\.code-[A-Za-z0-9_-]+/g) || []).forEach(c => out.push(c.slice(1)))
  return out
}

// A class is written when a source names it whole, or when a source appends a
// quoted suffix to a written base. `laneMark` builds `code-msg-mark-stopped`
// as `base + '-stopped'`, so a check on the literal name alone would call a
// constructed class dead.
function whole
(cls, text) {
  return new RegExp('(^|[^A-Za-z0-9_-])' + cls + '($|[^A-Za-z0-9_-])').test(text)
}

function written
(cls) {
  let cut

  if (sources.some(text => whole(cls, text)))
    return 1
  cut = cls.lastIndexOf('-')
  while (cut > 0) {
    let base, tail

    base = cls.slice(0, cut)
    tail = cls.slice(cut)
    if (sources.some(text => whole(base, text) && text.includes('\'' + tail + '\'')))
      return 1
    cut = cls.lastIndexOf('-', cut - 1)
  }
  return 0
}

tests = {}
css = Fs.readFileSync(new URL('../ext/code/code.css', import.meta.url), 'utf8')
sources = []
for (let dir of [ 'js', 'ext/code' ])
  for (let name of Fs.readdirSync(new URL('../' + dir, import.meta.url)))
    if (/\.mjs$/.test(name))
      sources.push(Fs.readFileSync(new URL('../' + dir + '/' + name, import.meta.url), 'utf8'))

test('rows', 'every class a session row writes has a rule',
     () => {
       // The classes the row writes that have no dedicated test below. A class
       // written and never styled draws as a plain glyph inside the grid instead
       // of as a cell in it. (`code-sessions-title` and `code-sessions-age` are
       // pinned by their own tests.)
       [ '.code-sessions-del',
         '.code-sessions-id',
         '.code-sessions-agent',
         '.code-sessions-first',
         '.code-sessions-snippet' ].forEach(selector => {
                                              equal(blocks(css, selector).length > 0,
                                                    true,
                                                    selector + ' is written by a session row and has no rule')
                                            })
     })

// A search hit's snippet is clipped with `overflow: hidden` so the `…` it
// carries is the only ellipsis in the row. That declaration is also what sizes
// the snippet's grid row wrong: the rows are implicit (`auto`), and an `auto`
// row's automatic minimum is the item's min-content height -- but an item with
// `overflow` other than `visible` has *no* automatic minimum, so the row is free
// to shrink to whatever height the tracks above it leave over. Measured in
// Chromium with this sheet and the markup `showSearchResults` writes, a list of
// eight hits in a 480px pane at 800px wide rendered every snippet 8px tall
// instead of 27px: the row showed the top of one line and nothing else, which is
// the report ("i can only see the top half of the text"). `grid-auto-rows:
// min-content` gives every row its content height instead, and it is scoped to
// the list, not to the snippet: the same measurement on a list of eight plain
// session rows -- no snippets, so no `overflow: hidden` -- is byte-for-byte the
// same heights before and after.
//
// Asserted on the parsed declarations rather than a rendered box, like the rest
// of this file, and both halves are asserted: a test that only said "the grid
// names a row height" would pass if the snippet stopped clipping, and one that
// only said "the snippet clips" would pass with the defect present.
test('snippet', 'a clipped snippet still gets a row tall enough to read',
     () => {
       equal(value(css, '.code-sessions-snippet', 'overflow'),
             'hidden',
             'the snippet no longer clips, so the automatic minimum is back but ' +
             'the row also lost the single ellipsis it relies on')
       equal(value(css, '.code-sessions-w', 'grid-auto-rows'),
             'min-content',
             'the list leaves its rows `auto`, and a snippet with `overflow: ' +
             'hidden` has no automatic minimum, so its row shrinks to what is ' +
             'left over and shows part of one line')
     })

// The other half of the snippet's row: it spans every column
// (`grid-column: 1 / -1`) so it can draw under the title and the first prompt,
// and its `white-space: nowrap` gives it a max-content width as wide as the
// whole snippet. A track sized `auto` takes that width, so the grid grows past
// the pane and the snippet's own `overflow: hidden` never clips anything -- the
// pane cuts the list instead, and the ellipsis it carries is never drawn.
// Measured in Chromium with this sheet and the markup `showSearchResults`
// writes, two hits with snippets in a 720px pane gave a grid of scrollWidth
// 1139 against clientWidth 720, and the snippet measured 1123px wide: the title
// column had been squeezed to 29px. Bounding the last track -- `minmax(0, 1fr)`
// -- brings the grid back to 720 and the snippet to 704px with its ellipsis, and
// a plain list measured identically before and after (18/29/641), so the search
// list and the open list agree. Both text tracks keep that bound.
//
// Asserted on the parsed tracks rather than a rendered box, like the rest of
// this file: the rule is that the track a nowrap, column-spanning snippet shares
// is allowed to shrink, and an `auto` or a bare `1fr` (whose minimum is
// max-content) is not.
test('snippet', 'a column-spanning snippet does not widen the list past its pane',
     () => {
       let tracks

       tracks = value(css, '.code-sessions-w', 'grid-template-columns')
       equal(typeof tracks, 'string', 'the list has no column template')
       tracks = tracks.split(/\s+(?![^(]*\))/)
       equal(tracks.length, 5, 'the list is no longer a five-column grid: ' + tracks)
       equal(tracks[ 0 ], 'min-content', 'the button column changed size')
       equal(tracks[ 1 ], 'minmax(min-content, max-content)', 'the id column changed size')
       equal(tracks[ 2 ], 'min-content', 'the age column changed size')
       equal(tracks[ 3 ], 'minmax(0, 1fr)', 'the title track changed size')
       equal(tracks[ 4 ],
             'minmax(0, 1fr)',
             'the first-prompt track lets a snippet\'s nowrap max-content widen ' +
             'the grid past the pane, so the snippet is cut by the pane instead ' +
             'of by its own ellipsis')
     })

// The title and the first prompt share what the fixed columns leave. Each one
// clips its own text: the title is no longer the last column, so text that ran
// past it would cover the first-prompt cell, and a prompt that ran past itself
// would widen the grid.
test('first prompt', 'both text columns clip to one line inside their track',
     () => {
       [ '.code-sessions-title', '.code-sessions-first' ].forEach(selector => {
                                                                    equal(value(css, selector, 'overflow'),
                                                                          'hidden',
                                                                          selector + ' does not clip, so its text spills into the next cell')
                                                                    equal(value(css, selector, 'text-overflow'),
                                                                          'ellipsis',
                                                                          selector + ' is clipped with no ellipsis to mark it')
                                                                    equal(value(css, selector, 'white-space'),
                                                                          'nowrap',
                                                                          selector + ' wraps, so a long text makes the row tall')
                                                                  })
     })

// A row is one element so the selected row can carry a single background across
// the whole grid: the cells are still in the list's columns, because the row
// spans them and subgrids them, which is what keeps the age and title columns
// lined up across rows. The row gap repeats the list's gap for the snippet a
// search hit puts under its cells, and the same `min-content` row sizing keeps
// that snippet from shrinking away (see the snippet test below).
test('rows', 'a row is one element that keeps the list columns',
     () => {
       equal(value(css, '.code-sessions-row', 'grid-column'),
             '1 / -1',
             'a row does not span the list\'s columns')
       equal(value(css, '.code-sessions-row', 'display'),
             'grid',
             'a row is not the grid its cells are laid out in')
       equal(value(css, '.code-sessions-row', 'grid-template-columns'),
             'subgrid',
             'a row does not share the list\'s tracks, so its columns drift from the rows beside it')
       equal(value(css, '.code-sessions-row', 'grid-auto-rows'),
             'min-content',
             'a row leaves its snippet `auto`, which has no automatic minimum')
       equal(value(css, '.code-sessions-row', 'row-gap'),
             '0.5rem',
             'a search hit\'s snippet no longer has the gap its cells had from the list')
     })

// One row is always selected: Enter opens it and n/p move it. The fill is the
// same one Dir marks its current row with and Execute its current command.
test('rows', 'the selected row is filled like the current row in other lists',
     () => {
       equal(value(css, '.code-sessions-current', 'background-color'),
             'var(--clr-fill)',
             'the selected row has no fill, so the list does not say which row Enter opens')
     })

test('delete', 'the delete button is a control, not a stray glyph',
     () => {
       // The row's other two columns are monospace and the grid's first track is
       // `min-content`, so the ✗ has to be the same glyph family or the column
       // sizes itself to a different character than the two beside it.
       equal(value(css, '.code-sessions-del', 'font-family'),
             'var(--font-monospace)',
             'the delete button is not in the row\'s monospace font')
       equal(value(css, '.code-sessions-del', 'cursor'),
             'pointer',
             'the delete button is not marked clickable')
       equal(value(css, '.code-sessions-del', 'user-select'),
             'none',
             'the delete button stays selectable, so a second click selects text ' +
             'instead of opening the row')
       equal(value(css, '.code-sessions-del:hover', 'background-color') == undefined,
             false,
             'the delete button gives no hover feedback; its sibling buttons do')
     })

// The age is a min-content column between the id and the title. It is
// right-aligned so the titles start at the same x whatever the value is, and
// monospace so `now`, `3d` and `3mo` do not shift the column about.
test('age', 'the last activity is monospace and right-aligned',
     () => {
       equal(value(css, '.code-sessions-age', 'font-family'),
             'var(--font-monospace)',
             'the age is in the row\'s monospace font')
       equal(value(css, '.code-sessions-age', 'text-align'),
             'right',
             'the age is not right-aligned, so the title starts at a different x per row')
       equal(value(css, '.code-sessions-age', 'white-space'),
             'nowrap',
             'the age can wrap and make its row two lines tall')
     })

test('lane', 'the lane word is dressed only when it opens the lane',
     () => {
       // The word in front of a lane's line in the transcript (`Task:` /
       // `Subsession:`) is the link to that lane's tab, and it carries
       // `code-msg-tab-link` whether or not there is a lane to open: `ui.mjs`
       // builds the span with no attributes when a lane still has no session id,
       // and that span opens nothing. So the dress is qualified on the
       // `data-run` a link carries, and a rule on the class alone would dress a
       // word that is not one.
       equal(blocks(css, '.code-msg-tab-link').length, 0,
             'a rule on code-msg-tab-link alone dresses the word of a lane that ' +
             'opens nothing')
       equal(blocks(css, '.code-msg-tab-link[data-run]').length > 0, true,
             'the word that opens a lane\'s tab has no rule, so the link it is ' +
             'reads as the plain accent text beside it')
       // Named rather than inherited from bred.css's `span[data-run]`, because
       // the word's own `.code-msg-subagent-task` accent is one specificity step
       // behind the generic rule: make that accent more specific and the word
       // goes on opening a tab while reading as the plain accent text beside it,
       // with no browser and no test noticing.
       equal(value(css, '.code-msg-tab-link[data-run]', 'color'),
             'var(--clr-emph)',
             'the lane word that opens a tab is not emphasised as the link it is')
     })

test('lane', 'a lane\'s head stays at the top of its transcript',
     () => {
       // The head (`Main Subsession: ...`) is the only thing that names the lane
       // whose transcript is showing, and it is the first thing a long
       // transcript scrolls away -- exactly when the reader needs it. It sticks
       // like `.code-h`, and the fill is what the messages scroll under.
       equal(value(css, '.code-out-head', 'position'),
             'sticky',
             'a lane\'s head scrolls away with its transcript, so a reader scrolled ' +
             'up cannot tell which lane is showing')
       equal(value(css, '.code-out-head', 'top'),
             '0',
             'the lane head does not stick to the top of the transcript')
       equal(value(css, '.code-out-head', 'z-index'),
             '1',
             'the lane head leaves the messages to paint over it')
       equal(value(css, '.code-out-head', 'background'),
             'var(--clr-fill)',
             'the lane head has no fill, so the transcript shows through it')
     })

test('stop', 'the armed stop control turns the error colour',
     () => {
       equal(value(css, '.code-stop.code-stop-warn > img', 'filter'),
             'var(--filter-clr-nb3)',
             'the first stop press does not mark the control as a confirm step')
     })

test('stop', 'the control keeps the nav margin on its right',
     () => {
       equal(value(css, '.code-stop', 'margin-right'), value(css, '.code-nav', 'margin-left'),
             'the stop control does not use the nav margin')
       equal(value(css, '.code-stop', 'margin-right') == undefined, false,
             'the stop control has no right margin')
     })

test('rules', 'every class a selector names is written by a source',
     () => {
       // A rule whose class no source writes dresses nothing, and a rename
       // leaves it behind to be read as the live rule: `code-patch-view`
       // outlived the rename to `code-patch-ed`, and `code-msg-ts-agent` the
       // replacement by `code-msg-foot`.
       let dead

       dead = selectorClasses(css).filter(cls => written(cls) == 0)
       equal(dead.length, 0,
             'these selectors name a class nothing writes: ' + dead.join(', '))
     })

test('patch', 'the patch editor keeps the monospace its dead rule set',
     () => {
       // `code-patch-view .cm-scroller` set the patch editor's font; deleting
       // the dead selector must not lose the dress, which the rule on the live
       // container already carries.
       equal(value(css, '.code-patch-ed', 'font-family'),
             'var(--font-monospace)',
             'the patch editor is no longer monospace after the dead rename was deleted')
     })

// The user's message, the agent name under it and the time beside that name are
// one voice: they share a colour, and it is the user's own. In a lane the same
// slot holds the prompt this app's agent sent, so it wears the agent's violet
// there -- cyan is the person at the keyboard, and a lane has none of those.
test('colour', 'the user side has its own accent, and a lane\'s is the agent\'s',
     () => {
       equal(value(css, '.code-msg-user .code-msg-text', 'border-right'),
             '0.25rem solid var(--clr-syntax1)',
             'the user message border is not the user accent')
       equal(value(css, '.code-msg-ts-user .code-msg-timestamp', 'color'),
             'var(--clr-syntax1)',
             'the date under a user message does not share its accent')
       equal(value(css, '.code-msg-ts-user .code-msg-agent', 'color'),
             'var(--clr-syntax1)',
             'the agent name under a user message does not share its accent')
       equal(value(css, '.code-out[data-sessionid] .code-msg-user .code-msg-text', 'border-right-color'),
             'var(--clr-syntax3)',
             'a lane\'s prompt keeps the user cyan, which says a human sent it')
       equal(value(css, '.code-out[data-sessionid] .code-msg-ts-user .code-msg-timestamp', 'color'),
             'var(--clr-syntax3)',
             'and its time does not follow the message into the agent\'s accent')
       // Everything in a lane is the lane's, its dates included: the hover foot
       // under a response and the time its bar ends with.
       equal(value(css, '.code-out[data-sessionid] .code-msg-timestamp', 'color'),
             'var(--clr-syntax0)',
             'a lane\'s response date wears the assistant accent, not the lane\'s')
       equal(value(css, '.code-out-status', 'color'),
             'var(--clr-syntax0)',
             'the time a lane ended wears the assistant accent, not the lane\'s')
       // The strip's version is a fact beside the model, and its tokens are the
       // user's turn: plain text and the user accent, not the strip's violet.
       equal(value(css, '.code-under-version', 'color'),
             'var(--clr-text)',
             'the version is dressed as an accent instead of plain text')
       equal(value(css, '.code-under-tokens', 'color'),
             'var(--clr-syntax1)',
             'the token count does not wear the user accent')
     })

// The under-bar's left cell is the turn's news and the only cell that can be
// long: a retry carries the provider's whole error, and a backend that answers
// with a JSON body hands it hundreds of characters with no space in them. It
// cannot share the strip's single row -- the model and the facts size the tracks
// by their own min-content first, so the news gets only the leftover, which
// measured 12 lines tall at 1000px and a two-character column at 700px -- so a
// retry takes a row of its own and the model and the facts move under it. That
// split is asserted here, and so is the cell giving way rather than widening the
// strip: without `min-width: 0` its automatic minimum is its longest token, and
// without a break opportunity that token spills out of its column.
test('bar', 'a long retry reason gets a row of its own and wraps there',
     () => {
       equal(value(css, '.code-under-status.code-under-retry', 'grid-column'),
             '1 / -1',
             'the retry reason keeps one column, so it wraps in the leftover ' +
             'space the facts leave rather than in the pane')
       equal(value(css, '.code-under-retry ~ .code-under-model', 'grid-row'),
             '2',
             'the model stays on the reason\'s row instead of dropping under it')
       equal(value(css, '.code-under-retry ~ .code-under-model', 'grid-column'),
             '2',
             'the model leaves its centred column, so the strip changes shape')
       equal(value(css, '.code-under-retry ~ .code-under-end', 'grid-row'),
             '2',
             'the facts stay on the reason\'s row instead of dropping under it')
       equal(value(css, '.code-under-retry ~ .code-under-end', 'grid-column'),
             '3',
             'the facts leave their right-hand column, so they no longer end at ' +
             'the pane\'s edge')
       equal(value(css, '.code-under-status', 'min-width'),
             '0',
             'the news cell keeps its auto minimum, so one long token widens its ' +
             'track and pushes the right-hand facts out of the pane')
       equal(value(css, '.code-under-status', 'overflow-wrap'),
             'anywhere',
             'the message does not break its unbreakable tokens, so a JSON body ' +
             'spills out of its column instead of wrapping')
       equal(value(css, '.code-under-status', 'white-space'),
             undefined,
             'the message is forced onto one line, and the retry reason is ' +
             'exactly the text that does not fit on one')
       equal(value(css, '.code-under-status', 'overflow'),
             undefined,
             'the strip clips the retry text instead of wrapping it')
     })

// A lane's bar is the main strip's peer, so it inherits the app font the main
// strip inherits. Setting monospace here made the same model read as a different
// kind of readout in a lane tab.
test('lane', 'a lane\'s bar inherits the app font like the main strip',
     () => {
       equal(value(css, '.code-out-foot', 'font-family'), undefined,
             'the lane bar has a font of its own, so its model reads differently from the main one')
     })

// And a lane that has ended finishes it the way a turn's footer in Main does:
// the time it ended, then the model beside it, at the left.
test('lane', 'an ended lane lays its time out beside the model',
     () => {
       equal(value(css, '.code-out-foot-done', 'display'), 'flex',
             'the ended lane keeps the running bar\'s grid, which centres the model away from the time')
       equal(value(css, '.code-out-foot-done .code-out-model', 'text-align'), 'left',
             'the model stays centred in its column instead of sitting beside the time')
       equal(value(css, '.code-out-foot-done .code-out-status', 'font-size'),
             '0.9rem',
             'the time is a different size from the one Main\'s footer shows')
     })

// The scroller's right inset has to include the custom scrollbar's gutter, and
// only while the bar is drawn: the bar is set up for every view and
// `.bred-has-scrollbar` reserves its gutter permanently, so a constant inset left
// a 14px hole beside the transcript with nothing to scroll. The bar is a later
// sibling of the scroller in the pane, and it carries `bred-scrollbar-hidden`
// when there is nothing to scroll.
test('scroll', 'the transcript inset keeps the gutter only while the bar is drawn',
     () => {
       equal(value(css, '.code-w', 'padding-right'), undefined,
             'the transcript insets itself for a bar that may not be drawn')
       equal(value(css, '.code-w:has(~ .bred-scrollbar:not(.bred-scrollbar-hidden))', 'padding-right'),
             'calc(0.5rem + var(--scrollbar-size))',
             'a drawn bar still overlaps the transcript\'s right edge')
     })

test('parser', 'the parser finds and misses selectors honestly',
     () => {
       // A parser that returned declarations for anything would make the tests
       // above pass whatever the stylesheet says.
       equal(blocks(css, '.no-such-class').length, 0)
       equal(value(css, '.no-such-class', 'color'), undefined)
       equal(value(css, '.code-sessions-w', 'color'), undefined,
             'a rule without the property has no value for it')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
