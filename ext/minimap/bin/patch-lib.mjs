// Patch the vendored minimap lib. sync-scope regenerates lib/ from
// node_modules, so edits have to be applied here on every install.
//
// The stock lib touches CodeMirror's contentDOM while drawing: beforeDraw()
// throws the font cache away on every render, so every render appends and
// removes a mock line per tag to measure fonts. That makes CM remeasure and
// repaint on every scroll frame, which shows up as the minimap (and anything
// painted with it, like the custom scrollbar) blinking.
//
// This is idempotent because the generated lib outlives one run: `make prep`
// runs it after an install, and a second run on an already-patched file must
// succeed and change nothing.

import { existsSync, readFileSync, writeFileSync } from 'node:fs'

let changed, fail, file, src

file = new URL('../lib/@replit/codemirror-minimap.js', import.meta.url)
// The extension is optional. A checkout that never installed it has no lib to
// patch, and that is not a failure.
if (existsSync(file) == 0)
  process.exit(0)
src = readFileSync(file, 'utf8')
changed = 0
fail = 0

// `marker` is text only the patched lib has, so the second run recognises its
// own work instead of reporting the stock pattern as missing.
function patch
(before, after, marker) {
  if (src.includes(marker))
    return
  if (src.includes(before)) {
    src = src.replace(before, after)
    changed = 1
    return
  }
  console.error('minimap patch: pattern missing: ' + before.split('\n')[0].trim())
  fail = 1
}

// Keep font info between frames, dropping it only when the editor font (which
// the minimap scales) actually changes. Font info is measured from a mock line
// inside contentDOM, so this is what stops the DOM churn per render.
patch(`    beforeDraw() {
        this._fontInfoMap.clear(); // TODO: Confirm this worked for theme changes or get rid of it because it's slow
    }`,
      `    beforeDraw() {
        /* Drop the cache only when the base font changed (cheap read, no DOM writes). */
        const style = window.getComputedStyle(this.view.contentDOM);
        const sig = style.fontFamily + " " + style.fontSize + " " + style.lineHeight;
        if (sig !== this._fontSig) {
            this._fontSig = sig;
            this._fontInfoMap.clear();
        }
    }`,
      'this._fontSig')

// Only write canvas size when it changes: assigning width/height clears the
// canvas, so doing it every frame is a full repaint for no reason.
patch(`        this.dom.style.width = this.getWidth() + "px";
        this.canvas.style.maxWidth = this.getWidth() + "px";
        this.canvas.width = this.getWidth() * Scale.PixelMultiplier;
        const domHeight = this.view.dom.getBoundingClientRect().height;
        this.inner.style.minHeight = domHeight + "px";
        this.canvas.height = domHeight * Scale.PixelMultiplier;
        this.canvas.style.height = domHeight + "px";`,
      `        const width = this.getWidth();
        if (this.dom.style.width !== width + "px")
            this.dom.style.width = width + "px";
        if (this.canvas.style.maxWidth !== width + "px")
            this.canvas.style.maxWidth = width + "px";
        if (this.canvas.width !== width * Scale.PixelMultiplier)
            this.canvas.width = width * Scale.PixelMultiplier;
        const domHeight = this.view.dom.getBoundingClientRect().height;
        if (this.inner.style.minHeight !== domHeight + "px")
            this.inner.style.minHeight = domHeight + "px";
        if (this.canvas.height !== domHeight * Scale.PixelMultiplier)
            this.canvas.height = domHeight * Scale.PixelMultiplier;
        if (this.canvas.style.height !== domHeight + "px")
            this.canvas.style.height = domHeight + "px";`,
      'if (this.canvas.width !== width * Scale.PixelMultiplier)')

// Never make the editor a scroll container. With `overflow-y: auto` the browser
// computes `overflow-x` as auto too, so a sub-pixel overflow shows native
// scrollbars on both axes. Those take 15px off the editor, which reflows the
// content, removes the overflow, hides the scrollbars again and loops forever.
// The scroller (.cm-scroller) is the real scroll container.
patch(`    "&": {
        height: "100%",
        overflowY: "auto",
    },`,
      `    "&": {
        height: "100%",
        overflow: "hidden",
    },`,
      'overflow: "hidden",')

if (fail) {
  console.error('minimap patch: lib not modified')
  process.exit(1)
}

if (changed)
  writeFileSync(file, src)
