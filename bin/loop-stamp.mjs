#!/usr/bin/env node

// The verify stamp's key, in one place.
//
// `bin/pre-push-check` writes `.pre-push.stamp` for a tree it ran the checks and
// the suite on, and skips that tree on the next push. The key has to name
// everything that would make the old result meaningless: the commit, the dirty
// set (a push sends the working tree, not only what is committed), the package
// hash and the node major.
//
// The shell used to hash it inline. `bin/loop.mjs status` now asks the same
// question -- "is main the tree the gate verified" -- and two implementations of
// one key drift, so the gate calls this module too.

import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

function git
(dir, ...argv) {
  return execFileSync('git', argv, { cwd: dir, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
}

// The exact bytes the shell hashed, in the same order, so a stamp written before
// this module existed still matches: each command's own output, with the newline
// the pipeline left on it.
export
function key
(dir) {
  let out, file

  out = git(dir, 'rev-parse', 'HEAD')
  out += git(dir, 'status', '--porcelain')
  file = Path.join(dir, '.bred-module-hash')
  out += Fs.existsSync(file) ? Fs.readFileSync(file, 'utf8') : 'no-module-hash\n'
  out += process.version.split('.')[ 0 ] + '\n'
  out += 'checks-v1\n'
  return createHash('sha256').update(out).digest('hex')
}

// The checkout every worktree shares. Its `.pre-push.stamp` is the one the gate
// writes, wherever the gate was run from.
export
function primary
(dir) {
  let out

  out = git(dir, 'rev-parse', '--path-format=absolute', '--git-common-dir')
  return Path.dirname(out.trimEnd())
}

export
function stampFile
(dir) {
  return Path.join(primary(dir), '.pre-push.stamp')
}

export
function headFile
(dir) {
  return Path.join(primary(dir), '.pre-push.head')
}

export
function state
(dir) {
  let stamp, head, current, s, h

  s = stampFile(dir)
  h = headFile(dir)
  stamp = Fs.existsSync(s) ? Fs.readFileSync(s, 'utf8').trim() : ''
  head = Fs.existsSync(h) ? Fs.readFileSync(h, 'utf8').trim() : ''
  current = key(dir)
  return { stamp, head, current, verified: (stamp.length > 0) && (stamp == current) ? 1 : 0 }
}

if (process.argv[ 1 ] == Url.fileURLToPath(import.meta.url))
  console.log(key(process.cwd()))
