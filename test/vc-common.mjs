import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import * as VcCommon from '../js/vc-common.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

test('stateClr', 'modified uses syntax3',
     () => {
       equal(VcCommon.stateClr('M'), '--clr-syntax3')
     })

test('stateClr', 'added uses syntax0',
     () => {
       equal(VcCommon.stateClr('A'), '--clr-syntax0')
     })

test('stateClr', 'renamed uses emph',
     () => {
       equal(VcCommon.stateClr('R'), '--clr-emph')
     })

test('stateClr', 'partially staged uses syntax4',
     () => {
       equal(VcCommon.stateClr('P'), '--clr-syntax4')
     })

test('stateClr', 'deleted uses text',
     () => {
       equal(VcCommon.stateClr('D'), '--clr-text')
     })

test('stateClr', 'untracked uses syntax1',
     () => {
       equal(VcCommon.stateClr('O'), '--clr-syntax1')
     })

test('stateClr', 'conflict uses nb2',
     () => {
       equal(VcCommon.stateClr('C'), '--clr-nb2')
     })

test('stateClr', 'unknown state falls back to text',
     () => {
       equal(VcCommon.stateClr('X'), '--clr-text')
       equal(VcCommon.stateClr(''), '--clr-text')
       equal(VcCommon.stateClr(0), '--clr-text')
     })

test('formatDate', 'empty string returns empty',
     () => {
       equal(VcCommon.formatDate(''), '')
     })

test('formatDate', 'missing date returns empty',
     () => {
       equal(VcCommon.formatDate(0), '')
     })

test('formatDate', 'today returns time padded to 20',
     () => {
       let got

       got = VcCommon.formatDate(new Date().toISOString())
       equal(got.length, 20)
       equal(/^\d{2}h\d{2} +$/.test(got), true)
     })

test('formatDate', 'other day returns date text',
     () => {
       let d, got, wd

       d = new Date(Date.now() - (3 * 24 * 60 * 60 * 1000))
       wd = [ 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat' ][d.getDay()]
       got = VcCommon.formatDate(d.toISOString())
       equal(got.startsWith(wd + ' '), true)
       equal(/^\S+ \d{4}-\d{2}-\d{2} \d{2}h\d{2}$/.test(got), true)
     })

// The annotate view (`C-x v g`) prints one row per line as
// hash, author, date, text, and parses `git annotate --line-porcelain` itself.
// Its date column was built with `getDate() + 1`, which is the day of the
// month, so every row read one day after the commit and a month end rolled
// over into a day that does not exist (2026-01-31 printed as 2026-01-32). The
// formatter below is the absolute one the annotate column needs, and this is
// where the red pin lives: the defect is a wrong number in a pure function, so
// nothing about the DOM or git has to run to see it.
test('formatCommitDate', 'formats the commit day, not the day after',
     () => {
       let date

       date = new Date(2026, 0, 31, 12, 0, 0)
       equal(VcCommon.formatCommitDate(date), '2026-01-31')
     })

test('formatCommitDate', 'pads month and day to two digits',
     () => {
       equal(VcCommon.formatCommitDate(new Date(2026, 0, 5, 12, 0, 0)), '2026-01-05')
     })

test('formatCommitDate', 'month end stays inside the month',
     () => {
       let got

       got = VcCommon.formatCommitDate(new Date(2026, 1, 28, 12, 0, 0))
       equal(got, '2026-02-28')
       equal(got.endsWith('-32'), false)
     })

test('formatCommitDate', 'the date column is ten characters wide',
     () => {
       equal(VcCommon.formatCommitDate(new Date(2026, 10, 9, 12, 0, 0)).length, 10)
     })

test('formatCommitDate', 'missing date returns empty, not NaN',
     () => {
       equal(VcCommon.formatCommitDate(undefined), '')
       equal(VcCommon.formatCommitDate(null), '')
     })

// The annotate view must call the shared formatter rather than build its own
// string: the +1 lived in js/vc.mjs and moving the code without moving the
// call site would leave the defect in place with a passing test beside it.
test('annotate', 'vc.mjs formats author-time with formatCommitDate',
     () => {
       let source

       source = Fs.readFileSync(new URL('../js/vc.mjs', import.meta.url), 'utf8')
       equal(source.includes('formatCommitDate'), true,
             'js/vc.mjs does not call VcCommon.formatCommitDate')
       equal(source.includes('getDate() + 1'), false,
             'js/vc.mjs still adds one to getDate()')
     })

test('shortReason', 'review_requested becomes review',
     () => {
       equal(VcCommon.shortReason('review_requested'), 'review')
     })

test('shortReason', 'subscribed becomes sub',
     () => {
       equal(VcCommon.shortReason('subscribed'), 'sub')
     })

test('shortReason', 'other reasons pass through',
     () => {
       equal(VcCommon.shortReason('comment'), 'comment')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
