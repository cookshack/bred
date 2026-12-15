import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

import * as Mounts from '../js/main-code-mounts.mjs'

let tests, home, repoRoot

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}
home = '/h'
repoRoot = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')

test('argList', 'null selects every extra mount',
     () => {
       let args

       args = Mounts.argList('/w', '/d', '/a', null, home, () => 1)
       equal(args.includes(home + '/src/bred:' + home + '/src/bred'), true)
       equal(args.includes(home + '/src/opencode:' + home + '/src/opencode:ro'), true)
       equal(args.includes('/d:' + Mounts.containerHome() + '/.local/share/opencode'), true)
     })

test('argList', 'only the selected extras',
     () => {
       let args

       args = Mounts.argList('/w', '/d', '/a', [ home + '/src/bred' ], home, () => 1)
       equal(args.includes(home + '/src/bred:' + home + '/src/bred'), true)
       equal(args.includes(home + '/src/review:' + home + '/src/review'), false)
     })

test('argList', 'an empty selection mounts only the working dir and infra',
     () => {
       let args

       args = Mounts.argList('/w', '/d', '/a', [], home, () => 1)
       equal(args.includes('/w:/w'), true)
       equal(args.includes('/d:' + Mounts.containerHome() + '/.local/share/opencode'), true)
       equal(args.includes(home + '/src/review:' + home + '/src/review'), false)
     })

test('argList', 'the working dir is never mounted twice',
     () => {
       let args

       args = Mounts.argList(home + '/src/bred', '/d', '/a', null, home, () => 1)
       equal(args.filter(a => a == home + '/src/bred:' + home + '/src/bred').length, 1)
     })

test('argList', 'missing extras are skipped',
     () => {
       let args

       args = Mounts.argList('/w', '/d', '/a', null, home, () => 0)
       equal(args.includes(home + '/src/review:' + home + '/src/review'), false)
       equal(args.includes('/w:/w'), true)
     })

test('argList', 'a trailing slash on the working dir is normalised',
     () => {
       let args

       args = Mounts.argList('/w/', '/d', '/a', null, home, () => 1)
       equal(args.includes('/w:/w'), true)
     })

test('infra', 'state and credentials live under the container home',
     () => {
       let args

       args = Mounts.argList('/w', '/d', '/a', [], home, () => 1)
       equal(args.includes('/d:' + Mounts.containerHome() + '/.local/share/opencode'), true)
       equal(args.includes('/a:' + Mounts.containerAuthPath() + ':ro'), true)
       equal(Mounts.containerAuthPath(), Mounts.containerHome() + '/.local/share/opencode/auth.json')
     })

test('argList', "mounts the working dir's agents at opencode's global agent path",
     () => {
       let args

       args = Mounts.argList('/w', '/d', '/a', [], home, () => 1)
       equal(args.includes('/w/agents:' + Mounts.containerHome() + '/.config/opencode/agent:ro'), true)
     })

test('argList', 'omits agents when the working dir has none',
     () => {
       let args

       args = Mounts.argList('/w', '/d', '/a', [], home, p => (p == '/w/agents') ? 0 : 1 )
       equal(args.some(a => a.includes('/.config/opencode/agent')), false)
     })

test('worktreeRoot', 'is a host path under ~/worktrees',
     () => {
       equal(Mounts.worktreeRoot(home, 'run-1'), home + '/worktrees/run-1')
       equal(Mounts.worktreeRoot(home + '/', 'run-1'), home + '/worktrees/run-1')
     })

test('argList', 'mounts the worktree root read-write at the same path',
     () => {
       let args, root

       root = home + '/worktrees/run-1'
       args = Mounts.argList('/w', '/d', '/a', [], home, () => 1, root)
       equal(args.includes(root + ':' + root), true)
     })

test('argList', 'omits the worktree root when none is given',
     () => {
       let args

       args = Mounts.argList('/w', '/d', '/a', [], home, () => 1)
       equal(args.some(a => a.startsWith(home + '/worktrees:')), false)
     })

test('references', 'every extra mount, minus the working dir',
     () => {
       let refs

       refs = Mounts.references(null, home + '/src/bred', home, () => 1)
       equal(refs['src-review'].path, home + '/src/review')
       equal(refs['src-review'].description.includes('Writable'), true)
       equal(refs['src-bred'], undefined)
       equal(refs['src-opencode'].description.includes('Read-only'), true)
       equal(refs['alts-main-gvm-cert-data'].path, home + '/alts/main/gvm/cert-data')
     })

test('argList', 'no selection skips extras whose start value is 0',
     () => {
       let args, added

       added = [ { path: home + '/4', value: 0 },
                 { path: home + '/src/infra', value: 0 } ]
       args = Mounts.argList('/w', '/d', '/a', null, home, () => 1, undefined, added)
       equal(args.some(a => a.startsWith(home + '/4:')), false)
       equal(args.some(a => a.startsWith(home + '/src/infra:')), false)
     })

test('argList', 'an explicit selection can include an extra whose start value is 0',
     () => {
       let args, added

       added = [ { path: home + '/4', value: 0 },
                 { path: home + '/src/infra', value: 0 } ]
       args = Mounts.argList('/w', '/d', '/a', [ home + '/4' ], home, () => 1, undefined, added)
       equal(args.includes(home + '/4:' + home + '/4'), true)

       args = Mounts.argList('/w', '/d', '/a', [ home + '/src/infra' ], home, () => 1, undefined, added)
       equal(args.includes(home + '/src/infra:' + home + '/src/infra'), true)
     })

test('references', 'no selection skips extras whose start value is 0',
     () => {
       let refs, added

       added = [ { path: home + '/4', value: 0 },
                 { path: home + '/src/infra', value: 0 } ]
       refs = Mounts.references(null, '/w', home, () => 1, added)
       equal(Object.values(refs).some(r => r.path == home + '/4'), false)
       equal(Object.values(refs).some(r => r.path == home + '/src/infra'), false)
     })

test('references', 'a selected extra whose start value is 0 is named and writable',
     () => {
       let refs, added

       added = [ { path: home + '/src/infra', value: 0 } ]
       refs = Mounts.references([ home + '/src/infra' ], '/w', home, () => 1, added)
       equal(refs['src-infra'].path, home + '/src/infra')
       equal(refs['src-infra'].description.includes('Writable'), true)
     })

test('references', 'only the selected extras',
     () => {
       let refs

       refs = Mounts.references([ home + '/src/review' ], '/w', home, () => 1)
       equal(Object.keys(refs).join(','), 'src-review')
     })

test('references', 'missing dirs are skipped',
     () => {
       equal(Object.keys(Mounts.references(null, '/w', home, () => 0)).length, 0)
     })

test('candidateList', 'labels use ~ and read-only is marked',
     () => {
       let list

       list = Mounts.candidateList('/w', home, () => 1)
       equal(list[0].label.startsWith('~/'), true)
       equal(list.some(c => (c.path == home + '/src/opencode') && (c.ro == 1)), true)
     })

test('candidateList', 'builtin extras start mounted',
     () => {
       let list

       list = Mounts.candidateList('/w', home, () => 1)
       equal(list.every(c => c.value == 1), true)
       equal(list.some(c => c.path == home + '/4'), false, '~/4 is not a builtin')
       equal(list.some(c => c.path == home + '/src/infra'), false, '~/src/infra is not a builtin')
       equal(list.some(c => (c.path == home + '/src/bred') && (c.value == 1)), true)
     })

test('candidateList', 'added entries are offered with their flags',
     () => {
       let list, added

       added = [ '~/src/sync',
                 { path: '~/4', value: 0 },
                 { path: '~/src/infra', value: 0, ro: 1 } ]
       list = Mounts.candidateList('/w', home, () => 1, added)
       equal(list.some(c => (c.path == home + '/src/sync') && (c.value == 1) && (c.ro == 0)), true)
       equal(list.find(c => c.path == home + '/4').value, 0)
       equal(list.find(c => c.path == home + '/4').label, '~/4')
       equal(list.find(c => c.path == home + '/src/infra').ro, 1)
       equal(list.find(c => c.path == home + '/src/infra').value, 0)
     })

test('candidateList', 'an added entry repeating a builtin keeps the builtin row',
     () => {
       let list

       list = Mounts.candidateList('/w', home, () => 1, [ { path: '~/src/opencode', ro: 0, value: 0 } ])
       equal(list.filter(c => c.path == home + '/src/opencode').length, 1)
       equal(list.find(c => c.path == home + '/src/opencode').ro, 1)
       equal(list.find(c => c.path == home + '/src/opencode').value, 1)
     })

test('candidateList', 'a home entry is labelled ~',
     () => {
       let list

       list = Mounts.candidateList('/w', home, () => 1, [ '~' ])
       equal(list.find(c => c.path == home).label, '~')
     })

test('candidateList', 'a missing added dir is not offered',
     () => {
       let list

       list = Mounts.candidateList('/w', home, p => (p == home + '/src/sync') ? 0 : 1, [ '~/src/sync' ])
       equal(list.some(c => c.path == home + '/src/sync'), false)
     })

test('candidateList', 'the root dir keeps its slash instead of becoming empty',
     () => {
       let list

       list = Mounts.candidateList('/w', home, () => 1, [ '/' ])
       equal(list.some(c => c.path == ''), false)
       equal(list.find(c => c.path == '/').label, '/')
     })

test('argList', 'a root entry mounts as /:/, not :',
     () => {
       let args

       args = Mounts.argList('/w', '/d', '/a', null, home, () => 1, undefined, [ '/' ])
       equal(args.includes('/:/'), true)
       equal(args.includes(':'), false)
     })

test('candidateList', 'an added dir that is the working dir is not offered',
     () => {
       let list

       list = Mounts.candidateList(home + '/src/sync', home, () => 1, [ '~/src/sync' ])
       equal(list.some(c => c.path == home + '/src/sync'), false)
     })

test('argList', 'an added entry mounts at its path, read-only when asked',
     () => {
       let args

       args = Mounts.argList('/w', '/d', '/a', null, home, () => 1, undefined,
                             [ { path: '~/src/sync', ro: 1 } ])
       equal(args.includes(home + '/src/sync:' + home + '/src/sync:ro'), true)
     })

test('references', 'an added entry is named from its path',
     () => {
       let refs

       refs = Mounts.references(null, '/w', home, () => 1, [ '~/src/sync' ])
       equal(refs['src-sync'].path, home + '/src/sync')
       equal(refs['src-sync'].description.includes('Writable'), true)
     })

// The starting selection is one rule -- "the candidates whose start value is
// 1" -- and the tree must state it once. It was stated twice: the renderer
// has `Util.mountPaths` (ext/code/util.mjs), which is what every caller in
// ext/code uses (ui.mjs, code.mjs, sessions.mjs), and this module carried a
// second copy called `defaultSelection` that no production code called. A
// second copy of a rule is not a feature: it is a place for the two to drift,
// and its own test kept it looking alive. The scan below counts the
// implementations, so the next duplicate fails here instead of sitting
// unnoticed.
//
// It reads the source rather than calling the functions, because "there is one
// implementation" is a property of the tree and not of any one call -- the same
// reason test/root-bindings.mjs reads literals.
function startingMountSites
() {
  let out

  out = []
  ;[ 'js', 'ext' ].forEach(dir => walkSite(Path.join(repoRoot, dir), out))
  return out
}

function walkSite
(dir, out) {
  if (Fs.existsSync(dir) == 0)
    return
  Fs.readdirSync(dir).forEach(name => {
                                let p

                                p = Path.join(dir, name)
                                if (Fs.statSync(p).isDirectory()) {
                                  if ([ 'lib', 'node_modules', 'init' ].includes(name) || name.startsWith('.'))
                                    return
                                  walkSite(p, out)
                                  return
                                }
                                if (name.endsWith('.mjs') == 0)
                                  return
                                checkSite(p, out)
                              })
}

// A function that filters a candidate list on `value` selects the starting
// mounts and nothing else. Match the shape (`value == null || c.value`, then
// `.map(... .path)`) rather than one variable name.
function checkSite
(file, out) {
  let text

  text = Fs.readFileSync(file, 'utf8')
  if ((/\.value\s*==\s*null\s*\|\|\s*[A-Za-z_$][\w$]*\.value/.test(text) == 0) || (/\.map\([^)]*=>[^)]*\.path\)/.test(text) == 0))
    return
  out.push(Path.relative(repoRoot, file))
}

// The rule itself, stated without calling the removed copy: a candidate list
// keeps every path whose start value is 1 and drops those with 0.
test('starting mounts', 'the candidates with start value 1 are the starting selection',
     () => {
       let list, mounts, added

       added = [ { path: '~/4', value: 0 }, { path: '~/src/infra', value: 0 } ]
       list = Mounts.candidateList('/w', home, () => 1, added)
       mounts = list.filter(c => c.value).map(c => c.path)
       equal(mounts.includes(home + '/4'), false, '~/4 starts at 0, so not mounted')
       equal(mounts.includes(home + '/src/bred'), true, 'the others are')
     })

test('starting mounts', 'the rule is stated once in js/ and ext/',
     () => {
       let sites

       sites = startingMountSites()
       equal(sites.length, 1,
             'the starting selection is implemented in one place; these all state it: ' +
             sites.join(', '))
     })

test('candidateList', 'the working dir is not offered',
     () => {
       let list

       list = Mounts.candidateList(home + '/src/bred', home, () => 1)
       equal(list.some(c => c.path == home + '/src/bred'), false)
     })

test('candidateList', 'missing dirs are not offered',
     () => {
       let list

       list = Mounts.candidateList('/w', home, () => 0)
       equal(list.length, 0)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
