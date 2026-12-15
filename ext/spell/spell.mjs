import * as Cmd from '../../js/cmd.mjs'
import * as Em from '../../js/Em.mjs'
import * as Mess from '../../js/mess.mjs'
import * as Prompt from '../../js/prompt.mjs'
import * as View from '../../js/view.mjs'
import * as Win from '../../js/win.mjs'
//import { d } from '../../js/mess.mjs'

import './lib/spellchecker-wasm.js'

let Checker, term

Checker = globalThis['spellchecker-wasm'].SpellcheckerWasm

function handle
(results) {
  if (results?.length)
    if (results.find(r => r.term == term))
      Mess.say('OK')
    else {
      let corr

      corr = ''
      if (results.length > 1) {
        corr = ' (OR '
        for (let i = 1; i < 5 && i < results.length; i++)
          corr += ' ' + results[i].term
        if (results.length > 5)
          corr += '...)'
        else
          corr += ')'
      }
      Mess.yell(results[0].term + corr)
    }
  else
    Mess.yell('??')
}

async function initSpell
() {
  let wasm, dict, bigram, checker

  wasm = await fetch(new URL('./lib/spellchecker-wasm.wasm', import.meta.url))
  dict = await fetch(new URL('./lib/frequency_dictionary_en_82_765.txt', import.meta.url))
  bigram = await fetch(new URL('./lib/frequency_bigramdictionary_en_243_342.txt', import.meta.url)) // Optional

  checker = new Checker(handle)
  await checker.prepareSpellchecker(wasm, dict, bigram)
  return checker
}

export
function init
() {
  let checker

  function wordAt
  (l, pos) {
    if (l.length == 0)
      return 0
    if (l[pos] == ' ')
      return 0
    while (pos > 0) {
      if (l[pos] == ' ') {
        pos++
        break
      }
      pos--
    }
    l = l.slice(pos)
    return l.split(' ')[0]
  }

  function check
  (word) {
    term = 0
    if (checker) {
      term = word.toLowerCase()
      checker.checkSpelling(term,
                            { includeUnknown: false,
                              includeSelf: true,
                              maxEditDistance: 2, // all
                              verbosity: 2 }) // all
    }
    else
      Mess.yell('Spell checker still loading')
  }

  function checkAtPoint
  (view) {
    let l, pos, word

    l = view.line
    pos = view.pos
    pos = pos.col
    word = wordAt(l, pos)
    if (word)
      check(word)
    else
      Mess.yell('??')
  }

  initSpell().then(c => checker = c)

  Cmd.add('spell check word', () => {
                                Prompt.ask({ text: 'Check spelling of',
                                             nest: 1 },
                                           text => check(text))
                              })

  Cmd.add('spell check word at point', () => {
                                         checkAtPoint(View.current())
                                       })

  Cmd.add('spell check word at click', (u, we) => {
                                         if (we?.e && (we.e.button == 0)) {
                                           let view, x, y, win

                                           view = View.current()
                                           win = Win.current()
                                           x = win.lastContextClick?.x ?? 0
                                           y = win.lastContextClick?.y ?? 0
                                           view.goXY(x, y)
                                           checkAtPoint(view)
                                         }
                                       })

  Em.on('A-$', 'spell check word at point')
}

export
function free
() {
  Cmd.remove('spell check word')
  Cmd.remove('spell check word at point')
  Cmd.remove('spell check word at click')
  // The binding is the one registration `Cmd.removeOwned` cannot take back: it
  // walks the command maps and never an event map, so without this the key
  // stays in the root map after Remove Extension and resolves to a command that
  // is gone (`Cmd.run` only warns). test/ext-free.mjs is the rule.
  Em.remove('A-$')
}
