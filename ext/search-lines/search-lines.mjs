import * as Buf from '../../js/Buf.mjs'
import * as Cmd from '../../js/cmd.mjs'
import * as Ed from '../../js/ed.mjs'
import * as Em from '../../js/Em.mjs'
import * as Hist from '../../js/hist.mjs'
import * as Mess from '../../js/mess.mjs'
import * as Mode from '../../js/mode.mjs'
import * as Pane from '../../js/Pane.mjs'
import * as Prompt from '../../js/prompt.mjs'
import * as U from '../../js/common-util.mjs'
//import { d } from '../../js/mess.mjs'

import * as CMState from '../../lib/@codemirror/state.js'
import * as CMView from '../../lib/@codemirror/view.js'

export
function init
() {
  let moSr, hist, gutter

  function go
  (p, line) {
    if (line)
      p.setBuf(line.buf, {}, view => {
                               view.bep = line.from
                             })
  }

  function goto
  (line, other) {
    if (line) {
      let p

      if (other)
        Pane.nextOrSplit()
      p = Pane.current()

      go(p, line)
    }
  }

  function follow
  (other) {
    let p, line, lines

    p = Pane.current()
    lines = p.buf.vars('Search Lines').lines
    if (lines)
      line = lines[Ed.bepRow(p.view, p.view.bep)]

    goto(line, other)
  }

  function rerun
  () {
    let p, vars, src, view

    p = Pane.current()
    vars = p.buf.vars('Search Lines')
    vars.needle ?? Mess.toss('Missing needle')
    vars.needle.length || Mess.toss('Empty needle')
    // A rerun has nothing to scan but the buffer the search scanned, so the
    // search records it. `anyView` is the live editor the scan reads lines
    // from; a source buffer with no view left cannot be re-read.
    src = vars.src ?? Mess.toss('Missing source buffer')
    view = src.anyView()
    view || Mess.toss('Source buffer is not showing')
    searchLines(p.buf.dir, src, view, vars.regex, vars.needle)
  }

  function searchLines
  (dir, target, view, regex, needle) {
    if (needle && needle.length) {
      let p, buf, name, lines, re

      if (regex)
        try {
          re = new RegExp(needle, 'i')
        }
        catch {
          Mess.yell('Invalid regex: ' + needle)
          return
        }

      hist.add(needle)

      name = 'SL: ' + needle

      buf = Buf.find(b => (b.name == name))
      if (buf)
        buf.clear()
      else {
        buf = Buf.add(name, 'Search Lines', Ed.divW(0, 0, { hideMl: 1 }), dir)
        buf.addMode('view')
      }
      buf.opts.set('core.lint.enabled', 0)
      buf.opts.set('minimap.enabled', 0)
      buf.vars('Search Lines').needle = needle
      buf.vars('Search Lines').regex = regex
      // The buffer this scan reads lines from is the only thing a rerun can
      // scan again; there is no other record of it.
      buf.vars('Search Lines').src = target
      if (re)
        regex = re
      {
        let psn

        // have to do this before the view closes
        // really need to persist the views somehow

        lines = []
        psn = Ed.Backend.makePsn(view, Ed.Backend.makeBep(view, 0, 0))
        do {
          let text

          text = Ed.Backend.lineAtBep(view, psn.bep)
          if (regex ? regex.test(text) : U.includes(text, needle, 1))
            lines.push({ text, from: psn.bep, row: Ed.bepRow(view, psn.bep), buf: view.buf })
        }
        while (psn.lineNext())
        buf.vars('Search Lines').lines = lines
      }
      p = Pane.current()
      p.setBuf(buf, {}, v => {
                          v.insert(lines.map(line => line.text).join('\n'))
                          if (lines.length)
                            v.insert('\n')
                          v.bufStart()
                        })
    }
    else if (typeof needle == 'string')
      Mess.say('Empty')
    else
      Mess.say('Error')
  }

  function prompt
  (regex) {
    let p

    p = Pane.current()
    Prompt.ask({ text: 'Search lines',
                 hist,
                 nest: 1 },
               needle => searchLines(p.dir, p.buf, p.view, regex, needle))
  }

  function search
  (u, regex) {
    prompt(regex)
  }

  class NumberMarker extends CMView.GutterMarker {
    constructor
    (number) {
      super()
      this.number = number
    }
    toDOM
    () {
      return globalThis.document.createTextNode(this.number)
    }
  }

  gutter = CMView.gutter({ class: 'search_lines-lineNumbers',
                           domEventHandlers: { mousedown
                                               (cmView, resultLine) {
                                                 let view

                                                 view = cmView.bred?.view
                                                 if (view) {
                                                   let lines, line

                                                   lines = view.buf.vars('Search Lines').lines
                                                   if (lines)
                                                     line = lines[Ed.bepRow(view, resultLine.from)]
                                                   if (line)
                                                     goto(line)
                                                 }
                                               } },
                           lineMarker
                           (cmView, resultLine) {
                             let view

                             view = cmView.bred?.view
                             if (view) {
                               let lines, line

                               lines = view.buf.vars('Search Lines').lines
                               if (lines)
                                 line = lines[Ed.bepRow(view, resultLine.from)]
                               if (line)
                                 return new NumberMarker(line.row + 1)
                             }
                             return null
                           } })

  hist = Hist.ensure('search lines')

  moSr = Mode.add('Search Lines',
                  { viewInit: Ed.viewInit,
                    viewCopy: Ed.viewCopy,
                    initFns: Ed.initModeFns,
                    wexts: [ { backend: 'cm',
                               make: () => gutter,
                               part: new CMState.Compartment } ],
                    parentsForEm: 'ed' })

  Cmd.add('rerun', () => rerun(), moSr)
  Cmd.add('select', () => follow(), moSr)
  Cmd.add('select in other pane', () => follow(1), moSr)

  Em.on('Enter', 'select', moSr)
  Em.on('g', 'rerun', moSr)
  Em.on('o', 'select in other pane', moSr)

  Cmd.add('search lines', search)
  Cmd.add('match lines', u => search(u, 1))

  Cmd.add('list matching lines',
          () => Mess.yell('Use Search Lines or Match Lines'))
}

export
function free
() {
  Cmd.remove('search lines')
  Cmd.remove('match lines')
  Cmd.remove('list matching lines')
  Mode.remove('Search Lines')
}
