import fs from 'node:fs'

// The container's home directory. Deliberately identical to the host's, so
// that ~/src/... means the same thing inside and outside the container (see
// docker/opencode/Dockerfile).
export
function containerHome
() {
  return '/home/matt'
}

// Where the agent's credentials land inside the container. main-code.mjs
// denies reads of it, so both sides share this function.
export
function containerAuthPath
() {
  return containerHome() + '/.local/share/opencode/auth.json'
}

function normal
(dir) {
  while ((dir.length > 1) && (dir.at(-1) == '/'))
    dir = dir.slice(0, -1)
  return dir
}

function labelFor
(home, src) {
  if (src == home)
    return '~'
  if (src.startsWith(home + '/'))
    return '~' + src.slice(home.length)
  return src
}

function refName
(home, src) {
  let rel

  rel = src
  if (src.startsWith(home + '/'))
    rel = src.slice(home.length + 1)
  return rel.split('/').join('-')
}

function argFor
(m) {
  return m.src + ':' + (m.dest || m.src) + (m.ro ? ':ro' : '')
}

// Directories the agent can see beyond the buffer's own dir. These are the
// ones offered as checkboxes on the first prompt. `ro` mounts one read-only and
// `value` is the checkbox's starting state: 1 (the default) is mounted, 0 is
// offered and left for the user to tick. Personal repositories are not named
// here: the user lists them in the `code.mounts.extra` option, passed in as
// `added`.
function builtin
(home) {
  return [ { src: home + '/fresh/main' },
           { src: home + '/src/review' },
           { src: home + '/src/review2' },
           { src: home + '/src/bred' },
           { src: home + '/src/uoc' },
           { src: home + '/src/bin' },
           { src: home + '/src/conventions' },
           { src: home + '/sessions' },
           { src: home + '/alts/main/openvas/plugins', ro: 1 },
           { src: home + '/alts/main/gvm/cert-data', ro: 1 },
           { src: home + '/alts/main/gvm/scap-data', ro: 1 },
           { src: home + '/alts/main/gvm/data-objects/gvmd/22.04', ro: 1 },
           { src: home + '/src/opencode', ro: 1 } ]
}

// One user entry, normalised: a bare string is a path, `~/` is the home
// directory, a trailing slash goes, `value` defaults to 1 and `ro` to 0.
function entry
(spec, home) {
  let path, src, ro, value

  if (typeof spec == 'string')
    path = spec
  else if (spec && (typeof spec.path == 'string'))
    path = spec.path
  if (path == null)
    return 0
  if (path == '~')
    src = home
  else if (path.startsWith('~/'))
    src = home + path.slice(1)
  else
    src = path
  ro = (spec && spec.ro) ? 1 : 0
  value = (spec && (spec.value == null)) ? 1 : (spec.value ? 1 : 0)
  return { src: normal(src), ro, value }
}

// The builtin list followed by the user's `added` entries, minus any that
// repeat a path already present: the builtin row keeps its flags.
function extras
(home, added) {
  let seen, out

  out = []
  seen = new Set()
  builtin(home).forEach(m => {
                          let e

                          e = { src: normal(m.src),
                                ro: m.ro || 0,
                                value: (m.value == null) ? 1 : (m.value || 0) }
                          seen.add(e.src)
                          out.push(e)
                        })
  ;(added || []).forEach(m => {
                           let e

                           e = entry(m, home)
                           if (e && (seen.has(e.src) == 0)) {
                             seen.add(e.src)
                             out.push(e)
                           }
                         })
  return out
}

// Host-visible root for one container's agent worktrees. The container's home
// is the host's home, so the same absolute path is browsable on both sides:
// the user can watch agent edits live at ~/worktrees/<slug>.
export
function worktreeRoot
(home, slug) {
  return normal(home) + '/worktrees/' + slug
}

// Always mounted, never offered as a choice.
function infra
(home, dataDir, authPath, exists, worktreeDir, workingDir) {
  let list, configFile

  list = [ { src: home + '/.gitignore', dest: containerHome() + '/.gitignore', ro: 1 },
           { src: dataDir, dest: containerHome() + '/.local/share/opencode' },
           { src: authPath, dest: containerAuthPath(), ro: 1 } ]
  if (worktreeDir)
    list.push({ src: worktreeDir })
  configFile = home + '/.config/opencode/opencode.json'
  if (exists(configFile))
    list.push({ src: configFile, dest: containerHome() + '/.config/opencode/opencode.json', ro: 1 })
  // Agent definitions come from the repo, not the image: the working dir's
  // agents/ is mounted at opencode's global agent path, so an edit there is
  // live in every session and a repo opts in simply by adding the directory.
  if (workingDir && exists(workingDir + '/agents'))
    list.push({ src: workingDir + '/agents', dest: containerHome() + '/.config/opencode/agent', ro: 1 })
  return list
}

export
function candidateList
(workingDir, home, exists, added) {
  home = home || process.env.HOME
  exists = exists || fs.existsSync
  workingDir = normal(workingDir)
  return extras(home, added)
    .filter(m => exists(m.src))
    .filter(m => (m.src == workingDir) ? 0 : 1)
    .map(m => ({ path: m.src,
                 label: labelFor(home, m.src),
                 ro: m.ro,
                 value: m.value }))
}

// The mounts a candidate list starts with are chosen in the renderer, which is
// where the grid is built: `Util.mountPaths` in ext/code/util.mjs states the
// rule (keep the candidates whose start value is 1) and ui.mjs, code.mjs and
// sessions.mjs all call it. A copy lived here too, `defaultSelection`, and no
// production code called it; a second copy of a rule is a place for the two to
// drift, so it is gone and test/main-code-mounts.mjs counts the implementations.

function picked
(selected, m) {
  if (selected == null)
    return m.value
  return selected.includes(m.src)
}

// opencode's project references, so the agent is told which extra dirs it has.
// Names must avoid slashes, whitespace, backticks and commas.
export
function references
(selected, workingDir, home, exists, added) {
  let refs

  home = home || process.env.HOME
  exists = exists || fs.existsSync
  workingDir = normal(workingDir)
  refs = {}
  extras(home, added)
    .filter(m => exists(m.src))
    .filter(m => (m.src == workingDir) ? 0 : 1)
    .filter(m => picked(selected, m))
    .forEach(m => {
               refs[refName(home, m.src)] = { path: m.src,
                                              description: m.ro
                                                ? 'Read-only directory mounted into the agent container for this session.'
                                                : 'Writable directory mounted into the agent container for this session.' }
             })
  return refs
}

// selected == null means all extras, as before this was configurable.
// worktreeDir is the per-container root that holds this session's worktrees;
// the caller creates it on the host before starting the container.
export
function argList
(workingDir, dataDir, authPath, selected, home, exists, worktreeDir, added) {
  let list

  home = home || process.env.HOME
  exists = exists || fs.existsSync
  workingDir = normal(workingDir)

  list = [ { src: workingDir } ]
  list.push(...extras(home, added)
    .filter(m => exists(m.src))
    .filter(m => (m.src == workingDir) ? 0 : 1)
    .filter(m => picked(selected, m)))
  list.push(...infra(home, dataDir, authPath, exists, worktreeDir, workingDir))
  return list.flatMap(m => [ '-v', argFor(m) ])
}
