import * as Win from './win.mjs'

export { make } from './menu.mjs'
export { item, line, menu0 } from './menu-common.mjs'

export
function add
(parent, spec) {
  Win.current().menu.add(parent, spec)
}
