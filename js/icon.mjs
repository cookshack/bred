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
  if (name.length)
    return 'img/letter/letter-' + name[0].toLowerCase() + '.svg'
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
    if (key.length) return { name: 'letter-' + key.slice(0, 1) }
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
