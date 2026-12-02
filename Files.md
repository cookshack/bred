# Bred Source Files and Exported Functions

## Overview

Bred is an Electron-based code editor that supports multiple editing backends (currently only CodeMirror 6). It is designed as a modern, extensible editor with features commonly found in Emacs-style editors, such as advanced navigation, multiple panes, and customizable key bindings.

The codebase is organized into several categories:
- Core application files that handle initialization and main functionality
- Editor backend implementations for different editing engines
- Electron process communication files for secure context isolation
- Main process file system operations
- Main process specialized functionality (browser, LSP, shell)
- User interface management files (panes, tabs, windows)
- Configuration and utility files
- Extension system files
- Version control integration
- Prompt and execution systems
- Directory and file browsing functionality

## File naming

The prefix says which process may import a file:

- `js/main-*.mjs` — main process only. `js/main.mjs` is the main entry point.
- `js/common-*.mjs` — imported by both main and renderer code.
- Everything else under `js/` and `ext/` — renderer/UI code.

Tests may import any layer. `bin/check-layering.mjs` enforces the import rules and the names, and runs as part of `npm run check`.

## Core Application Files

### js/main.mjs

Main Electron process entry point that initializes the application window and handles inter-process communication.

**Functions:**
- `version()` - Returns application version
- `os()` - Returns operating system information
- `initPackages(backend, cb)` - Initializes application packages
- `initDoc(devtools)` - Initializes document rendering
- `initMouse()` - Sets up mouse handling
- `makeScratch(p, cb)` - Creates a scratch buffer
- `initCmds()` - Initializes command handlers
- `initSearch(vfind, spec)` - Initializes search functionality
- `initDivSearch()` - Initializes div-based search
- `initBindings()` - Initializes keyboard and mouse bindings
- `initHandlers()` - Sets up event handlers
- `initTest()` - Initializes test buffer functionality
- `initEvalLine()` - Initializes line evaluation
- `initRecent()` - Initializes recent files functionality
- `initFontSize()` - Sets initial font size
- `initDivMode()` - Initializes div mode
- `start1(data, start2)` - Initial startup function
- `start2(devtools, frames)` - Secondary startup function
- `start3(tab)` - Tertiary startup function
- `initShared()` - Initializes shared resources
- `init()` - Main initialization function
- `initNewWindow()` - Initializes a new window

### js/bred.mjs

Main frontend initialization module that sets up the editor environment.

**Functions:**
- `version()` - Returns application version
- `os()` - Returns operating system information
- `initSearch(vfind, spec)` - Initializes search functionality with backend
- `patchModeKey()` - Returns patch mode key
- `makeMlDir(dir)` - Creates directory markup
- `setMlDir(buf, dir)` - Sets buffer directory markup
- `setIcon(buf, css, name, run)` - Sets buffer icon
- `initTheme(theme)` - Initializes editor theme
- `getCTag(name)` - Gets a ctag by name
- `addCTags(file)` - Adds ctags from a file
- `initCTags()` - Initializes ctags
- `initModeFns(mo)` - Initializes mode functions
- `tokenAt(x, y)` - Gets token at coordinates
- `makeDecor(spec)` - Creates a decoration
- `vforLines(view, cb)` - Iterates through lines in a view
- `vwordForward(view, u)` - Moves word forward in a view
- `save(fn, cb)` - Saves a file
- `enable(u, name)` - Enables/disables an option
- `enableBuf(u, name)` - Enables/disables a buffer option
- `init(backend, cb)` - Main initialization function
- `findLang(id)` - Finds a language by ID
- `register(spec)` - Registers a component
- `code(el, langId, text)` - Renders code in an element
- `fill(view, col)` - Fills paragraph to column width

### js/dom.mjs

DOM utility functions for creating and manipulating HTML elements.

**Functions:**
- `create(nodeName, content, classesOrAttrs, attrs)` - Creates an HTML element
- `append(parent, ...args)` - Appends content to a parent element
- `prepend(parent, ...children)` - Prepends content to a parent element
- `div(content, classes, attrs)` - Creates a div element
- `divId(id, content, classes, attrs)` - Creates a div with an ID
- `divCl(classes, content, attrs)` - Creates a div with classes
- `divIdCl(id, classes, content, attrs)` - Creates a div with ID and classes
- `span(content, classes, attrs)` - Creates a span element
- `img(src, alt, classes, attrs)` - Creates an image element
- `button(content, classes, attrs)` - Creates a button element

### js/cmd.mjs

Command system for handling editor commands and key bindings.

**Functions:**
- `init()` - Initializes command system
- `last()` - Returns last executed command
- `lastFlag(name)` - Returns last flag value
- `flagLast(name, val)` - Sets a flag value
- `universal(cmd)` - Gets universal argument multiplier
- `setUniversal()` - Sets universal argument
- `getMo(name, modeKey)` - Gets a command for a mode
- `get(name, buf)` - Gets a command
- `getAll(buf)` - Gets all commands
- `exec(name, buf, universalArg, we, ...args)` - Executes a command
- `run(name, buf, universalArg, we, ...args)` - Runs a command without recording
- `runMo(name, mo, universalArg, we, ...args)` - Runs a command in a mode
- `canon(name)` - Canonicalizes command name
- `add(name, cb, mo)` - Adds a command
- `remove(name)` - Removes a command

### js/mode.mjs

Mode system for different editing modes and contexts.

**Functions:**
- `add(key, spec)` - Adds a new mode
- `remove(key)` - Removes a mode
- `get(key)` - Gets a mode by key
- `getOrAdd(key)` - Gets or adds a mode
- `forEach(cb)` - Iterates through all modes
- `find(cb)` - Finds a mode
- `map(cb)` - Maps over all modes

### js/buf.mjs

Buffer management for handling text documents and their views.

**Functions:**
- `shared()` - Returns shared buffer storage
- `getRing()` - Gets buffer ring
- `capitalize(string)` - Capitalizes a string
- `prepDir(dir)` - Prepares a directory path
- `savePoss()` - Saves buffer positions
- `make(spec)` - Creates a new buffer
- `add(name, modeKey, content, dir, spec)` - Adds a buffer
- `queue(buf)` - Moves buffer to top of ring
- `top(buf)` - Gets top buffer
- `after(buf)` - Gets buffer after specified buffer
- `clear(buf)` - Clears buffer content
- `find(fn)` - Finds a buffer
- `map(fn)` - Maps over buffers
- `filter(fn)` - Filters buffers
- `forEach(fn)` - Iterates through buffers
- `view(buf, spec, cb)` - Creates a buffer view
- `print()` - Prints buffer debug information
- `register(spec)` - Registers buffer-related functionality

## Editor Backend Files

### js/wode.mjs

CodeMirror backend implementation (main module).

**Functions:**
- `version()` - Returns CodeMirror version
- `viewFromState(state)` - Gets view from editor state
- `findLang(id)` - Finds a language by ID
- `register(spec)` - Registers a component
- `makeBep(view, row, col)` - Creates a backend position
- `lineAtBep(view, bep)` - Gets line at backend position
- `lineAt(view, pos)` - Gets line at position
- `vsetPos(view, pos, reveal)` - Sets position in view
- `vgetPos(view)` - Gets position from view
- `vsetBepSpec(view, bep, spec)` - Sets backend position with options
- `ensurePointVisible(view)` - Ensures point is visible
- `posRow(pos)` - Gets row from position
- `posCol(pos)` - Gets column from position
- `vgetBep(view)` - Gets backend position
- `bepGt(bep1, bep2)` - Checks if bep1 > bep2
- `bepGtEq(bep1, bep2)` - Checks if bep1 >= bep2
- `bepLt(bep1, bep2)` - Checks if bep1 < bep2
- `bepLtEq(bep1, bep2)` - Checks if bep1 <= bep2
- `bepRow(view, bep)` - Gets row from backend position
- `rowLen(view, row)` - Gets row length
- `bepCol(view, bep)` - Gets column from backend position
- `vgetBepEnd(view)` - Gets end backend position
- `vsetBep(view, bep, reveal, keepSelection)` - Sets backend position
- `vbepIncr(view, bep)` - Increments backend position
- `vbepEq(bep1, bep2)` - Checks if backend positions are equal
- `bepRightOverSpace(view, bep)` - Moves position right over space
- `vgotoLine(view, num)` - Goes to a line
- `vlen(view)` - Gets line count
- `makePsn(view, bep)` - Makes a position object
- `vregion(view)` - Gets current region
- `initModeFns(mo)` - Initializes mode functions
- `vforward(v, u)` - Moves forward in view
- `forward(u)` - Moves forward
- `backward(u)` - Moves backward
- `wordForward(u)` - Moves word forward
- `wordBackward(u)` - Moves word backward
- `groupForward(u)` - Moves group forward
- `groupBackward(u)` - Moves group backward
- `syntaxForward(u)` - Moves syntax forward
- `syntaxBackward(u)` - Moves syntax backward
- `prevLine(v, u)` - Moves to previous line
- `nextLine(v, u)` - Moves to next line
- `prevBoundary(v, u)` - Moves to previous boundary
- `nextBoundary(v, u)` - Moves to next boundary
- `clearSelection(view)` - Clears selection
- `setMark(u)` - Sets a mark
- `activateMark()` - Activates mark
- `exchange()` - Exchanges point and mark
- `lineStart(view)` - Goes to line start
- `lineEnd(view)` - Goes to line end
- `vbufEnd(v)` - Goes to buffer end
- `vbufStart(v)` - Goes to buffer start
- `bufferStart()` - Goes to buffer start
- `bufferEnd()` - Goes to buffer end
- `scrollUp()` - Scrolls up
- `scrollDown()` - Scrolls down
- `toggleOverwrite()` - Toggles overwrite mode
- `selectAll()` - Selects all
- `topLevelStart(extras)` - Goes to top level start
- `topLevelEnd(extras)` - Goes to top level end
- `topOfPane()` - Goes to top of pane
- `bottomOfPane()` - Goes to bottom of pane
- `recenter(view)` - Recenters view
- `cancel()` - Cancels current operation
- `vsaveAs(view, cb)` - Saves as
- `vsave(view, cb)` - Saves view
- `undo()` - Undoes last action
- `redo()` - Redoes last action
- `setDecorMatch(decorParent, view, range)` - Sets match decoration
- `setDecorAll(decorParent, view, needle)` - Sets all decorations
- `vinsertAt(v, bep, u, text, setBep, to)` - Inserts text at position
- `vreplaceAt(view, range, text, more)` - Replaces text at range
- `vreplaceAtAll(view, range, text, more)` - Replaces text at all ranges
- `selfInsert(u, we)` - Self-inserts character
- `quotedInsert(u)` - Inserts quoted character
- `caseWord(cb)` - Cases word
- `capitalizeWord()` - Capitalizes word
- `newline()` - Inserts newline
- `newlineAndIndent()` - Inserts newline and indents
- `insertSlash(u)` - Inserts slash
- `openLine()` - Opens line
- `delPrevChar()` - Deletes previous character
- `delNextChar()` - Deletes next character
- `cutLine()` - Cuts line
- `delNextWordBound(n)` - Deletes next word boundary
- `suggest()` - Shows suggestions
- `nextSuggest()` - Shows next suggestion
- `prevSuggest()` - Shows previous suggestion
- `commentRegion(u)` - Comments/uncomments region
- `indentLine()` - Indents line
- `indentRegion()` - Indents region
- `indentBuffer()` - Indents buffer
- `sortLines()` - Sorts lines
- `insertTwoSpaces()` - Inserts two spaces
- `transposeChars()` - Transposes characters
- `trim()` - Trims whitespace
- `yank()` - Yanks text
- `yankRoll()` - Rolls yank
- `cut()` - Cuts selection
- `copy()` - Copies selection
- `openLint()` - Opens lint panel
- `firstDiagnostic(u, we)` - Shows first diagnostic
- `find(st)` - Finds text
- `replace(st, all, search)` - Replaces text
- `vgoXY(view, x, y)` - Goes to X,Y coordinates
- `vforLines(view, cb)` - Iterates through lines
- `vwordForward(view, u)` - Moves word forward
- `save(fn, cb)` - Saves file
- `enable(u, name)` - Enables option
- `enableBuf(u, name)` - Enables buffer option
- `initComplete()` - Initializes completion
- `addMarkAt(view, bep)` - Adds mark at position
- `topBep(view)` - Gets top visible position
- `bottomBep(view)` - Gets bottom visible position
- `addMode(lang, spec)` - Adds a language mode
- `code(el, langId, text)` - Renders code
- `fill(view, col)` - Fills to column

### js/wode-common.mjs

Common utilities for CodeMirror backend.

**Functions:**
- `bredView()` - Returns bred view facet
- `runOnCursors(view)` - Runs cursor callbacks
- `setValue(ed, text, addToHistory)` - Sets editor value
- `init()` - Initializes module

### js/wode-complete.mjs

Completion functionality for CodeMirror.

**Functions:**
- `init()` - Initializes completion

### js/wode-decor.mjs

Decoration handling for CodeMirror.

**Functions:**
- `markFromDec(dec)` - Creates mark from decoration
- `makeDecor(spec)` - Creates a decoration
- `makeDecorator(spec)` - Creates a decorator
- `decorate(view, mode)` - Applies decorations

### js/wode-find.mjs

Search functionality for CodeMirror.

**Functions:**
- `vfind(view, needle, decorParent, opts)` - Finds text in view

### js/wode-hi.mjs

Highlighting system for CodeMirror.

**Functions:**
- `highlighters` - Highlighter registry
- `stateHighlighters` - State field for highlighters
- `init()` - Initializes highlighters

### js/wode-lang.mjs

Language support for CodeMirror.

**Functions:**
- `langs` - Available languages
- `init()` - Initializes language support

### js/wode-mode.mjs

Mode system for CodeMirror.

**Functions:**
- `wexts` - Wode extensions
- `modeFromLang(id)` - Gets mode from language ID
- `modeLang(id)` - Gets language from mode ID
- `modeFor(path)` - Determines mode for file path
- `patchModeKey()` - Returns patch mode key
- `makeExtsMode(view)` - Makes mode extensions
- `makeExtsMinors(view)` - Makes minor mode extensions
- `seize(b, mode)` - Seizes buffer for mode
- `addMode(lang, spec)` - Adds a language mode
- `init()` - Initializes mode system

### js/wode-patch.mjs

Patch mode support for CodeMirror.

**Functions:**
- `extPatch` - Patch extension
- `extPatchDecor` - Patch decoration extension
- `init()` - Initializes patch support

### js/wode-peer.mjs

Peer collaboration support for CodeMirror.

**Functions:**
- `make(id, startVersion)` - Creates peer collaboration plugin

### js/wode-range.mjs

Range handling for CodeMirror.

**Functions:**
- `make(view, from, to)` - Creates a range
- `fromPoints(view, pos1, pos2)` - Creates range from positions

### js/wode-theme.mjs

Theme support for CodeMirror.

**Functions:**
- `themeExtension` - Theme extension
- `themeExtensionPart` - Theme extension compartment
- `Theme` - Theme object
- `themeHighlightingCode` - Code theme highlighting
- `themeExtensionCode` - Code theme extension
- `handleCustomTags(m)` - Handles custom syntax tags
- `init()` - Initializes theme

### js/wode-view.mjs

View management for CodeMirror.

**Functions:**
- `vonChange(view, cb)` - Registers change callback
- `voffChange(view, cb)` - Unregisters change callback
- `vonFocus(view, cb)` - Registers focus callback
- `voffFocus(view, cb)` - Unregisters focus callback
- `makePlaceholder(ph)` - Creates placeholder
- `init(view, spec, whenReady)` - Initializes view
- `reopen(view, lineNum, whenReady)` - Reopens view
- `copy(to, from, lineNum, whenReady)` - Copies view
- `revertV(view, spec, whenReady)` - Reverts view

### js/wode-watch.mjs

File watching for CodeMirror.

**Functions:**
- `watch(buf, path)` - Watches file for changes
- `init()` - Initializes watcher

### js/ed.mjs

High-level editor functionality and utilities.

**Functions:**
- `divMl(dir, name, opts)` - Creates markup language element
- `divW(dir, name, opts)` - Creates editor wrapper
- `makePos(row, col)` - Creates a position object
- `posRowDecr(pos)` - Decrements position row
- `posRowIncr(pos)` - Increments position row
- `themeExtension()` - Gets theme extension
- `langs()` - Gets available languages
- `make(p, spec, cb)` - Makes an editor instance
- `charForInsert(we)` - Gets character for insertion
- `mtypeFromExt(ext)` - Gets MIME type from extension
- `supports(mtype)` - Checks if MIME type is supported
- `supportsExt(ext)` - Checks if extension is supported
- `escapeForRe(s)` - Escapes string for regex
- `initComplete()` - Initializes completion
- `initFlushLines(mo)` - Initializes flush lines
- `initGotoLine(mo)` - Initializes goto line
- `initQR(mo)` - Initializes query replace
- `initSearch(mo)` - Initializes search
- `patchModeKey()` - Gets patch mode key
- `makeMlDir(dir)` - Makes markup language directory
- `setMlDir(buf, dir)` - Sets markup language directory
- `setIcon(buf, css, name, run)` - Sets buffer icon
- `initTheme(theme)` - Initializes theme
- `setBackend(be, cb)` - Sets editor backend
- `getCTag(name)` - Gets ctag by name
- `addCTags(file)` - Adds ctags from file
- `initCTags()` - Initializes ctags
- `initModeFns(mo)` - Initializes mode functions
- `tokenAt(x, y)` - Gets token at coordinates
- `makeDecor(spec)` - Makes decoration
- `vforLines(view, cb)` - Iterates through lines
- `vwordForward(view, u)` - Moves word forward
- `save(fn, cb)` - Saves file
- `enable(u, name)` - Enables option
- `enableBuf(u, name)` - Enables buffer option
- `init(backend, cb)` - Initializes editor
- `findLang(id)` - Finds language by ID
- `register(spec)` - Registers component
- `code(el, langId, text)` - Displays code
- `fill(view, col)` - Fills paragraph
- `onCursor(cb)` - Adds cursor callback

## Electron Process Communication Files

### js/preload.js

Electron preload script for secure context isolation

**Functions:**
- `tron.cmd(name, args)` - Invokes a command in the main process
- `tron.acmd(name, args)` - Asynchronously invokes a command in the main process
- `tron.send(ch, ...args)` - Sends a message to the main process
- `tron.receive(ch, cb)` - Receives a one-time response from the main process
- `tron.on(ch, cb)` - Registers a listener for messages from the main process
- `tron.off(ch, cb)` - Unregisters a listener for messages from the main process

## Main Process File System Operations

### js/main-file.mjs

File operation handlers in main process

**Functions:**
- `onCp(e, ch, onArgs)` - Handles file copy operations
- `onExists(e, ch, onArgs)` - Checks if a file exists
- `onGet(e, ch, onArgs)` - Reads a file
- `onLn(e, ch, onArgs)` - Creates symbolic links
- `onModify(e, ch, onArgs)` - Modifies a file with edits
- `onMv(e, ch, onArgs)` - Moves files
- `onPatch(e, ch, onArgs)` - Applies a patch to a file
- `onRm(e, ch, onArgs)` - Removes a file
- `onSave(e, ch, onArgs)` - Saves a file
- `onSaveTmp(e, onArgs)` - Saves a temporary file
- `onStat(e, ch, onArgs)` - Gets file statistics
- `onTouch(e, ch, onArgs)` - Updates file access/modify times
- `onWatch(e, ch, onArgs)` - Watches a file for changes

### js/main-dir.mjs

Directory operation handlers in main process

**Functions:**
- `onGet(e, ch, dir)` - Reads directory contents
- `onMake(e, ch, dir)` - Creates a directory
- `onRm(e, ch, onArgs)` - Removes a directory
- `onWatch(e, ch, onArgs)` - Watches a directory for changes

## Main Process Specialized Functionality

### js/main-browse.mjs

File browser functionality

**Functions:**
- `onOpen(e, ch, onArgs)` - Opens a web browser view
- `onZoom(e, onArgs)` - Zooms the browser view
- `onBack(e, onArgs)` - Navigates back in browser history
- `onClose(e, onArgs)` - Closes a browser view
- `onReload(e, onArgs)` - Reloads a browser view
- `onReopen(e, onArgs)` - Reopens a browser view
- `onPass(e, onArgs)` - Passes input events to a browser view
- `init()` - Initializes the browser module

### js/main-lsp.mjs

Language Server Protocol integration

**Functions:**
- `setWin(w)` - Sets the main window reference
- `onEdit(e, ch, onArgs)` - Handles LSP edit notifications
- `onReq(e, ch, onArgs)` - Handles LSP requests
- `make(lang, dir)` - Creates an LSP client for a language

### js/main-shell.mjs

Shell command execution

**Functions:**
- `on(e, ch, onArgs, ctx)` - Executes shell commands with default settings
- `onRun(e, ch, onArgs, ctx)` - Executes shell commands with custom settings
- `onOpen(e, ch, onArgs)` - Opens URLs in external applications
- `onShow(e, ch, onArgs)` - Shows files in system file manager

## User Interface Management Files

### js/pane.mjs

Pane management and layout

**Functions:**
- `init()` - Initializes the pane system
- `current(frame)` - Gets the current pane in a frame
- `focusView(view, skipEd, skipEle)` - Focuses a pane containing a view
- `add(frame, b, lineNum)` - Adds a new pane
- `nextOrSplit()` - Gets the next pane or creates a new split
- `split()` - Splits the current pane
- `max()` - Maximizes the current pane
- `holding(el)` - Gets the pane containing an element
- `holdingView(view)` - Gets the pane containing a view
- `bury(pane)` - Buries the buffer in a pane
- `clearBuf(buf)` - Clears a buffer from all panes
- `cancel()` - Cancels current operation
- `recenter()` - Recenters the current view
- `openFile(path, lineNum, whenReady)` - Opens a file in the current pane
- `openDir(path)` - Opens a directory in the current pane
- `open(path, lineNum, whenReady)` - Opens a file or directory
- `length()` - Gets the number of panes in the current frame
- `top(frame)` - Gets the top pane in a frame
- `forEach(cb)` - Iterates through all panes

### js/tab.mjs

Tab management and navigation

**Functions:**
- `init()` - Initializes the tab system
- `add(area, options)` - Adds a new tab
- `get(area, id)` - Gets a tab by ID
- `getByIndex(area, i)` - Gets a tab by index
- `current(area)` - Gets the current tab in an area
- `forEach(area, cb)` - Iterates through tabs in an area
- `every(area, cb)` - Checks if all tabs in an area satisfy a condition

### js/win.mjs

Window management

**Functions:**
- `add(window, spec)` - Adds a new window
- `current()` - Gets the current window
- `forEach(cb)` - Iterates through all windows
- `root()` - Checks if this is the root window
- `shared()` - Gets shared window data
- `init()` - Initializes the window system

## Configuration and Utility Files

### js/opt.mjs

Option and configuration management

**Functions:**
- `load(cb)` - Loads options from storage
- `check(name)` - Validates option name format
- `declare(name, type, value)` - Declares an option with type and default value
- `get(name)` - Gets an option value
- `set(name, value)` - Sets an option value
- `toggle(name)` - Toggles a boolean option
- `type(name)` - Gets an option type
- `onSet1(name, cb)` - Registers a callback for when an option changes
- `onSet(nameOrArray, cb)` - Registers callbacks for when options change
- `onSetBuf1(name, cb)` - Registers a callback for when a buffer option changes
- `onSetBuf(nameOrArray, cb)` - Registers callbacks for when buffer options change
- `forEach(cb)` - Iterates through all options
- `map(cb)` - Maps over all options
- `sort()` - Returns sorted option entries
- `buf(buffer)` - Creates buffer-specific options interface
- `mode()` - Creates mode-specific options interface
- `init()` - Initializes the options system

### js/mess.mjs

Messaging system for displaying messages to the user.

**Functions:**
- `log(...args)` - Logs a message
- `say(...args)` - Displays a message
- `warn(...args)` - Displays a warning
- `yell(...args)` - Displays an error
- `echo(...args)` - Echoes a message
- `echoMore(...args)` - Echoes additional message
- `trace(...args)` - Logs a trace

### js/css.mjs

CSS manipulation utilities.

**Functions:**
- `add(ele, classes)` - Adds classes to element
- `remove(ele, classes)` - Removes classes from element
- `toggle(ele, classes)` - Toggles classes on element
- `has(ele, classes)` - Checks if element has classes
- `enable(ele)` - Enables element
- `disable(ele)` - Disables element
- `show(ele)` - Shows element
- `hide(ele)` - Hides element
- `expand(ele)` - Expands element
- `retract(ele)` - Retracts element
- `initCss(cb)` - Initializes CSS

### js/common-util.mjs

General utility functions.

**Functions:**
- `homeSet(h)` - Sets the home directory
- `home()` - Gets the home directory
- `arrRm1(arr, pred)` - Removes an element from an array
- `stripFilePrefix(path)` - Strips file:// prefix from path
- `stripAnsi(str)` - Strips ANSI escape codes from string
- `bool(x)` - Converts value to boolean
- `defined(arg)` - Checks if argument is defined
- `urlAt(l, pos)` - Gets URL at position in line
- `includes(text, needle, foldCase)` - Checks if text includes needle
- `use()` - Utility function to prevent warnings about unused arguments

## Extension System Files

### js/ext.mjs

Extension management system

**Functions:**
- `load(dir, name, cb)` - Loads an extension
- `loadAll()` - Loads all extensions
- `get(name)` - Gets an extension by name
- `init()` - Initializes the extension system

## Version Control Integration Files

### js/vc.mjs

Version control integration (Git)

**Functions:**
- `initStash()` - Initializes stash functionality
- `initCommit()` - Initializes commit functionality
- `applyHunkTooPrecise(view, hunk)` - Applies a precise hunk
- `initEqual()` - Initializes diff/patch viewing
- `initLog()` - Initializes Git log viewing
- `initAnnotate()` - Initializes Git annotate (blame) functionality
- `init()` - Initializes the VC system

## Prompt and Execution System Files

### js/exec.mjs

Command execution interface

**Functions:**
- `divW()` - Creates execution window
- `init()` - Initializes the execution system

### js/prompt.mjs

Prompt system for user input

**Functions:**
- `callerView()` - Gets the caller view
- `yn(content, spec, cb)` - Shows yes/no prompt
- `choose(content, choices, spec, cb)` - Shows choice prompt
- `demand(em, co)` - Shows a demand prompt
- `demandBuf(w, spec)` - Shows a demand buffer
- `close()` - Closes the prompt
- `ask(spec, cb)` - Shows an ask prompt
- `dir(spec)` - Shows directory prompt
- `file(spec)` - Shows file prompt
- `init()` - Initializes the prompt system

## Directory and File Browsing Files

### js/dir.mjs

Directory browsing and file management

**Functions:**
- `nav(path, run)` - Creates navigation elements
- `formatTime(date, tz, timeFormat, includeSeconds)` - Formats a time
- `getMarked(b)` - Gets marked files
- `add(p, dir, initialFile)` - Adds a directory buffer
- `init()` - Initializes directory functionality

### js/browse.mjs

Web browsing functionality

**Functions:**
- `browse(href)` - Opens a web browser
- `init()` - Initializes browsing functionality

## Additional Utility Files

### js/about.mjs

About/help system

**Functions:**
- `initDescribeKey()` - Initializes key description functionality
- `initDescribeCmd()` - Initializes command description functionality
- `initDescribeWord()` - Initializes word description functionality
- `init()` - Initializes the about/help system

### js/apt.mjs

APT package management interface

**Functions:**
- `run(cmd)` - Runs an APT command
- `init()` - Initializes APT functionality

### js/area.mjs

UI area management

**Functions:**
- `add(win, name)` - Adds an area
- `current(win)` - Gets the current area
- `getByName(win, name)` - Gets an area by name
- `hide(win, name)` - Hides an area
- `show(win, name)` - Shows an area
- `forEach(cb)` - Iterates through areas

### js/cut.mjs

Cut/copy/paste functionality

**Functions:**
- `nth(i)` - Gets nth cut item
- `add(str)` - Adds a string to cut buffer
- `clear()` - Clears cut buffer

### js/em.mjs

Emacs-style key binding system

**Functions:**
- `init()` - Initializes key binding system
- `on(key, cmd, modeKey)` - Registers a key binding
- `replace(em)` - Replaces current keymap
- `make(prefix)` - Creates a new keymap
- `seq(cmd, buf)` - Gets key sequence for command
- `look(wes, nth, buf, cb)` - Looks up a key sequence

### js/frame.mjs

Frame management (subdivisions of areas)

**Functions:**
- `add(tab, spec)` - Adds a frame
- `current(tab)` - Gets current frame
- `find(cb)` - Finds a frame
- `forEach(cb)` - Iterates through frames

### js/hist.mjs

History management

**Functions:**
- `ensure(name)` - Ensures a history exists
- `add(name, item)` - Adds an item to history
- `get(name)` - Gets history by name
- `forEach(cb)` - Iterates through histories

### js/icon.mjs

Icon management

**Functions:**
- `path(name)` - Gets icon path
- `alt(name)` - Gets icon alt text
- `mode(name)` - Gets mode icon
- `modePath(name)` - Gets mode icon path
- `setHave(yes)` - Prefer the all-the-icons tree README.md symlinks, or the shipped `img/`

### js/lsp.mjs

Language Server Protocol client

**Functions:**
- `init()` - Initializes LSP client

### js/man.mjs

Manual page viewer. Design notes and the current scoreboard: `doc/Man.md`.
Finds a page with `man -w`, reads the roff source, parses
it, and draws it in a div buffer; a page that cannot be parsed is refused with
the offending constructs rather than shown badly. References such as `ls(1)`
set `data-topic`, so clicks follow them; `g` reloads the page.

**Functions:**
- `init()` - Initializes the viewer and the `man` command

### js/man-render.mjs

Draws the man-parse block model as DOM: headings, paragraphs, tagged
paragraphs, insets, lists, tables, literal blocks and inline styled runs.
`man:` links carry `data-topic` for the viewer to follow.

**Functions:**
- `render(doc)` - Returns `{ el, toc }` for a parsed document

### js/man-roff.mjs

Roff dialect inventory for manual pages. Classifies every macro, request and
escape as renderable, metric (spacing only), ignorable or unsupported; anything
unknown is unsupported, because a page either renders faithfully or is refused.

**Functions:**
- `scan(text)` - Scans a page, returning `kind` (man/mdoc/include), `ok`,
  `fails`, `tolerated`, `unresolved` and construct counts
- `macroClass(name)` / `escapeClass(name)` - Class of one construct
- `stringIsKnown(name)` / `registerIsKnown(name)` - Predefined groff names

### js/man-char.mjs

Special character names used by `\(xx` and `\[name]`, with groff's Latin
accents, punctuation and Greek. An unknown name fails the page.

**Functions:**
- `charOf(name)` - Character for a two-character name, or `0`
- `charOfBracket(name)` - Character for a bracketed name, including `uXXXX`
  and `charNN`
- `charByNumber(num)` - Character for a code point

### js/man-parse.mjs

Roff interpreter for man(7): turns a page into a renderer-agnostic block model
(headings, paragraphs, tagged paragraphs, insets, literal blocks, tbl tables
and inline styled runs). A page either parses or is refused; `fails` names the
construct and line responsible.

**Functions:**
- `parse(text, spec)` - Returns `ok`, `fails` and `doc`; `spec.include(path)`
  resolves `.so`
- `toText(blocks)` - Plain text of the block model, for tests and diffs

### js/menu.mjs

Menu system

**Functions:**
- `make(win)` - Creates a menu
- `init()` - Initializes menu system

### js/open.mjs

File opening functionality

**Functions:**
- `init()` - Initializes file opening functionality

### js/panel.mjs

Panel management

**Functions:**
- `add(spec)` - Adds a panel
- `get(name)` - Gets a panel by name
- `forEach(cb)` - Iterates through panels

### js/point.mjs

Cursor/point management

**Functions:**
- `make(elePane, ele)` - Creates a point
- `init()` - Initializes point system

### js/recent.mjs

Recent files management

**Functions:**
- `add(path, type)` - Adds a file to recent list
- `get()` - Gets recent files
- `init()` - Initializes recent files system

### js/scroll.mjs

Scrolling functionality

**Functions:**
- `redraw(view, spec, cb)` - Redraws scrollable content
- `show(surf, numLines)` - Shows scrollable content

### js/scrollbar.mjs

Custom DOM scrollbar for a scroll container (editor and div views)

**Functions:**
- `make(scroller, opts)` - Hides the native scrollbar, builds the bar in the scroller's parent, and returns `{ update, render, destroy, el, elH }` (`update` is rAF-throttled). `opts.axes` is `'y'` (the default), `'x'` or `'yx'`; both bars have double and single arrows at each end, but the horizontal one is a transparent overlay whose thumb and arrows appear only while the pointer is in the strip. js/view.mjs asks for `'yx'` on div views and `'y'` on editor views
- `thumbFor(scrollTop, scrollHeight, clientHeight, trackHeight)` - Thumb size/position (pure)
- `scrollForThumb(thumbTop, trackHeight, thumbHeight, scrollHeight, clientHeight)` - Scroll offset for a thumb position (pure)

### js/shell.mjs

Shell command execution

**Functions:**
- `run(dir, sc, args, spec)` - Runs a shell command
- `runToString(dir, sc, args, multi, cb)` - Runs shell command and captures output
- `spawn1(sc, args, spec, cb)` - Spawns a shell command
- `shell1(cmd, spec, cb)` - Runs a shell command with default settings
- `edit()` - Edits current file
- `nextErr(nth)` - Moves to next error
- `init()` - Initializes shell functionality

### js/switch.mjs

Switch/choice interface

**Functions:**
- `divW(choices, spec)` - Creates switch window
- `init()` - Initializes switch functionality

### js/view.mjs

View management

**Functions:**
- `make(b, spec, cb)` - Creates a view

### js/view-mode.mjs

View mode functionality

**Functions:**
- `init()` - Initializes view mode

### js/welcome.mjs

Welcome screen

**Functions:**
- `init()` - Initializes welcome screen

## Theme Files

### js/theme-solarized.js

Solarized theme implementation

**Functions:**
- `toX(r)` - Converts to hex
- `toHex(c)` - Converts color to hex
- `init(name, clrs, meanings, filterMeanings)` - Initializes theme

### js/theme-solarized-dark.mjs

Solarized dark theme

**Functions:**
- `init()` - Initializes dark theme

### js/theme-solarized-light.mjs

Solarized light theme

**Functions:**
- `init()` - Initializes light theme

## Directory Overview

### css/

Contains CSS stylesheets for the application UI:

- `bred.css` - Main application styles
- `browse.css` - Browser component styles
- `buffers.css` - Buffer-related styles
- `cut.css` - Cut/copy/paste styles
- `describe-cmd.css` - Command description styles
- `describe-key.css` - Key description styles
- `dir.css` - Directory browsing styles
- `ed.css` - Editor component styles
- `exec.css` - Execution interface styles
- `exts.css` - Extension management styles
- `lang.css` - Language-specific styles
- `langs.css` - Language list styles
- `manpage.css` - Manual page styles
- `mess.css` - Messaging system styles
- `options.css` - Options/preferences styles
- `recent.css` - Recent files styles
- `switch.css` - Switch/choice interface styles
- `test-buffer.css` - Test buffer styles
- `vc.css` - Version control styles
- `web.css` - Web browsing styles

### img/

Contains SVG and PNG icons used throughout the application:

- Application icons (logo, bred.svg)
- UI element icons (x.svg, plus.svg, split.svg, etc.)
- File type icons (csv.svg)
- Action icons (calendar.svg, restart.svg, etc.)
- Navigation icons (up.svg, down.svg, open.svg, etc.)

### lib/

Contains third-party libraries and dependencies:

- `@babel/` - Babel JavaScript compiler
- `@codemirror/` - CodeMirror editor components
- `@lezer/` - Lezer parser library
- `ace/` - ACE editor components
- Various utility libraries (diff.js, crelt.js, style-mod.js, etc.)
- Language server protocol implementation
- Type definitions and JSON data files

### etc/

Contains miscellaneous files:

- `shot.png` - Screenshot
- `single.bashrc` - Bash configuration for single command execution
- `swab.xcf` - GIMP image file

### ext/

Contains extension modules that can be added to enhance functionality:

- Extension-specific JavaScript and CSS files
- Configuration files for each extension

### bin/

Contains executable scripts and utilities:

- Git-related scripts (git-stash-apply, git-stash-drop, etc.)
- System integration scripts
- Utility scripts for various operations
- `man-audit` - Reports which installed man pages cannot be rendered, and why.
  `--parse` runs the interpreter; otherwise it reports the static inventory.
  Also takes `--root`, `--list` and `--json`
- `man-diff` - Compares the parser's text with `man -Tutf8` over an installed
  corpus and reports reference words missing from our output. `--page FILE`
  shows one page in detail; also `--root`, `--section`, `--max`, `--min`,
  `--all` and `--list`
- `loop-child.mjs` - Launches one subsession subagent: a child session of the
  chat it runs in, prompted once. `subsession "Say hi"` -- that is what the
  container exposes; `docker/opencode/bin/subsession` is the wrapper baked to
  `/usr/local/bin` that execs this file, because a repo's `bin/` is not on PATH
  and "run `bin/loop-child.mjs`" made agents hunt for it. It appears as a
  tab and in the Assist sidebar. Needs `OPENCODE_SESSION_ID` (every agent has
  it), so it refuses from a plain shell. The child is created in the parent
  chat's `location.directory`, not the caller's cwd. The shared implementation
  is `loop-subagent.mjs`, which `loop-prompt.mjs` also uses.
- `loop-run.mjs` - The supervisor: N short-lived workers, respawned, until the
  run clock says stop. Each worker is an `opencode run` process, so it is not
  visible in any chat.
- `loop-prompt.mjs` - The same loop, but each worker is a subsession subagent of
  the chat it runs in, so it is visible. `--workers N`, `--once`, `--dry`.
- `loop.mjs` - The loop tool: `status`, `pick --claim`, `merge`, `note`,
  `settle`, `file`, `reap`. See doc/Loop-workers.md.
- `code-diag` - Why a Code container stopped answering: state, the published
  port from the host, the same port from inside the container, pid 1, the log
  tail, and the host's inotify instances, then a verdict (`ok`, `exited`,
  `port`, `inotify`, `server`, `unknown`).
  Takes a container name or just the buffer id; no argument means the newest.
  A failed Code startup runs it before closing the container
  (`js/main-code-server.mjs`'s `diag`), so one implementation serves both.

