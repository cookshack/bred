import { d } from './main-log.mjs'
import { errMsg } from './main-err.mjs'
import Fs from 'node:fs/promises'

export
let _internals

// A chmod mode, in coreutils' own grammar:
//
//   clause   := [ugoa]* opgroup+
//   opgroup  := [-+=] ( [rwxXst]* | [ugo] )
//   mode     := clause [, clause]*
//
// The parts that are easy to get silently wrong, and that this file pins
// against coreutils itself rather than against a comment:
//
//   - a clause with no `who` applies to all three classes AND is masked by the
//     umask; an explicit `u`, `g`, `o` or `a` is not masked. So `chmod +x` on a
//     644 file is 755 under umask 022 and 744 under umask 077, while `chmod a+x`
//     is 755 under both.
//   - the who is per comma clause, but a clause may carry several operator
//     groups, which is what `u+r-w` and `u=g+o` are.
//   - `=` sets a class absolutely rather than adding to it, and clears that
//     class's set-id bit (the sticky bit for `o`). A directory keeps its
//     set-user-ID and set-group-ID bits, which is coreutils' documented choice.
//   - `X` is execute only where the file is a directory or someone already has
//     execute, and it is evaluated against the mode as the earlier groups have
//     left it, so `u+x,go+X` grants go execute too.
//   - `s` sets the set-user-ID bit for `u` and set-group-ID for `g`; `t` sets
//     the sticky bit for `o`. Neither does anything for a class it does not
//     name, so `o+s` and `u+t` are legitimate no-ops.
//   - the right-hand `[ugo]` form copies a class value, so `g=u` means "make
//     group look like user" and `-u` means "take away everything user has, from
//     every class".
//
// The row this fixes (ch26) is the two ends of that: a bare `who` parsed to
// mode 0, so `+x` was a silent no-op, and `=` threw, which made one of the
// three operators unreachable from the UI.

let CLASS_MASK, CLASS_SHIFT, SPECIAL_BIT

CLASS_MASK = { u: 0o700, g: 0o070, o: 0o007 }
CLASS_SHIFT = { u: 6, g: 3, o: 0 }

// The set-id bit `s` sets for a class, and the bit `t` sets.
SPECIAL_BIT = { u: 0o4000, g: 0o2000, t: 0o1000 }

function fail
(spec, pos, why) {
  throw new Error('Error in mode ' + JSON.stringify(spec) +
                  (pos == undefined ? '' : ' at ' + pos) + ': ' + why)
}

// Permission letters to a class-relative value (rwx -> 7), stopping at `,` or a
// sign that starts the next group. `ctx` carries what letters cannot know:
// whether this is a directory, and the mode as the groups so far have left it,
// which is what `X` tests. `s` and `t` are recorded on ctx rather than in the
// value because they are not class-relative. Returns the value; the end offset
// is left on ctx.pos.
function parseModePerm
(string, pos, ctx) {
  let value, i

  ctx = ctx || { mode: 0, isDir: 0 }
  value = 0
  for (i = pos; i < string.length; i++) {
    let ch

    ch = string[ i ]
    if ((ch == ',') || (ch == '+') || (ch == '-') || (ch == '='))
      break
    if (ch == 'r')
      value |= 0o4
    else if (ch == 'w')
      value |= 0o2
    else if (ch == 'x')
      value |= 0o1
    else if (ch == 'X')
      value |= (ctx.isDir || (ctx.mode & 0o111)) ? 0o1 : 0
    else if (ch == 's' || ch == 't')
      ctx.specials = ctx.specials + ch
    else
      fail(string, i, 'not a permission (' + ch + ')')
  }
  ctx.pos = i
  return value
}

// The classes a clause names, and whether it named any. `omit` is the whole
// reason the umask applies, so it travels with the answer.
function parseWho
(spec, pos) {
  let who, i

  who = { u: 0, g: 0, o: 0, omit: 1 }
  for (i = pos; i < spec.length; i++) {
    let ch

    ch = spec[ i ]
    if (ch == 'u' || ch == 'g' || ch == 'o') {
      who[ ch ] = 1
      who.omit = 0
    }
    else if (ch == 'a') {
      who.u = who.g = who.o = 1
      who.omit = 0
    }
    else
      break
  }
  if (who.omit)
    who.u = who.g = who.o = 1
  return { who, pos: i }
}

// The set-id bits this group's `s`/`t` add, honouring the classes it names.
function specialBits
(who, ctx) {
  let bits

  bits = 0
  if (ctx.specials.includes('s')) {
    if (who.u)
      bits |= SPECIAL_BIT.u
    if (who.g)
      bits |= SPECIAL_BIT.g
  }
  if (ctx.specials.includes('t') && who.o)
    bits |= SPECIAL_BIT.t
  return bits
}

// The set-id bits a `=` clears. A directory keeps set-user-ID and set-group-ID
// (coreutils' documented behaviour); its sticky bit still goes with `o`.
function clearSpecials
(who, ctx) {
  let bits

  bits = 0
  if (who.u && (ctx.isDir == 0))
    bits |= SPECIAL_BIT.u
  if (who.g && (ctx.isDir == 0))
    bits |= SPECIAL_BIT.g
  if (who.o)
    bits |= SPECIAL_BIT.t
  return bits
}

function classBits
(who, value) {
  return (who.u ? value << CLASS_SHIFT.u : 0) |
         (who.g ? value << CLASS_SHIFT.g : 0) |
         (who.o ? value << CLASS_SHIFT.o : 0)
}

function classMask
(who) {
  return (who.u ? CLASS_MASK.u : 0) |
         (who.g ? CLASS_MASK.g : 0) |
         (who.o ? CLASS_MASK.o : 0)
}

// One operator group: `[=+-]` then letters, or `[ugo]` to copy that class.
function updateGroup
(mode, spec, pos, ctx, who) {
  let op, value, bits, ch, next

  op = spec[ pos ]
  if ((op == '+') || (op == '-') || (op == '=')) {
    // a real operator
  }
  else
    fail(spec, pos, op == undefined ? 'a who with no operator' : 'not an operator (' + op + ')')
  pos += 1

  ctx.mode = mode
  ctx.specials = ''
  ch = spec[ pos ]
  next = spec[ pos + 1 ]
  if ((ch == 'u' || ch == 'g' || ch == 'o') &&
      ((next == undefined) || (next == ',') || (next == '+') || (next == '-') || (next == '='))) {
    // `g=u`: copy that class's current value.
    value = (mode & CLASS_MASK[ ch ]) >> CLASS_SHIFT[ ch ]
    pos += 1
  }
  else {
    value = parseModePerm(spec, pos, ctx)
    pos = ctx.pos
  }

  bits = classBits(who, value)
  if (who.omit)
    bits &= ~ctx.umask

  if (op == '+')
    mode = (mode | bits) | specialBits(who, ctx)
  else if (op == '-')
    mode = (mode & ~bits) & ~specialBits(who, ctx)
  else
    // `=`: clear each selected class, then set what the clause names.
    mode = (mode & ~classMask(who) & ~clearSpecials(who, ctx)) | bits | specialBits(who, ctx)

  return { mode, pos }
}

// Return the mode that $spec makes of $mode. $opts.umask is the mask applied to
// a group with no `who`; $opts.isDir says whether the target is a directory,
// which changes `=`, `s`, `t` and `X`.
export
function update
(mode, spec, opts) {
  let pos, ctx

  opts = opts || {}
  ctx = { umask: opts.umask ?? 0o022,
          isDir: opts.isDir ? 1 : 0,
          mode: 0,
          specials: '',
          pos: 0 }
  if (((typeof spec == 'string') == 0) || (spec.length == 0))
    fail(spec, undefined, 'an empty mode')

  mode = mode & 0o7777
  pos = 0
  for (;;) {
    let parsed, groups

    parsed = parseWho(spec, pos)
    pos = parsed.pos
    groups = 0
    // A clause is a who followed by one or more operator groups.
    while ((pos < spec.length) && ((spec[ pos ] == ',') == 0)) {
      let res

      res = updateGroup(mode, spec, pos, ctx, parsed.who)
      mode = res.mode
      pos = res.pos
      groups += 1
    }
    if (groups == 0)
      fail(spec, pos, 'a who with no operator')
    if (pos >= spec.length)
      break
    pos += 1 // the ','
    if (pos >= spec.length)
      fail(spec, pos - 1, 'a trailing separator')
  }
  return mode & 0o7777
}

export
async function onChmod
(e, ch, onArgs) {
  let str, stat, mode, path

  // args
  //
  // chmod a+x tmp/x

  str = onArgs[0]
  path = onArgs[1]

  // check path

  if (path.startsWith('/')) {
    // ok
  }
  else {
    e.sender.send(ch, errMsg('Path must be absolute'))
    return
  }

  // get current mode

  stat = await Fs.stat(path)

  // make updated mode
  //
  // Parse before the chmod: a mode this file cannot read must not be half
  // applied, and it must not reach the file system at all.

  mode = update(stat.mode, str, { umask: process.umask(), isDir: stat.isDirectory() })
  0 && d('mode: ' + mode)

  // set mode

  await Fs.chmod(path, mode)
  e.sender.send(ch, {})
}

_internals = { parseModePerm, update }
