import { prepend } from './dom.mjs'

// The top bar's two panels are filled once, at start, by the extensions that
// own an icon: ext/assist, ext/calendar, ext/clock and ext/query import this
// module only for `start`. An `end` used to sit beside it, meant to append an
// icon after the built-in controls; nothing ever called it -- `git grep
// 'Panel\.end'` over js/, ext/, bin/ and test/ finds no caller -- so its only
// possible effect was three `Mess.log` lines on the ordinary start path. A
// surface nothing reaches is read as a live feature, so it is gone rather than
// kept for a caller that does not exist. test/panel.mjs pins the rule.
export
function start
(name, el) {
  let p

  p = globalThis.document.querySelector('#' + name)
  if (p)
    prepend(p, el)
}
