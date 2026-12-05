import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'

// The startup extension's module is not in the repository: `ext/init/` is
// tracked, `ext/init/init.mjs` is gitignored, and a missing one is the ordinary
// case (most checkouts never link a personal init). Two consequences are worth a
// pin, because both were wrong at some point in this change:
//
//   - the absence must not be reported as an error. `Ext.load` reports a failed
//     import, so the loader has to ask whether the file is there;
//   - the file being absent must not fail the repository's own gates, which read
//     `ext/` (the lint's glob, ext-free's scan, module-exports' population).

let root, tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}
root = Path.resolve(Path.dirname(new URL(import.meta.url).pathname), '..')

// Every check that walks `ext/` has to skip `init`, and every one of them failed
// differently before it did: the linter on an unmatched glob, the layering and
// tree walks on a `statSync` of a dangling link. One list, so a new walker is a
// one-line miss rather than a surprise in somebody's `npm run check`.
test('scans', 'every ext/ walker skips the personal init directory',
     () => {
       let files, culprits

       files = [ 'bin/check-layering.mjs', 'bin/check-dispatch.mjs', 'bin/check-namespaces.mjs',
                 'bin/check-mess-args.mjs', 'bin/check-tron-callbacks.mjs', 'bin/check-tron-channels.mjs' ]
       culprits = files.filter(f => {
                                 let text

                                 text = Fs.readFileSync(Path.join(root, f), 'utf8')
                                 return /'ext'\), files/.test(text) ? /\[ 'lib', 'node_modules', 'init' \]/.test(text) == 0 : 0
                               })
       equal(culprits.join(','), '', 'these walks still read ext/init: ' + culprits.join(', '))
       // The drift check has its own walker, with the same rule.
       equal(/'lib', 'node_modules', 'init'/.test(Fs.readFileSync(Path.join(root, 'test', 'files-doc.mjs'), 'utf8')),
             true, 'the Files.md drift walk skips it too')
     })

test('dir', 'the directory is tracked and the module is not',
     () => {
       let ignore, src

       ignore = Fs.readFileSync(Path.join(root, '.gitignore'), 'utf8')
       equal(/^\/ext\/init\/\*$/m.test(ignore), true, 'ext/init/* is ignored')
       equal(/^!\/ext\/init\/\.gitkeep$/m.test(ignore), true, 'and .gitkeep is not')
       equal(Fs.existsSync(Path.join(root, 'ext', 'init', '.gitkeep')), true,
             'so the directory exists in a fresh clone')
       src = Fs.readFileSync(Path.join(root, 'js', 'bred.mjs'), 'utf8')
       equal(/Tron\.cmd\('file\.exists'/.test(src), true,
             'the loader asks before importing, rather than letting Ext.load report a missing file')
       equal(/if \(data\?\.exists == 0\)/.test(src), true,
             'and treats a missing module as ordinary')
     })

// The secrets file is the user's, and Bred only reads it: no `mkdir`, no
// skeleton written on first start, no message when it is absent. Its path is
// resolved from home rather than userData, so it follows the user between
// machines.
test('secrets', 'is read from home and never created',
     () => {
       let src, ignore

       src = Fs.readFileSync(Path.join(root, 'js', 'main.mjs'), 'utf8')
       equal(/\.secrets.*bred\.json/.test(src), true, 'the path is ~/.secrets/bred.json')
       equal(/writeFileSync/.test(src.slice(src.indexOf('function readSecrets'),
                                            src.indexOf('function onPaths'))), false,
             'reading never writes: a missing file stays missing')
       // The repository's own ignores must not be what keeps it out of git; the
       // file lives outside the tree. A `secrets` ignore here would be a lie about
       // where it is.
       ignore = Fs.readFileSync(Path.join(root, '.gitignore'), 'utf8')
       equal(/secrets/.test(ignore), false, 'the file is outside the repository, not ignored inside it')
     })

test('dir', 'a checkout with no personal init passes its own scans',
     () => {
       let lint, free

       lint = Fs.readFileSync(Path.join(root, 'package.json'), 'utf8')
       equal(lint.includes("--ignore-pattern 'ext/init/**'"), true,
             'the linter skips the user\'s module, which is not written to this style')
       // A symlink into a private checkout is normally dangling here, and eslint
       // fails the whole run on a pattern that matches nothing rather than
       // skipping it -- so the ignore alone would make `npm run check` fail on
       // every machine that has not linked an init file. The globs are quoted so
       // a shell that expands them into the dangling link still hands eslint the
       // pattern, and `--no-error-on-unmatched-pattern` covers the link missing.
       equal(lint.includes('--no-error-on-unmatched-pattern'), true,
             'a dangling or absent module does not fail the lint run')
       free = Fs.readFileSync(Path.join(root, 'test', 'ext-free.mjs'), 'utf8')
       equal(/name == 'init' \? 0 : 1/.test(free), true,
             'and the free scan skips it: its commands belong to the owner, not to free')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
