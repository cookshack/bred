import { div } from '../../js/dom.mjs'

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

let searchSeq

async function searchBufs
(dir, regex, needle, hist) {
  if (needle && needle.length) {
    let p, buf, name, lines, re, seq

    if (regex)
      try {
        re = new RegExp(needle, 'i')
      }
      catch {
        Mess.yell('Invalid regex: ' + needle)
        return
      }

    seq = (searchSeq || 0) + 1
    searchSeq = seq
    hist.add(needle)

    name = 'Search Buffers: ' + needle

    buf = Buf.find(b => (b.name == name))
    if (buf)
      buf.clear()
    else {
      buf = Buf.add(name, 'Search Buffers', Ed.divW(0, 0, { hideMl: 1 }), dir)
      buf.addMode('view')
    }
    buf.opts.set('core.lint.enabled', 0)
    buf.opts.set('minimap.enabled', 0)
    buf.vars('Search Buffers').needle = needle
    buf.vars('Search Buffers').regex = regex
    if (re)
      regex = re
    lines = []
    {
      let bufs

      bufs = []
      Buf.forEach(buffer => buffer.ed && bufs.push(buffer))
      for (let buffer of bufs) {
        let psn

        if (seq < searchSeq)
          return
        psn = buffer.makePsn()
        do {
          let text

          text = await psn.line
          if (seq < searchSeq)
            return
          if (typeof text == 'string') {
            if (regex ? regex.test(text) : U.includes(text, needle, 1))
              lines.push({ text, from: psn.bep, row: psn.row, buffer })
          }
          else
            Mess.say('Error: line ' + (psn.row + 1) + ' missing from ' + buffer.name)
        }
        while (await psn.lineNext())
      }
    }
    if (seq < searchSeq)
      return
    buf.vars('Search Buffers').lines = lines
    p = Pane.current()
    p.setBuf(buf, {}, view => {
                        view.insert(lines.map(line => line.text).join('\n'))
                        if (lines.length)
                          view.insert('\n')
                        view.bufStart()
                      })
  }
  else if (typeof needle == 'string')
    Mess.say('Empty')
  else
    Mess.say('Error')
}

export
function init
() {
  let moSr, hist, gutter

  function go
  (p, line) {
    if (line)
      p.setBuf(line.buffer, {}, view => {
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
    lines = p.buf.vars('Search Buffers').lines
    if (lines)
      line = lines[Ed.bepRow(p.view, p.view.bep)]

    goto(line, other)
  }

  function rerun
  () {
    let p, needle, regex

    p = Pane.current()
    needle = p.buf.vars('Search Buffers').needle ?? Mess.toss('Missing needle')
    needle.length || Mess.toss('Empty needle')
    // The stored `regex` is the flag searchBufs was given, not the RegExp it
    // derived, and searchBufs derives it again -- so passing the flag re-applies
    // the same match the first search used.
    regex = p.buf.vars('Search Buffers').regex
    searchBufs(p.dir, regex, needle, hist)
  }

  function prompt
  (regex) {
    let p

    p = Pane.current()
    Prompt.ask({ text: 'Search Buffers',
                 hist,
                 nest: 1 },
               needle => searchBufs(p.dir, regex, needle, hist))
  }

  function search
  (u, regex) {
    prompt(regex)
  }

  class Marker extends CMView.GutterMarker {
    constructor
    (name, num) {
      super()
      this.name = name
      this.num = num
    }
    toDOM
    () {
      return div([ div(this.name), div(this.num) ])
    }
  }

  gutter = CMView.gutter({ class: 'search_buffers-lineNumbers',
                           domEventHandlers: { mousedown
                                               (cmView, resultLine) {
                                                 let view

                                                 view = cmView.bred?.view
                                                 if (view) {
                                                   let lines, line

                                                   lines = view.buf.vars('Search Buffers').lines
                                                   if (lines)
                                                     line = lines[Ed.bepRow(view, resultLine.from)]
                                                   if (line)
                                                     goto(line)
                                                 }
                                               }
                                             },
                           lineMarker
                           (cmView, resultLine) {
                             let view

                             view = cmView.bred?.view
                             if (view) {
                               let lines, line

                               lines = view.buf.vars('Search Buffers').lines
                               if (lines)
                                 line = lines[Ed.bepRow(view, resultLine.from)]
                               if (line)
                                 return new Marker(line.buffer.name, line.row + 1)
                             }
                             return null
                           } })

  hist = Hist.ensure('search lines') // shared w search-lines

  moSr = Mode.add('Search Buffers',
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

  Cmd.add('search buffers', search)
  Cmd.add('match buffers', u => search(u, 1))
}

export
function free
() {
  Cmd.remove('search buffers')
  Cmd.remove('match buffers')
  Mode.remove('Search Buffers')
}
