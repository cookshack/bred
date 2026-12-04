import * as Wode from './wode.mjs'

export
function make
(view, from, to) {
  let r

  // A range names the stretch between two points, and which end was given first
  // does not change the stretch. `order()` used to be called only by the `text`
  // getter and by `remove()`, so those two read an ordered pair while `start`,
  // `end`, `startBep`, `endBep` and `contains` read the raw arguments -- and
  // reading `.text` silently swapped the ends under the other reads, so one
  // range answered two different questions depending on the order it was asked.
  // `makeSearcher` (js/wode-complete.mjs) asks `opts.range.contains(range.start)`
  // on a range built by `fromPoints`, and a reversed one answered false for a
  // position it held. Normalise once, at construction, so a fresh range is
  // ordered whatever it is asked. The setters stay raw: a caller that adjusts an
  // end mid-computation (js/wode.mjs `flushTrailing`, ext/query/query.mjs)
  // assigns both ends in its own order and must not have each one swap the pair.
  function order
  () {
    if (from > to) {
      let tmp

      tmp = to
      to = from
      from = tmp
    }
    return r
  }

  r = { get from
        () {
          return from
        },
        get to
        () {
          return to
        },
        get text
        () {
          return view.ed.state.sliceDoc(from, to)
        },
        get empty
        () {
          return from == to
        },
        get start
        () {
          return Wode.bepToPos(view, from)
        },
        get end
        () {
          return Wode.bepToPos(view, to)
        },
        get startBep
        () {
          return from
        },
        get endBep
        () {
          return to
        },
        //
        set from
        (val) {
          return from = val
        },
        set to
        (val) {
          return to = val
        },
        //
        order,
        contains
        (pos) {
          let bep

          bep = Wode.posToBep(view, pos)
          return (from <= bep) && (to >= bep)
        },
        remove
        () {
          order()
          view?.ed?.dispatch({ changes: { from, to, insert: '' } })
        } }

  order()

  return r
}

export
function fromPoints
(view, pos1, pos2) {
  return make(view, Wode.posToBep(view, pos1), Wode.posToBep(view, pos2))
}
