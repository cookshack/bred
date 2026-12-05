# Your init: `ext/init`

Bred has two places to put startup code, and they are the same file in two
shapes. The old shape is `init.js` in the Electron userData directory, evaluated
as a classic script with thirteen globals. The new shape is an ordinary
extension at `ext/init/init.mjs`, which is what this document is about. Both
still work; `ext/init` wins when it exists.

## Why an extension

`js/bred.mjs`'s `loadInit` looks for `ext/init/init.mjs` and, when it finds it,
calls `Ext.load` -- the same loader every extension in `ext/` uses. That is not
just tidiness:

- **Errors are reported.** `Ext.load` catches a throw from `init` and says
  `Extension: init: init failed: ...` in the Messages buffer, then unloads the
  half-built extension. The old wrapper evaluated your file with
  `executeJavaScript` and only attached `.then`, so a throw rejected that
  promise: `globalThis.onerror` does not fire for it, nothing listens for
  `unhandledrejection`, and the failure appeared only in DevTools (attributed to
  `bred.html`) while Messages stopped at "Loading your init.js...". Worse, the
  statements after the throw never ran, silently.
- **Commands have an owner.** `Ext.load` wraps `init` in `Cmd.setOwner('init')`,
  and unloading runs `free()` then `Cmd.removeOwned('init')`, so a command your
  file added cannot outlive the file that added it.
- **It can be taken apart.** `free()` is called on unload, so init can grow a
  reload path instead of requiring a restart.
- **It runs last.** It is loaded from `start3`, after every extension, which is
  the order the old wrapper had: an `Em.on` in your init overrides an
  extension's binding.

## The shape

```javascript
import * as Cmd from '../../js/cmd.mjs'
import * as Ed from '../../js/ed.mjs'
import * as Em from '../../js/Em.mjs'
import * as Opt from '../../js/opt.mjs'
import * as Pane from '../../js/Pane.mjs'
import * as Place from '../../js/place.mjs'

let bound, placed

bound = []
placed = []

function bind
(key, cmd) {
  Em.on(key, cmd)
  bound.push(key)
}

function go
(key, name, path) {
  Cmd.add(name, () => Pane.open(path))
  bind(key, name)
}

function place
(key, name, path) {
  Place.add(name, path)
  placed.push(name)
  go(key, 'go ' + name.toLowerCase(), path)
}

export
function init
() {
  Opt.set('ruler.col', 80)
  bind('C-c c', 'compile')
  go('C-c i', 'go invoice', ':invoice')
  place('A-g b', 'bin', ':bin/')
  Ed.addCTags('/home/matt/fresh/main/gvmd/src/TAGS.mjs')
}

export
function free
() {
  bound.forEach(seq => Em.remove(seq))
  placed.forEach(name => Place.remove(name))
}
```

`Cmd.add` needs no bookkeeping. `Menu.add` entries do (see `ext/samples`'
`free`, which calls `Menu.remove`). `Place.remove` exists for this; `Place.init`
clears the built-in places too and is not an unload.

## Migration

1. `mkdir -p ext/init`
2. Copy the body of your `init.js` into `ext/init/init.mjs`, replace the
   thirteen globals with imports (they are the modules of the same name:
   `Cmd`, `Dom`, `Ed`, `Em`, `Hist`, `Loc`, `Opt`, `Pane`, `Mess`, `Mode`,
   `Dir`, `Place`, `Win`), and wrap it in `init()`.
3. Add `free()` for what you registered outside `Cmd.add`.
4. Leave `init.js` untouched until the new file works; the next start prefers
   `ext/init` and leaves `init.js` alone. Delete it when you are happy.

Two pieces of the old file are no longer needed: `Win.current().menu.places.update()`
(Places refresh when the menu opens, ch328) and `if (0)` blocks.

## What is in git, and what is not

`ext/init/` is ignored by git and by eslint (`--ignore-pattern` in `npm run
check`), because it is your configuration, not the project's: it holds tokens and
it may be written in a style the project's linter does not share. The logic
checks (`bin/check-layering.mjs`, `bin/check-tron-channels.mjs`, ...) still walk
`ext/`, so a typo'd channel or a disallowed import in your file is caught.

The ignore has one consequence worth knowing. Lane worktrees are cut from git, so
they do not contain `ext/init`, and `test/module-exports.mjs` in a lane cannot see
the exports your init uses. A function only your init calls would look dead there
and an export sweep could remove it again -- which is exactly what happened to
`Ed.addCTags` (ch336). The defence is a committed test, not the personal file:
`test/ed-ctags.mjs` calls `addCTags`, so the name has a reader in every checkout
and every lane.

Any API your init uses that is not otherwise used by the project should get the
same witness, or be made declarative (below).

## Later: the declarative half

Most of an init file is data: options, keybindings, places. The direction is an
`export let config` beside `init`, applied by the loader (`{ options, keys,
places }`), with `init` left for the callbacks only. That makes a bad option name
a named error at load time instead of a silent no-op, and it shrinks the API
surface your file has to reach. `Ed.addCTags` is the first candidate: a
`core.ctags.files` option would be the declarative version of it.
