// Native Wayland does not let applications position their own windows. XWayland
// does, so allow opting into it for saved window bounds. See
// doc/WindowBounds.md for the current XWayland issue and how to retest it.
export
function ozonePlatform
(env) {
  if ((env.BRED_XWAYLAND == '1')
      && (env.XDG_SESSION_TYPE == 'wayland')
      && env.DISPLAY)
    return 'x11'
  return 0
}

// The session type, from the variable or the socket name. '' when neither
// says, so a caller can print its own 'unknown'.
function sessionType
(env) {
  if (env.XDG_SESSION_TYPE)
    return env.XDG_SESSION_TYPE
  return env.WAYLAND_DISPLAY ? 'wayland' : ''
}

// Whether the running backend is native Wayland, ie not X11 and not XWayland.
// The primary selection write has to know: see cmdClipSelect in js/main.mjs.
export
function wayland
(env, ozone) {
  if (ozone == 'x11')
    return 0
  if (ozone == 'wayland')
    return 1
  return (sessionType(env) == 'wayland') ? 1 : 0
}

// What the session and ozone backend are, for the about table. A Wayland
// session driven through the x11 ozone backend is XWayland.
export
function display
(env, ozone) {
  let session, backend

  session = sessionType(env) || 'unknown'
  ozone = ozone || 'auto'
  if (ozone == 'x11')
    backend = (session == 'wayland') ? 'XWayland' : 'X11'
  else if (ozone == 'wayland')
    backend = 'Wayland'
  else
    backend = (session == 'wayland') ? 'Wayland' : 'X11'
  return backend + ' (session: ' + session + ', ozone: ' + ozone + ')'
}
