import { equal } from 'node:assert/strict'
import { completionText, descendText, partialName } from '../js/prompt-file.mjs'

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

// The listing arrives in `dir.get` order, which is `readdir` order and is not
// sorted. The common prefix of every name is what Tab may insert, and the
// prefix used to be read off the first and last names only -- correct for a
// sorted list, wrong for this one, where `Mail/` and `Maps/` share `Ma` while
// the middle name `Music/` shares only `M`. Tab then inserted `Ma`, which is
// no name in the directory, and the prompt showed "Create file".
test('completionText', 'an unsorted listing completes to what all the names share',
     () => {
       equal(completionText('', [ 'Mail/', 'Music/', 'Maps/' ]), 'M')
     })

// The same listing with the first letter typed: every name starts with `M`, so
// there is nothing to add, and Tab must leave the text alone rather than
// replace `M` with the two names that happen to be first and last.
test('completionText', 'an unsorted listing adds nothing beyond the typed letter',
     () => {
       equal(completionText('M', [ 'Mail/', 'Music/', 'Maps/' ]), 0)
     })

// A relative path names a directory too. The name being completed is the last
// segment of whatever was typed, and everything in front of it has to survive
// the insert -- but only `/` and `~/` were treated as carrying a directory, so
// `../pro` was read as a bare name and Tab replaced it with `project`. The
// prompt then listed the current directory instead of the parent, and Enter
// opened (or offered to create) the wrong path.
test('completionText', 'a parent-relative path keeps its directory',
     () => {
       equal(completionText('../pro', [ 'project/', 'projects/' ]), '../project')
     })

test('completionText', 'a dot-relative path keeps its dot',
     () => {
       equal(completionText('./pro', [ 'project/', 'projects/' ]), './project')
     })

test('completionText', 'a relative subdirectory keeps its directory',
     () => {
       equal(completionText('src/pro', [ 'project/', 'projects/' ]), 'src/project')
     })

// Entering a directory row replaces the partial name with the row's own, which
// ends in `/`, so the text it is joined onto has to carry a separator too.
// `~` names the directory being listed and is kept as typed -- but it has no
// slash of its own, so `~` + `src/` was `~src/`, a user tilde: `listDir`
// answered 0 (the listing went empty) and expanding it threw "Please use full
// path instead of ~user". `~/src/` is the path the row names.
test('descendText', 'a bare tilde gains the separator the row is joined to',
     () => {
       equal(descendText('~', 'src/'), '~/src/')
     })

test('descendText', 'a typed directory keeps its trailing slash',
     () => {
       equal(descendText('/tmp/foo/', 'src/'), '/tmp/foo/src/')
       equal(descendText('~/', 'src/'), '~/src/')
       equal(descendText('src/', 'nested/'), 'src/nested/')
     })

test('descendText', 'a partial name comes off first',
     () => {
       equal(descendText('/tmp/fo', 'foo/'), '/tmp/foo/')
       equal(descendText('fo', 'foo/'), 'foo/')
     })

test('descendText', 'empty text is a row in the current directory',
     () => {
       equal(descendText('', 'foo/'), 'foo/')
       equal(descendText(undefined, 'foo/'), 'foo/')
     })

// `~` is not Loc's only home form: `:` and `home:` expand to home too, and
// `isAbsoluteish` says so, which is what makes the open prompt list home for
// them. The three places that split a typed path read the whole scheme as a
// name instead. `Loc.make(':').filename` is `:`, so the listing filtered every
// home row out and read "Create file in /home/user/" with nothing to pick;
// Tab read `:s` as the name and returned `src`, dropping the `:`; and entering
// a row read `:` as a bare name and produced a relative `src/`.
test('partialName', 'a home scheme names the directory, not a name',
     () => {
       equal(partialName(':'), 0)
       equal(partialName('home:'), 0)
       equal(partialName('~'), 0)
     })

test('partialName', 'the scheme is not part of the name being typed',
     () => {
       equal(partialName(':s'), 's')
       equal(partialName('home:s'), 's')
       equal(partialName(':a/s'), 's')
       equal(partialName('home:a/s'), 's')
     })

test('partialName', 'a path outside a scheme is its last segment',
     () => {
       equal(partialName('src'), 'src')
       equal(partialName('/a/b'), 'b')
       equal(partialName('a/'), 0)
       equal(partialName(''), 0)
     })

test('completionText', 'a home scheme is kept, like a tilde',
     () => {
       equal(completionText(':', [ 'src/' ]), ':src/')
       equal(completionText(':s', [ 'src/' ]), ':src/')
       equal(completionText('home:', [ 'src/' ]), 'home:src/')
       equal(completionText('home:s', [ 'src/' ]), 'home:src/')
       equal(completionText(':a/s', [ 'src/' ]), ':a/src/')
     })

test('descendText', 'a home scheme does not turn the row relative',
     () => {
       equal(descendText(':', 'src/'), ':src/')
       equal(descendText('home:', 'src/'), 'home:src/')
       equal(descendText(':a', 'src/'), ':src/')
       equal(descendText(':a/b', 'src/'), ':a/src/')
       equal(descendText(':a/', 'src/'), ':a/src/')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
