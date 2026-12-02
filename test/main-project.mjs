import { deepEqual } from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import * as Project from '../js/main-project.mjs'

let tests, tmp

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// A git repo, so `Project.get` resolves it with `git rev-parse --show-toplevel`
// exactly as it does for a buffer.
function repo
(dir) {
  Fs.mkdirSync(dir, { recursive: true })
  spawnSync('git', [ 'init', '-q' ], { cwd: dir })
  return dir
}

function file
(path) {
  Fs.writeFileSync(path, '')
  return path
}

tests = {}

// The rule: a path belongs to a project when it is that project's dir or sits
// below it at a separator. `get` tested `path.startsWith(p1.dir)`, so a repo
// registered at /x/alpha claimed every path under /x/alpha2 -- and `vc`'s
// apply-hunk builds the file it patches from that answer, so the hunk landed in
// the sibling repo.
test('project root', 'a sibling whose name is a prefix is not the same project',
     () => {
       let alpha, alpha2, registered

       alpha = repo(Path.join(tmp, 'alpha'))
       alpha2 = repo(Path.join(tmp, 'alpha2'))
       Fs.mkdirSync(Path.join(alpha2, 'src'))

       // Register alpha the way a buffer does, with a file path.
       registered = Project.get(0, file(Path.join(alpha, 'x.txt')), 0)
       deepEqual(registered.dir, alpha, 'alpha is the project the file belongs to')

       deepEqual(Project.onRoot(0, [ Path.join(alpha2, 'src') ]),
                 { dir: alpha2 },
                 'a path under the sibling belongs to the sibling')
     })

// The other half of the same lookup: `get` runs `git rev-parse` in
// `Path.dirname(path)`, which is the file's dir when the caller passes a file
// and the parent when it passes a directory. A directory that is itself a repo
// root therefore resolved from outside its own repo, and `project.root`
// answered {} for it -- vc then fell back to "Outside git, using current dir".
test('project root', 'a directory that is a repo root resolves to itself',
     () => {
       let beta

       beta = repo(Path.join(tmp, 'beta'))

       deepEqual(Project.onRoot(0, [ beta ]),
                 { dir: beta },
                 'the root is inside its own repo')
     })

// And the ordinary case still holds: a subdirectory of the project that was
// registered first.
test('project root', 'a subdirectory is still its project',
     () => {
       let alpha, sub

       alpha = Path.join(tmp, 'alpha')
       sub = Path.join(alpha, 'src')
       Fs.mkdirSync(sub)

       deepEqual(Project.onRoot(0, [ sub ]),
                 { dir: alpha },
                 'a subdirectory belongs to the project above it')
     })

// `projects` is module state and `init` adds the catchall project `get` falls
// back to outside a repo, so it runs once for the file.
Project.init()
tmp = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-main-project-'))

if (globalThis.after)
  globalThis.after(() => Fs.rmSync(tmp, { recursive: true, force: true }))

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
