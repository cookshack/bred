let classCache

// A name may be several classes: `divCl('a b')` is one string, and both `add`
// and `remove` split it. `toggle` and `has` ask about the whole name, so they
// do too -- `classList.contains('a b')` is never true for a real DOM, and a
// multi-class remove that passed the string straight through threw
// InvalidCharacterError and removed nothing.
function names
(name) {
  let classes

  classCache = classCache || new Map()
  classes = classCache.get(name)
  if (classes)
    return classes
  classes = name.trim().split(' ').filter(s => s.length)
  classCache.set(name, classes)
  return classes
}

export
function has
(el, name) {
  if (el) {
    let cs

    cs = names(name)
    return (cs.length > 0) && cs.every(c => el.classList.contains(c))
  }
  return 0
}

export
function add
(el, name) {
  if (el && name) {
    if (name.indexOf(' ') == -1) {
      el.classList.add(name)
      return
    }

    el.classList.add.apply(el.classList, names(name))
  }
}

export
function remove
(el, name) {
  if (el && name) {
    if (name.indexOf(' ') == -1) {
      el.classList.remove(name)
      return
    }

    el.classList.remove.apply(el.classList, names(name))
  }
}

export
function toggle
(el, name) {
  if (has(el, name)) {
    remove(el, name)
    return 0
  }
  add(el, name)
  return 1
}

export
function hide
(el) {
  add(el, 'hidden')
}

export
function show
(el) {
  remove(el, 'hidden')
}

export
function retract
(el) {
  add(el, 'retracted')
}

export
function expand
(el) {
  remove(el, 'retracted')
}

export
function disable
(el) {
  if (el) {
    el.setAttribute('inert', 1)
    add(el, 'disabled')
    return
  }
  debugger
  throw new Error('missing el')
}

export
function enable
(el) {
  if (el) {
    el.removeAttribute('inert')
    remove(el, 'disabled')
    return
  }
  debugger
  throw new Error('missing el')
}
