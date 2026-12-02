
import * as OptUtil from './opt-util.mjs'

export
function buf
(buffer) {
  let opts, vals

  function set
  (name, val) {
    val = OptUtil.clean(name, val)
    vals[name] = val
    OptUtil.shared().onSetBufs[name]?.forEach(cb => cb(buffer, val, name))
    OptUtil.shared().onSetBufAlls.forEach(cb => cb(buffer, val, name))
  }

  function get
  (name) {
    return vals[name]
  }

  vals = []
  opts = { set, get }
  return opts
}
