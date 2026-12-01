import { equal } from 'node:assert/strict'
import { completionText } from '../js/prompt-file.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// The listing names are bare (`project/`), while the prompt's text is whatever
// the user typed, which may be a path. `Tab` has to insert the bare name onto
// the directory the user typed, not replace the text with the bare name: the
// old guard compared the bare prefix with the whole path, so `/tmp/pro` never
// completed (7 < 8) and `~/pro` became `project`, losing the `~/`.
test('completionText', 'a relative name completes to the name',
     () => {
       equal(completionText('pro', [ 'project/', 'projects/' ]), 'project')
     })

test('completionText', 'an absolute path keeps its directory',
     () => {
       equal(completionText('/tmp/pro', [ 'project/', 'projects/' ]), '/tmp/project')
     })

test('completionText', 'a bare trailing slash completes in that directory',
     () => {
       equal(completionText('/tmp/', [ 'Documents/', 'Downloads/' ]), '/tmp/Do')
     })

test('completionText', 'a home path keeps its tilde',
     () => {
       equal(completionText('~/pro', [ 'project/', 'projects/' ]), '~/project')
     })

test('completionText', 'a bare tilde completes under home',
     () => {
       equal(completionText('~', [ 'bin/', 'boot/' ]), '~/b')
     })

test('completionText', 'nothing to add is nothing',
     () => {
       equal(completionText('/tmp/z', [ 'alpha/', 'beta/' ]), 0)
     })

test('completionText', 'a typed path gains the directory slash',
     () => {
       equal(completionText('/tmp/project', [ 'project/' ]), '/tmp/project/')
     })

test('completionText', 'empty text completes to the name',
     () => {
       equal(completionText('', [ 'project/' ]), 'project/')
     })

test('completionText', 'a directory keeps its trailing slash',
     () => {
       equal(completionText('/tmp/Do', [ 'Documents/' ]), '/tmp/Documents/')
     })

test('completionText', 'an empty listing is nothing',
     () => {
       equal(completionText('/tmp/pro', []), 0)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
