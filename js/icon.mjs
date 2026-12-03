let have

export
function setHave
(yes) {
  have = yes
}

export
function path
(name) {
  if (name == 'assist')
    return 'img/assist.svg'

  if (name == 'bred')
    return 'img/bred.svg'

  if (name == 'csv')
    return 'img/csv.svg'

  if (name == 'menu')
    return 'img/menu.svg'

  if (name == 'prompt')
    return 'img/prompt-square.svg'

  if (name == 'shell')
    return 'img/shell.svg'

  if (name == 'thinking.active')
    return 'img/thinking-active.svg'

  if (name == 'thinking.zen')
    return 'img/thinking-zen.svg'

  if (name == 'warning')
    return 'img/warning.svg'

  if (name == 'welcome')
    return 'img/welcome.svg'

  // A richer set, if README.md's "Optional: Install Icons" symlink is in
  // place: lib/svg -> all-the-icons.el/svg. js/bred.mjs probes this at
  // startup and calls setHave(0) when it is missing, which falls through
  // to the img/* icons the repository ships.
  //
  // The block lists only names the returns above do not already answer. A name
  // listed in both places never reaches its entry here, so that entry is a path
  // nothing can answer -- `assist`, `menu`, `shell` and `welcome` used to be
  // listed here too, and installing the richer tree never changed them. They
  // are this repository's own icons and answer img/ either way, which is what
  // the returns above say.
  if (have) {
    if (name == 'arrow-down')
      return 'lib/svg/octicons/arrow-down-24.svg'

    if (name == 'arrow-left')
      return 'lib/svg/octicons/arrow-left-24.svg'

    if (name == 'arrow-right')
      return 'lib/svg/octicons/arrow-right-24.svg'

    if (name == 'arrow-up')
      return 'lib/svg/octicons/arrow-up-24.svg'

    if (name == 'binary')
      return 'lib/svg/octicons/file-binary-24.svg'

    if (name == 'c_cpp')
      return 'lib/svg/file-icons/C++.svg'

    if (name == 'chat')
      return 'lib/svg/material-icons/chat/materialiconsoutlined/24px.svg'

    if (name == 'clipboard')
      return 'lib/svg/fluentui-system-icons/ic_fluent_clipboard_32_regular.svg'

    if (name == 'close')
      return 'lib/svg/vscode-codicons/close.svg'

    if (name == 'config')
      return 'lib/svg/material-icons/settings_applications/materialicons/24px.svg'

    if (name == 'css')
      return 'lib/svg/mfixx/css.svg'

    if (name == 'dark')
      return 'lib/svg/material-icons/dark_mode/materialiconsoutlined/24px.svg'

    if (name == 'diagnostic')
      return 'lib/svg/fontawesome-4/heartbeat.svg'

    if (name == 'dir')
      return 'lib/svg/octicons/file-directory-24.svg'

    if (name == 'docker')
      return 'lib/svg/file-icons/Docker.svg'

    if (name == 'dom')
      return 'lib/svg/file-icons/DOM.svg'

    if (name == 'elisp')
      return 'lib/svg/file-icons/Emacs.svg'

    if (name == 'external')
      return 'lib/svg/octicons/link-external-24.svg'

    if (name == 'handwave')
      return 'lib/svg/fluentui-system-icons/ic_fluent_hand_wave_24_regular.svg'

    if (name == 'help')
      return 'lib/svg/file-icons/Manpage.svg'

    if (name == 'html')
      return 'lib/svg/mfixx/html.svg'

    if (name == 'javascript')
      return 'lib/svg/devopicons/js.svg'

    if (name == 'json')
      return 'lib/svg/vscode-codicons/json.svg'

    if (name == 'light')
      return 'lib/svg/material-icons/light_mode/materialiconsoutlined/24px.svg'

    if (name == 'lisp')
      return 'lib/svg/file-icons/Common-Lisp.svg'

    if (name == 'list')
      return 'lib/svg/octicons/list-unordered-24.svg'

    if (name == 'log')
      return 'lib/svg/octicons/log-24.svg'

    if (name == 'manpage')
      return 'lib/svg/file-icons/Manpage.svg'

    if (name == 'markdown')
      return 'lib/svg/devopicons/markdown.svg'

    if (name == 'browse')
      return 'lib/svg/material-icons/open_in_browser/materialicons/24px.svg'

    if (name == 'patch')
      return 'lib/svg/file-icons/Patch.svg'

    if (name == 'perl')
      return 'lib/svg/mfixx/perl.svg'

    if (name == 'python')
      return 'lib/svg/mfixx/python.svg'

    if (name == 'refresh')
      return 'lib/svg/material-icons/refresh/materialicons/24px.svg'

    if (name == 'robot')
      return 'lib/svg/file-icons/Robots.svg'

    if (name == 'rust')
      return 'lib/svg/devopicons/rust.svg'

    if (name == 'search')
      return 'lib/svg/octicons/search-24.svg'

    if (name == 'save')
      return 'lib/svg/fluentui-system-icons/ic_fluent_save_24_regular.svg'

    if (name == 'save_edit')
      return 'lib/svg/fluentui-system-icons/ic_fluent_save_edit_24_regular.svg'

    if (name == 'sh')
      return 'lib/svg/mfixx/shell.svg'

    if (name == 'stop')
      return 'lib/svg/material-icons/stop_circle/materialicons/24px.svg'

    if (name == 'tex')
      return 'lib/svg/file-icons/LaTeX.svg'

    if (name == 'text')
      return 'lib/svg/fluentui-system-icons/ic_fluent_text_32_filled.svg'

    if (name == 'trash')
      return 'lib/svg/octicons/trash-24.svg'

    if (name == 'tree')
      return 'lib/svg/material-icons/account_tree/materialiconsoutlined/24px.svg'

    if (name == 'x')
      return 'lib/svg/vscode-codicons/close.svg'

    if (name == 'zig')
      return 'lib/svg/file-icons/Zig.svg'
  }

  if (name == 'arrow-down')
    return 'img/arrow-down.svg'
  if (name == 'arrow-left')
    return 'img/arrow-left.svg'
  if (name == 'arrow-right')
    return 'img/arrow-right.svg'
  if (name == 'arrow-up')
    return 'img/arrow-up.svg'
  if (name == 'binary')
    return 'img/binary.svg'
  if (name == 'browse')
    return 'img/browse.svg'
  if (name == 'c_cpp')
    return 'img/c_cpp.svg'
  if (name == 'chat')
    return 'img/chat.svg'
  if (name == 'clipboard')
    return 'img/clipboard.svg'
  if (name == 'close')
    return 'img/close.svg'
  if (name == 'config')
    return 'img/config.svg'
  if (name == 'css')
    return 'img/css.svg'
  if (name == 'dark')
    return 'img/dark.svg'
  if (name == 'diagnostic')
    return 'img/diagnostic.svg'
  if (name == 'dir')
    return 'img/dir.svg'
  if (name == 'docker')
    return 'img/docker.svg'
  if (name == 'dom')
    return 'img/dom.svg'
  if (name == 'elisp')
    return 'img/elisp.svg'
  if (name == 'external')
    return 'img/external.svg'
  if (name == 'handwave')
    return 'img/handwave.svg'
  if (name == 'help')
    return 'img/help.svg'
  if (name == 'html')
    return 'img/html.svg'
  if (name == 'javascript')
    return 'img/javascript.svg'
  if (name == 'json')
    return 'img/json.svg'
  if (name == 'light')
    return 'img/light.svg'
  if (name == 'lisp')
    return 'img/lisp.svg'
  if (name == 'list')
    return 'img/list.svg'
  if (name == 'log')
    return 'img/log.svg'
  if (name == 'manpage')
    return 'img/manpage.svg'
  if (name == 'markdown')
    return 'img/markdown.svg'
  if (name == 'patch')
    return 'img/patch.svg'
  if (name == 'perl')
    return 'img/perl.svg'
  if (name == 'python')
    return 'img/python.svg'
  if (name == 'refresh')
    return 'img/refresh.svg'
  if (name == 'robot')
    return 'img/robot.svg'
  if (name == 'rust')
    return 'img/rust.svg'
  if (name == 'save')
    return 'img/save.svg'
  if (name == 'save_edit')
    return 'img/save_edit.svg'
  if (name == 'search')
    return 'img/search.svg'
  if (name == 'sh')
    return 'img/sh.svg'
  if (name == 'stop')
    return 'img/stop.svg'
  if (name == 'tex')
    return 'img/tex.svg'
  if (name == 'text')
    return 'img/text.svg'
  if (name == 'trash')
    return 'img/trash.svg'
  if (name == 'tree')
    return 'img/tree.svg'
  if (name == 'x')
    return 'img/x.svg'
  if (name == 'zig')
    return 'img/zig.svg'

  if (name.startsWith('letter-'))
    return 'img/letter/' + name + '.svg'
  if (name == 'blank')
    return 'img/blank.svg'
  // The letter fallback is only a fallback while `img/letter/` holds the
  // letter: it ships a-z, and `letter-question.svg` for exactly this case. A
  // name starting with anything else answered a file that does not exist, so
  // the icon was the browser's missing-image indicator -- `Icon.mode('2048')`
  // is `letter-2` and `ext/2048/2048.mjs` makes a buffer in mode `2048`.
  if (name.length)
    return 'img/letter/letter-' +
           (/^[a-z]/i.test(name) ? name[0].toLowerCase() : 'question') + '.svg'
  return 'img/blank.svg'
}

export
function alt
(name) {
  return name
}

export
function mode
(key) {
  if (key) {
    if (key == 'c_cpp') return { name: 'c_cpp' }
    if (key == 'code') return { name: 'robot' }
    if (key == 'css') return { name: 'css' }
    if (key == 'csv') return { name: 'csv' }
    if (key == 'dockerfile') return { name: 'docker' }
    if (key == 'dir') return { name: 'dir' }
    if (key == 'elisp') return { name: 'elisp' }
    if (key == 'html') return { name: 'html' }
    if (key == 'javascript') return { name: 'javascript' }
    if (key == 'json') return { name: 'json' }
    if (key == 'latex') return { name: 'tex' }
    if (key == 'lisp') return { name: 'lisp' }
    if (key == 'markdown') return { name: 'markdown' }
    if (key == 'patch') return { name: 'patch' }
    if (key == 'plaintext') return { name: 'text' }
    if (key == 'properties files') return { name: 'config' }
    if (key == 'perl') return { name: 'perl' }
    if (key == 'python') return { name: 'python' }
    if (key == 'rust') return { name: 'rust' }
    if (key == 'sh') return { name: 'sh' }
    if (key == 'shell') return { name: 'shell' }
    if (key == 'tex') return { name: 'tex' }
    if (key == 'text') return { name: 'text' }
    if (key == 'zig') return { name: 'zig' }
    if (key.length)
      return { name: 'letter-' + (/^[a-z]/i.test(key) ? key.slice(0, 1) : 'question') }
  }
  return 0
}

export
function modePath
(name, blankForLetter) {
  let m

  m = mode(name)
  if (m) {
    if (blankForLetter && m.name.startsWith('letter-'))
      return 'img/blank.svg'
    return path(m.name)
  }
  return 'img/blank.svg'
}
