// The names Bred injects into the wrapper around your init.js.  Keep in sync
// with the wrapper built in js/main.mjs; the linter uses them as globals so
// init.js is not reported as full of undefined variables.
//
// Both halves are checks: `call()` reads each name off `window.bred`, which
// js/bred.mjs fills from one literal, and `globals()` declares the same names to
// the linter. A name in this list that the literal lacks is bound to `undefined`
// in every init.js while the linter still accepts a reference to it, so a stale
// entry hides a broken contract rather than reporting one. `C` was that entry --
// it was in the list from the first commit and never on `window.bred` at all --
// and test/common-init-args.mjs now holds the list against the literal.

export let args

args = [ 'Cmd', 'Dom', 'Ed', 'Em', 'Hist', 'Loc', 'Opt', 'Pane', 'Mess', 'Mode', 'Dir', 'Place', 'Win' ]

export
function params
() {
  return args.join(',')
}

export
function call
() {
  return args.map(a => 'window.bred.' + a).join(',')
}

export
function globals
() {
  return Object.fromEntries(args.map(a => [ a, 'readonly' ]))
}
