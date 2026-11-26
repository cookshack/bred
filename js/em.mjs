import * as Mess from './mess.mjs'

let d

d = () => {}
//d = Mess.d

export
function make
(name, spec) {
  let key, ons // ebs?
  let otherwise

  function on
  (k, to) {
    ons[k] = { key: k, to }
  }

  function setOtherwise
  (to) {
    if (to)
      return otherwise = { to }
    return otherwise = 0
  }

  // doc/Em.md step 4: "If no match, try otherwise." The map that missed is the
  // innermost one lookup descended into, so its own otherwise is asked first and
  // a map above it only when it has none. That lets a submap that sets its own
  // override the map containing it, while a submap with no fallback still falls
  // outward (p143). `chain` holds the maps descended through, outermost first;
  // `to` is the innermost one.
  function missed
  (to, chain) {
    let i, nodes

    nodes = [ ...chain, to ]
    i = nodes.length - 1
    while (i >= 0) {
      if (nodes[ i ].otherwise)
        return { to: nodes[ i ].otherwise }
      i -= 1
    }
    return 0
  }

  function look
  (wes, // wrapped events
   cb) { // (to)
    let chain, to

    function look1
    (w) {
      let kb, descend // eb?

      descend = 1

      if (to.ons) {
      }
      else {
        Mess.warn('look1 found command before end')
        return 0
      }

      if (w.mouse) {
        d('look1  ' + w.name)
        kb = to.ons[w.name]
      }
      else {
        let k

        d('look1  ' + w.e.code + ' ' + w.e.key)

        k = w.e.key

        // Have to do it this way in case capslock is set as an extra ctrl
        // in the os. If so then on down of capslock the browser sends
        // keydown event as CapsLock instead of Control.
        if (w.e.ctrlKey) {
          d('look1  ctrlKey')
          kb = to.ons['Control']
          if (kb && kb.to && kb.to.ons) {
            d('look1  Control is a map')
            chain.push(to)
            to = kb.to
            // For control+space Chrome now sends: key=Unidentified, code=Space
            if (w.e.code == 'Space')
              k = ' '
          }
          else {
            if (kb && kb.to)
              Mess.warn('Control bound to cmd')
            descend = 0
          }
        }

        if (w.e.altKey && descend) {
          d('look1  altKey')
          kb = to.ons['Alt']
          if (kb && kb.to && kb.to.ons) {
            d('look1  Alt is a map')
            chain.push(to)
            to = kb.to
          }
          else {
            if (kb && kb.to)
              Mess.warn('Alt bound to cmd')
            descend = 0
          }
        }

        if (descend)
          kb = to.ons[k]
      }

      // doc/Em.md step 4: a modified key with no Control/Alt submap is a miss,
      // so it reaches otherwise like any other unbound key. The fallback comes
      // from the innermost map that has one.
      if (descend)
        kb = kb || missed(to, chain)
      else
        kb = missed(to, chain)

      if (kb) {
        if (kb.to) {
          d('look1  kb is a ' + (kb.to.ons ? 'map' : 'cmd'))
          if (kb.to.ons)
            chain.push(to)
          to = kb.to
          return 1
        }
        Mess.log('look1 ' + key + ': kb missing to')
      }

      return 0
    }

    chain = []
    to = { ons,
           get otherwise
           () {
             return otherwise ? otherwise.to : undefined
           } }
    d('look in ' + name)
    if (wes.every(look1))
      return cb(to)
    return cb()
  }

  ons = []
  key = name || ''
  if (spec && spec.length)
    key += (': ' + spec)
  else
    key += ':'

  return { key,
           name,
           spec,
           ons,
           //
           get otherwise
           () {
             if (otherwise)
               return otherwise.to
           },
           set otherwise
           (to) {
             return setOtherwise(to)
           },
           //
           look,
           on }
}
