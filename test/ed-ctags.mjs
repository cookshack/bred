import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'

import * as Ed from '../js/ed.mjs'

// `Ed.addCTags` is part of the init surface -- it was called from the user's
// init file, which no grep in this repository can see, and an export sweep
// removed it (ch336). This test is the witness that keeps it: it is in the
// caller population, so the module-exports rule sees a reader in every checkout,
// including the lane worktrees where the personal init extension does not exist.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function cede
(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

async function waitFor
(pred) {
  let i

  for (i = 0; i < 200; i++) {
    if (pred())
      return
    await cede(5)
  }
}

function fixture
(name) {
  let dir, file

  dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-ctags-'))
  file = Path.join(dir, 'TAGS.mjs')
  Fs.writeFileSync(file,
                   'export let tags = [ { name: "' + name + '", path: "a.js", pattern: "^' + name + '$" } ]\n')
  return { dir, file }
}

function count
(name) {
  return (Ed.ctags || []).filter(c => c.name == name).length
}

async function addsTags
() {
  let f

  f = fixture('alpha-tag')
  Ed.addCTags(f.file)
  await waitFor(() => count('alpha-tag') > 0)
  equal(count('alpha-tag'), 1, 'the tag was imported')
  equal(Ed.ctags.find(c => c.name == 'alpha-tag').line, 'alpha-tag', 'and its pattern was prepared')
  Fs.rmSync(f.dir, { recursive: true, force: true })
}

async function addingTwiceDoesNotDuplicate
() {
  let f

  f = fixture('beta-tag')
  Ed.addCTags(f.file)
  await waitFor(() => count('beta-tag') > 0)
  // An extension's `init` runs again whenever it is reloaded, and this is what
  // it calls: the tags are additive state with no other way to take them back.
  Ed.addCTags(f.file)
  await cede(30)
  equal(count('beta-tag'), 1, 'adding the same file twice does not double its tags')
  Fs.rmSync(f.dir, { recursive: true, force: true })
}

test('addctags', 'imports a TAGS file', addsTags)
test('addctags', 'adding the same file twice does not duplicate every tag',
     addingTwiceDoesNotDuplicate)

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     function
                                                                                                     () {
                                                                                                       this.timeout(30000)
                                                                                                       return t.cb()
                                                                                                     }))))
