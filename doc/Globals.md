# Global State

Bred uses several singleton modules and global event listeners to manage application state.

## Singleton Modules

These modules export functions that access shared state:

### `Win.current()`

Returns the current window object (Electron BrowserWindow wrapper).

```javascript
let win = Win.current()
win.id              // window identifier
win.document        // DOM document
win.areas           // array of areas
win.body            // document.body
win.mini            // mini bar element
win.selection       // window.getSelection()
```

**Shared state**: `Win.shared().win.wins[]` - array of all windows

**Location**: `js/win.mjs:432`

### `Pane.current(frame)`

Returns the focused pane in a frame. Falls back to first pane.

```javascript
let p = Pane.current()
p.view              // current view
p.buf               // current buffer (getter)
p.focus()           // focus this pane
p.setBuf(b)         // change buffer
```

**Location**: `js/Pane.mjs:16` (re-export of `js/pane-util.mjs`)

### `Buf.shared()`

Returns the shared buffer object containing:

```javascript
let sh = Buf.shared()
sh.buffers          // all open buffers
sh.ring             // buffer MRU ring
sh.id               // next buffer ID
sh.bBuffers         // special Buffers mode buffer
```

**Shared state structure**:
```
Win.shared().buf = {
  buffers: [...],
  ring: [...],
  id: 1,
  bBuffers: <buffer>
}
```

**Location**: `js/buf.mjs:21`

### `Em.get('Global')`

The global root event map. All key bindings ultimately inherit from here. It is
stored, not exported: `js/Em.mjs` keeps `root` private and hands it out by name,
which is how the tree reaches it everywhere (`Em.get('Global')` in the tests).

```javascript
Em.get('Global')            // global event map
Em.get('Global').ons        // global key bindings
Em.get('Global').otherwise  // fallback for unbound keys
```

**Location**: `js/Em.mjs:30`

### `Area.current(win)`

Returns the current area in a window.

```javascript
let a = Area.current()
a.tabs              // array of tabs
a.el                // DOM element
a.show()            // make current
```

**Location**: `js/Area.mjs:12`

## Global Event Listeners

Set up in `bred.html` or during app initialization:

### Keyboard Events

```javascript
globalThis.onkeydown → handleKeyDown() // View.current(), then Em.handle()
```

Routes through `Em.handle()` to find and execute commands. There is no keyup
handler, and no `onKeydown` global: the handler is assigned to `onkeydown` in
`js/bred.mjs:initHandlers`.

### Mouse Events

```javascript
globalThis.onclick → handleClick()        // primary button, handleMouse('click')
globalThis.onauxclick → handleClick()     // middle button, handleMouse('click.aux')
globalThis.oncontextmenu → handleMouse('context')
globalThis.onwheel → handleWheel()        // zoom with Ctrl
globalThis.onpaste → handleClick()
```

### Window Events

```javascript
win.on('resize') → hover.resize()    // main process, js/main.mjs
win.on('blur') → log                 // main process
win.on('focus') → log                // main process
```

### Clipboard Watcher (main process)

Monitors the system clipboard for external changes:

```javascript
// In js/main.mjs:watchClip()
setInterval(check, 1 * 1000)
```

Sends `clip.new` event to renderer when clipboard changes (`js/cut.mjs` reads it).

## Initialization Order

From `js/bred.mjs:initPackages`, after `Opt.init()` in `Bred.init`:

```
Scroll → Hist → Area → Cmd → Em → Win → Buf → Frame → Pane
→ View → Lsp → Ed → ViewMode → Dir → Cut → Exec → Shell → Apt → Vc
→ About → Prompt → Open → Switch → Compare → Tab → Ext → Place → OptUi
```

Each module calls `init()` which sets up its portion of global state.

## Shared Data Structure

`window.bred._shared()` returns one plain object created by
`js/bred.mjs:initShared`; each package stores its slice on it during `init()`:

```javascript
globalThis.bred._shared()
// {
//   win: { wins: [], id: 1 },              // Win.init
//   buf: { buffers: [], ring: [], id: 1 }  // Buf.init
// }
```

- `Win.shared()` returns `globalThis.bred._shared()`, which already reads
  `.win`
- `Buf.shared()` returns `Win.shared().buf`

## Per-Window State

The main process keeps its own `win.bred` bag on each BrowserWindow (the renderer
has the separate `window.bred` above):

```javascript
win.bred = {
  hover: { ... },      // hover popup (js/main.mjs, js/main-hover.mjs)
}
```

The window list is shared through `Win.shared().win.wins`, not through this bag.

## Global Properties on Window

```javascript
window.bredWin           // current Win
window.bred._shared()    // shared state accessor
window.tron              // IPC bridge
```

`window.bred` also holds the package modules themselves (`Area`, `Buf`, `Cmd`,
`Em`, ...), assigned in `js/bred.mjs:initPackages`; that is what `window.bred.Cmd`
and the other injected init.js names resolve to. That surface is for the legacy
`init.js`; the preferred `ext/init/init.mjs` imports the same modules directly --
see `doc/Init.md`.

## Related Files

| File | Purpose |
|------|---------|
| `js/win.mjs` | Window management, shared state |
| `js/pane.mjs` | Pane management |
| `js/buf.mjs` | Buffer management |
| `js/em.mjs` | Event map system |
| `js/area.mjs` | Area container |
| `bred.html` | DOM event listener setup |
| `js/main.mjs` | Main process IPC handlers |
