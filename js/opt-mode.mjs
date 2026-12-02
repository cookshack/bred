
import * as OptUtil from './opt-util.mjs'

export
function mode
(/*m*/) {
  let opts, vals

  function set
  (name, val) {
    val = OptUtil.clean(name, val)
    vals[name] = val
    //shared().onSetBufs[name]?.forEach(cb => cb(buffer, val, name))
    //shared().onSetBufAlls.forEach(cb => cb(buffer, val, name))
  }

  function get
  (name) {
    return vals[name]
  }

  vals = []
  opts = { set, get }
  return opts
}
