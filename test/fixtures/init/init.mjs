// The shape of a personal init: a command (taken back by the loader's owner),
// a place and a menu-style registration (taken back by `free`, which the
// registry knows nothing about). No key binding: `Em.on` needs the global map,
// and a test that initialised one would wipe every other test file's bindings.
import * as Cmd from '../../../js/cmd.mjs'
import * as Place from '../../../js/place.mjs'

export
function init
() {
  Cmd.add('init ext command', () => 0)
  Place.add('init-place', '/tmp/init-place')
  globalThis.__extInitDone = 1
}

export
function free
() {
  Place.remove('init-place')
  globalThis.__extInitFreed = 1
}
