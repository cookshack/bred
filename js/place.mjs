let places

export
function add
(name, path) {
  places.push({ name,
                path })
}

export
function remove
(name) {
  let i

  i = 0
  while (i < places.length) {
    if (places[ i ].name == name) {
      places.splice(i, 1)
      continue
    }
    i += 1
  }
}

export
function map
(cb) { // (place)
  return places.map(cb)
}

export
function init
() {
  places = []
}
