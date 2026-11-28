import Fs from 'node:fs'

// The timezone the container should run in, so `date` and everything built on
// it (git commit stamps, Node's Date, the agent's own clock) agree with the
// host. A container inherits the image's /etc/localtime, which is Etc/UTC for
// the base node image, so without this the container is always UTC.
//
// TZ wins when the host has it set: that is how you run one session in another
// zone without changing anything permanent. Otherwise the host's own zone is
// read from /etc/localtime, which is a symlink into the zone database, with
// /etc/timezone as the fallback for a system that copies the file instead.
// Returns '' when the zone cannot be determined, so callers pass no TZ rather
// than an empty one.
export
function resolveTz
(env) {
  let tz

  env = env || process.env

  tz = (env.TZ || '').trim()
  if (tz.length)
    return tz

  if (fromLink().length)
    return fromLink()

  return fromFile()
}

// /etc/localtime is normally a symlink into the zone database, eg
// /usr/share/zoneinfo/Africa/Johannesburg.
function fromLink
() {
  let mark, target

  mark = '/zoneinfo/'
  try {
    target = Fs.readlinkSync('/etc/localtime')
  }
  catch {
    return ''
  }
  if (target.includes(mark))
    return target.slice(target.indexOf(mark) + mark.length)
  return ''
}

// A system that copies the zone file instead of linking it names the zone here.
function fromFile
() {
  let name

  try {
    name = Fs.readFileSync('/etc/timezone', 'utf8').trim()
  }
  catch {
    return ''
  }
  return name
}
