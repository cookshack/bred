import * as WodeCommon from './wode-common.mjs'

import * as CMState from '../lib/@codemirror/state.js'
import * as CMView from '../lib/@codemirror/view.js'

// markFromDec and makeDecorator keep their functions but lose their `export`:
// nothing outside this module names either (test/wode-decor-exports.mjs). Only
// makeDecor is re-exported, by js/wode.mjs.
function markFromDec
(dec) {
  let m

  if (dec.ref)
    return { ref: dec.ref }

  m = {}

  if (dec.rules)
    m.class = dec.rules.map(c => 'bred-rule-' + c).join(' ')
  if (dec.attr)
    m.attributes = dec.attr

  if (dec.line)
    return { line: CMView.Decoration.line(m) }
  return { mark: CMView.Decoration.mark(m) }
}

export
function makeDecor
(spec) {
  return markFromDec(spec)
}

function makeDecorator
(spec) {
  let marks

  function makeDecorations
  (edview) {
    let builder

    builder = new CMState.RangeSetBuilder()

    for (let { from: visibleFrom, to: visibleTo } of edview.visibleRanges)
      for (let pos = visibleFrom; pos <= visibleTo;) {
        let line, match

        line = edview.state.doc.lineAt(pos)
        match = line.text.match(spec.regex)
        if (match)
          for (let i = 1; i < match.indices.length; i++) {
            let index, from, to, mark

            index = match.indices[i]
            from = line.from + index[0]
            to = line.from + index[1]
            mark = marks[i - 1]
            if (mark?.ref) {
              let view

              view = edview.state.facet(WodeCommon.bredView())
              if (view) {
                let markR

                markR = mark.ref(view, match, line)
                if (markR?.mark)
                  builder.add(from, to, markR.mark)
                else if (markR?.line)
                  builder.add(line.from, line.from, markR.line)
                // A ref that returns nothing declines the decoration: 0 is the
                // documented answer (js/shell.mjs's refCmdLine gives it for
                // every shell line that is not the echoed command), so it is
                // not a fault to report. A decoration path must not write to
                // the user's Messages log in any case.
              }
            }
            else if (mark?.mark)
              builder.add(from, to, mark.mark)
            else if (mark?.line)
              builder.add(line.from, line.from, mark.line)
            else if (mark) {
              // intentionally skipped
            }
          }
        pos = line.to + 1
      }

    return builder.finish()
  }

  class Pv {
    constructor
    (ed) {
      this.decorations = makeDecorations(ed)
    }

    update
    (update) {
      if (update.docChanged || update.viewportChanged)
        this.decorations = makeDecorations(update.view)
    }
  }

  marks = spec.decor.map(markFromDec)

  return CMView.ViewPlugin.fromClass(Pv, { decorations: v => v.decorations })
}

export
function decorate
(view, mode) {
  let decorators

  decorators = mode?.decorators?.map(makeDecorator) || []
  view.ed.dispatch({ effects: view.wode.decorMode.reconfigure(decorators) })
}
