import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

import { countFlake, summarise } from '../bin/core-measure.mjs'

// Two pure halves, so the measure's arithmetic is tested without running c8 for
// two minutes: picking the core modules out of a c8 summary, and counting a
// flake batch. A measure that is wrong is worse than no measure.

let tests, root

tests = {}

root = Path.dirname(Path.dirname(Url.fileURLToPath(import.meta.url)))

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

let summary, wanted

wanted = [ 'js/buf.mjs', 'js/view.mjs' ]

summary = { total: { lines: { covered: 1, total: 1 }, branches: { covered: 1, total: 1 } },
            '/x/js/buf.mjs': { lines: { covered: 50, total: 100 },
                               branches: { covered: 3, total: 4 } },
            '/x/js/view.mjs': { lines: { covered: 9, total: 10 },
                                branches: { covered: 1, total: 2 } },
            '/x/js/man.mjs': { lines: { covered: 0, total: 100 },
                               branches: { covered: 0, total: 100 } } }

// The population the measure declares, read from its own source. Importing the
// list would need the script to export it, and the check is about what the
// script names rather than about anything it computes: the list is a literal
// array of quoted paths, so the same regex the file is written in reads it.
function population
() {
  let text, m, list

  text = Fs.readFileSync(Path.join(root, 'bin', 'core-measure.mjs'), 'utf8')
  // Up to the `]` that closes the list, and no further: a non-greedy match that
  // also demanded the last line's indentation silently dropped that line, which
  // is how this check first passed while naming none of the last three modules.
  m = /\nmodules = \[([^\]]*)\]/.exec(text)
  equal(m == null, false, 'bin/core-measure.mjs still declares a `modules` array')
  list = m[ 1 ].match(/'([^']+)'/g) || []
  return list.map(s => s.slice(1, -1))
}

function picksAndSums
() {
  let res

  res = summarise(summary, wanted)

  equal(res.modules, 2)
  equal(res.files[ 'js/buf.mjs' ].lines, 50)
  equal(res.files[ 'js/view.mjs' ].branches, 50)
  // 59 of 110 lines, counted rather than averaged: a small file cannot weigh
  // the same as a large one.
  equal(res.total.lines, 53.6)
  equal(res.total.branches, 66.7)
  equal(res.missing.length, 0)
}

function namesWhatItDidNotFind
() {
  let res

  res = summarise(summary, [ 'js/buf.mjs', 'js/nope.mjs' ])

  equal(res.missing[ 0 ], 'js/nope.mjs')
}

function countsFlake
() {
  let res

  res = countFlake([ { file: 'a', ok: 1 }, { file: 'a', ok: 0, timeout: 0 },
                     { file: 'a', ok: 0, timeout: 1 }, { file: 'a', ok: 1 } ])

  equal(res.runs, 4)
  equal(res.failures, 2)
  equal(res.timeouts, 1)
}

// `summarise` names a module whose coverage entry is missing, which is the alarm
// that catches a module that stopped being loaded. That alarm is worthless if
// the population itself names a file that does not exist: it then reports the
// same missing module on every run, so a real disappearance looks like the
// background noise. `js/save.mjs` was that entry -- the file has never been in
// this repository, and all fourteen core records in history.jsonl name it.
function everyNamedModuleExists
() {
  let names, absent

  names = population()
  equal(names.length > 0, true, 'the modules list was read: ' + names.join(' '))
  absent = names.filter(n => Fs.existsSync(Path.join(root, n)) == 0)
  equal(absent.length, 0, 'every module the core measure lists exists: ' + absent.join(', '))
}

test('coverage', 'the core modules are picked out and their counts summed', picksAndSums)
test('coverage', 'a module the summary does not have is named', namesWhatItDidNotFind)
test('flake', 'runs, failures and timeouts are counted', countsFlake)
test('population', 'every module the measure lists exists on disk', everyNamedModuleExists)

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
