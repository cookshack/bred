import { equal } from 'node:assert/strict'

import { check } from '../bin/check-hooks.mjs'
import { spawnSync } from 'node:child_process'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import Url from 'node:url'

// The guard's own gate, in the shape test/check-namespaces.mjs's is: each way the
// commit gate goes missing is caught and named. The one that cost a red main is
// the relative path -- it works in the checkout it was set from and not in any
// worktree, which is where every agent commits.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function git
(dir, args) {
  let res

  res = spawnSync('git', args, { cwd: dir, encoding: 'utf8' })
  equal(res.status, 0, 'git ' + args.join(' ') + ': ' + res.stderr)
  return res.stdout.trim()
}

// A repository with a hooks directory that does contain a pre-commit, so every
// failure the tests see is the config and not a fixture with no hook to find.
function scratch
() {
  let dir

  dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-hooks-'))
  git(dir, [ 'init', '-q', '-b', 'main' ])
  Fs.mkdirSync(Path.join(dir, 'hooks'))
  Fs.writeFileSync(Path.join(dir, 'hooks', 'pre-commit'), '#!/bin/sh\nexit 0\n')
  return dir
}

function unsetIsNamed
() {
  let dir

  dir = scratch()
  try {
    let errors

    errors = check(dir)
    equal(errors.length, 1)
    equal(errors[ 0 ].includes('unset'), true, errors[ 0 ])
    equal(errors[ 0 ].includes('set-hooks'), true, errors[ 0 ])
  }
  finally {
    Fs.rmSync(dir, { recursive: true, force: true })
  }
}

// The bug: the path resolves here -- the hooks directory exists, `git commit` in
// this checkout runs it -- and a worktree has no such directory, so a commit
// there is ungated and silent. Existing is not enough; it has to be absolute.
function relativeIsNamed
() {
  let dir

  dir = scratch()
  try {
    let errors

    git(dir, [ 'config', 'core.hooksPath', 'hooks' ])
    equal(Fs.existsSync(Path.join(dir, 'hooks', 'pre-commit')), true,
          'the fixture resolves the relative path here, as the bug does')
    errors = check(dir)
    equal(errors.length, 1)
    equal(errors[ 0 ].includes('relative'), true, errors[ 0 ])
  }
  finally {
    Fs.rmSync(dir, { recursive: true, force: true })
  }
}

function absoluteWithoutHookIsNamed
() {
  let dir

  dir = scratch()
  try {
    let errors

    git(dir, [ 'config', 'core.hooksPath', Path.join(dir, 'nope') ])
    errors = check(dir)
    equal(errors.length, 1)
    equal(errors[ 0 ].includes('no pre-commit'), true, errors[ 0 ])
  }
  finally {
    Fs.rmSync(dir, { recursive: true, force: true })
  }
}

function absoluteWithHookPasses
() {
  let dir

  dir = scratch()
  try {
    git(dir, [ 'config', 'core.hooksPath', Path.join(dir, 'hooks') ])
    equal(check(dir).length, 0)
  }
  finally {
    Fs.rmSync(dir, { recursive: true, force: true })
  }
}

function realTreeIsClean
() {
  let root

  root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
  equal(check(root).length, 0, 'run node bin/check-hooks.mjs for details')
}

test('hooks', 'an unset core.hooksPath is named with the command to fix it', unsetIsNamed)
test('hooks', 'a relative core.hooksPath is refused even where it resolves', relativeIsNamed)
test('hooks', 'an absolute path with no pre-commit is named', absoluteWithoutHookIsNamed)
test('hooks', 'an absolute path with a pre-commit passes', absoluteWithHookPasses)
test('hooks', 'the real tree has a gate that works from its worktrees', realTreeIsClean)

Object.entries(tests).forEach(oneGroup)

function oneGroup
(group) {
  let body

  body = () => group[ 1 ].forEach(oneTest)
  globalThis.describe(group[ 0 ], body)
}

function oneTest
(t) {
  globalThis.it(t.name, t.cb)
}
