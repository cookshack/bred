# Your init: `ext/init`

Startup code is an extension: `ext/init/init.mjs`, in `ext/` with every other
extension, loaded by the same loader and written the same way -- imports, `init`,
`free`. There is no second dialect and no injected globals.

The directory `ext/init/` is in the repository. **The module in it is not.** It is
gitignored (`/ext/init/*`, with only `.gitkeep` tracked), because it is personal:
a private checkout, a symlink, or a file you keep to yourself. Missing is the
ordinary case and costs nothing -- Bred asks whether the file exists and starts
without it.

```sh
ln -s ~/src/private/bred-init/init.mjs ~/src/bred/ext/init/init.mjs
```

```javascript
import * as Cmd from '../../js/cmd.mjs'
import * as Opt from '../../js/opt.mjs'

export
function init
() {
  Opt.set('ruler.col', 80)
  Cmd.add('my command', () => 0)
}

export
function free
() {
  // Only what the registry cannot take back on its own: `Cmd.add` is owned by
  // the loader, key bindings and places are not.
}
```

Comments are yours to keep. `//` lines are how an option, a binding or a path is
parked and remembered, and nothing reads them the way a linter would.

## Why it moved

The old path read `init.js` from the Electron userData directory and evaluated
it as a classic script with thirteen injected globals. Two things made that
worse than an extension:

- **A failure vanished.** `executeJavaScript` had only a `.then`, so a throw
  rejected that promise. `globalThis.onerror` does not fire for a rejected
  promise and nothing listens for `unhandledrejection`, so the failure appeared
  only in DevTools -- attributed to `bred.html`, with the injected script's line
  -- while Messages stopped at "Loading your init.js...". The statements after
  the throw never ran.
- **Nothing was owned.** Its commands had no owner, so they could not be taken
  back; there was no `free`, and reloading meant restarting Bred.

As an extension it gets all of that: `Ext.load` reports a failed `init` as
`Extension: init: init failed: ...` and unloads the half-built extension, the
loader wraps `init` in `Cmd.setOwner('init')` so `unload` runs `free()` and then
`Cmd.removeOwned('init')`, and a reload is "remove, then add".

It still runs last. `js/bred.mjs`'s `loadInit` loads it from `start3`, after every
other extension, so a binding it makes overrides one an extension set -- the
order the old wrapper had.

## Code mounts

Code buffers offer extra directories as mount checkboxes on the first prompt.
Bred's own list is in `js/main-code-mounts.mjs`; personal repositories belong
here instead, in the `code.mounts.extra` option:

```javascript
import * as Opt from '../../js/opt.mjs'

Opt.set('code.mounts.extra', [ { path: '~/4', value: 0 },
                               { path: '~/src/infra', value: 0 },
                               { path: '~/src/sync' } ])
```

An entry is a path string or `{ path, ro, value }`. `~/` is expanded against
your home directory, `ro: 1` mounts it read-only, and `value` is the
checkbox's starting state: 1 (the default) starts mounted, 0 is offered but
starts off until you tick it. Missing directories are not offered, the working
directory is never offered, and an entry repeating a builtin one is ignored
(the builtin keeps its flags).

## Secrets

**Keep secrets out of every repository, including a private one.** Bred reads
`~/.secrets/bred.json`, usually a symlink into a private checkout:

```json
{
  "core.vc.github.token": "",
  "query.key": "",
  "query.google.key": "",
  "query.google.cx": ""
}
```

The keys are option names, and `js/main.mjs` reads the file at startup while
`js/bred.mjs` applies it with `Opt.apply`, which is `Opt.set` without the profile
write -- so a token loaded this way is never copied into the profile as well.

The file is yours: Bred only reads it, never creates it. Missing is the ordinary
case and silent; so is a key left `""`, which keeps the skeleton readable as a
list without overriding the option's own default. That is what makes an all-empty
file behave exactly like no file. A name nobody declared is reported by name only,
never by value. About has a **Secrets File** row linking the path.

## What can be taken back

`Cmd.add` needs no bookkeeping: the command owner does it. Anything else has to
be named in `free`:

| Registration | Inverse |
|---|---|
| `Em.on(seq, cmd)` | `Em.remove(seq)` |
| `Place.add(name, path)` | `Place.remove(name)` |
| `Menu.add(parent, entry)` | `Menu.remove(parent, entry)` |
| `Opt.onSet(name, cb)` | no remover yet; do not register from init |
| `Ed.addCTags(file)` | additive; adding the same file twice is a no-op |

`Opt.set` is not a registration: it writes the option and the profile, and the
Options UI is where it is undone.

## The API

Everything `js/` exports is reachable by import, and the export rule in
`test/module-exports.mjs` only removes an export when nothing in `js/`, `ext/`,
`bin/` or `test/` names it. Your file is gitignored, so it is not part of that
population and cannot keep a name alive on its own -- which is how `Ed.addCTags`
was removed in ch336. A name that only personal init uses needs a committed
witness: `test/ed-ctags.mjs` calls `addCTags`, so it has a reader in every
checkout and every lane.

Imports work here (and could not from a config directory) because this file is
inside the app: Bred's modules are singletons, and a module loaded from anywhere
else would be a second `Opt` and a second `Cmd`.

## Skip it

`electron . --skip-init` starts without loading this extension.
