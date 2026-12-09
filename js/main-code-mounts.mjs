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
  if (dir.at(-1) == '/')
    return dir.slice(0, -1)
  return dir
}

function labelFor
(home, src) {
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
// ones offered as checkboxes on the first prompt. An unticked extra is offered
// but starts off: it is only mounted when the user ticks it.
function extras
(home) {
  return [ { src: home + '/fresh/main' },
           { src: home + '/src/review' },
           { src: home + '/src/review2' },
           { src: home + '/src/bred' },
           { src: home + '/src/uoc' },
           { src: home + '/src/bin' },
           { src: home + '/src/conventions' },
           { src: home + '/sessions' },
           { src: home + '/4', unticked: 1 },
           { src: home + '/src/infra', unticked: 1 },
           { src: home + '/alts/main/openvas/plugins', ro: 1 },
           { src: home + '/alts/main/gvm/cert-data', ro: 1 },
           { src: home + '/alts/main/gvm/scap-data', ro: 1 },
           { src: home + '/alts/main/gvm/data-objects/gvmd/22.04', ro: 1 },
           { src: home + '/src/opencode', ro: 1 } ]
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
(workingDir, home, exists) {
  home = home || process.env.HOME
  exists = exists || fs.existsSync
  workingDir = normal(workingDir)
  return extras(home)
    .filter(m => exists(m.src))
    .filter(m => (m.src == workingDir) ? 0 : 1)
    .map(m => ({ path: m.src,
                 label: labelFor(home, m.src),
                 ro: m.ro || 0,
                 unticked: m.unticked || 0 }))
}

// The mounts a candidate list starts with are chosen in the renderer, which is
// where the grid is built: `Util.mountPaths` in ext/code/util.mjs states the
// rule (drop the unticked) and ui.mjs, code.mjs and sessions.mjs all call it.
// A copy lived here too, `defaultSelection`, and no production code called it;
// a second copy of a rule is a place for the two to drift, so it is gone and
// test/main-code-mounts.mjs counts the implementations.

function picked
(selected, m) {
  if (selected == null)
    return m.unticked ? 0 : 1
  return selected.includes(m.src)
}

// opencode's project references, so the agent is told which extra dirs it has.
// Names must avoid slashes, whitespace, backticks and commas.
export
function references
(selected, workingDir, home, exists) {
  let refs

  home = home || process.env.HOME
  exists = exists || fs.existsSync
  workingDir = normal(workingDir)
  refs = {}
  extras(home)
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
(workingDir, dataDir, authPath, selected, home, exists, worktreeDir) {
  let list

  home = home || process.env.HOME
  exists = exists || fs.existsSync
  workingDir = normal(workingDir)

  list = [ { src: workingDir } ]
  list.push(...extras(home)
    .filter(m => exists(m.src))
    .filter(m => (m.src == workingDir) ? 0 : 1)
    .filter(m => picked(selected, m)))
  list.push(...infra(home, dataDir, authPath, exists, worktreeDir, workingDir))
  return list.flatMap(m => [ '-v', argFor(m) ])
}
