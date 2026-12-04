import { equal } from 'node:assert/strict'
import * as Roff from '../js/man-roff.mjs'
import * as ManParse from '../js/man-parse.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function failNames
(scan) {
  return scan.fails.map(item => item.kind + ' ' + item.name)
}

function unresolvedNames
(scan) {
  return scan.unresolved.map(item => item.kind + ' ' + item.name)
}

tests = {}

test('scan', 'plain man page renders',
     () => {
       let scan

       scan = Roff.scan('.TH LS 1\n.SH NAME\nls \\- list files\n.PP\nMore text.\n')
       equal(scan.ok, 1)
       equal(scan.kind, 'man')
       equal(scan.fails.length, 0)
     })

test('scan', 'mdoc page is detected',
     () => {
       let scan

       scan = Roff.scan('.Dd January 1, 2024\n.Dt LS 1\n.Os\n.Sh NAME\n.Nm ls\n.Nd list files\n')
       equal(scan.kind, 'mdoc')
     })

test('scan', 'unknown macro fails with its line',
     () => {
       let scan

       scan = Roff.scan('.TH LS 1\n.SH NAME\n.wibble argument\n')
       equal(scan.ok, 0)
       equal(scan.fails.length, 1)
       equal(scan.fails[0].name, 'wibble')
       equal(scan.fails[0].cls, 'unknown')
       equal(scan.fails[0].line, 3)
     })

test('scan', 'macro defined in the page renders',
     () => {
       let scan

       scan = Roff.scan('.TH LS 1\n.de bP\n.IP \\(bu 4\n..\n.SH NAME\n.bP one\n.bP two\n')
       equal(scan.ok, 1)
     })

test('scan', 'defined macro used before its definition is unknown',
     () => {
       let scan

       scan = Roff.scan('.TH LS 1\n.bP one\n.de bP\n.IP \\(bu\n..\n')
       equal(scan.ok, 0)
       equal(failNames(scan).join(','), 'macro bP')
     })

test('scan', 'comment lines are ignored',
     () => {
       let scan

       scan = Roff.scan('.TH LS 1\n.\\" .wibble \\q \\!\n.SH NAME\n')
       equal(scan.ok, 1)
       equal(scan.counts.macros['wibble'], undefined)
     })

test('scan', 'mid-line comment is ignored',
     () => {
       let scan

       scan = Roff.scan('.TH LS 1\n.SH NAME\nsmooth \\- text \\" \\! \\q\n')
       equal(scan.ok, 1)
     })

test('scan', 'ignore block content is skipped',
     () => {
       let scan

       scan = Roff.scan('.TH LS 1\n.ig\n. manual comments \\q\n..\n.SH NAME\n')
       equal(scan.ok, 1)
       equal(scan.counts.macros.manual, undefined)
     })

test('scan', 'nested control characters after leading spaces still work',
     () => {
       let scan

       scan = Roff.scan('.TH LS 1\n.ie \\n(.g .ds Aq \\(aq\n.SH NAME\n\\*(Aqquoted\\*(Aq\n')
       equal(scan.ok, 1)
     })

test('scan', 'legacy no-break line with a dot name is ignored',
     () => {
       let scan

       scan = Roff.scan(".TH LS 1\n'.ft R\n.SH NAME\n")
       equal(scan.ok, 1)
     })

test('scan', 'brace suffixes on requests are stripped',
     () => {
       let scan

       scan = Roff.scan('.TH LS 1\n.if n \\{\\\n.br\\}\n.SH NAME\n')
       equal(scan.ok, 1)
     })

test('scan', 'tbl is supported',
     () => {
       let scan

       scan = Roff.scan('.TH LS 1\n.SH NAME\n.TS\ntab(;);\nl l.\na;b\n.TE\n')
       equal(scan.ok, 1)
     })

// `.mso` loads a package. The interpreter implements what www.tmac and
// an-ext.tmac provide (URL/MTO/LINKSTYLE, MT/ME, UR/UE), so loading either
// draws nothing; any other package is refused. The inventory has to make the
// same distinction, or bin/man-audit refuses pages the viewer renders (mh7).
test('scan', 'mso of a package the interpreter implements is tolerated',
     () => {
       let scan

       scan = Roff.scan('.TH LS 1\n.mso www.tmac\n.SH NAME\n')
       equal(scan.ok, 1)
       equal(scan.tolerated[0].name, 'mso')
       equal(scan.tolerated[0].cls, 'ignore')
       equal(Roff.scan('.TH LS 1\n.mso an-ext.tmac\n.SH NAME\n').ok, 1)
     })

test('scan', 'mso of another package is unsupported',
     () => {
       let scan, text

       text = '.TH LS 1\n.mso pic.tmac\n.SH NAME\n'
       scan = Roff.scan(text)
       equal(scan.ok, 0)
       equal(scan.fails[0].name, 'mso')
       equal(scan.fails[0].cls, 'unsupported')
       equal(ManParse.parse(text).ok, 0)
     })

// pc/cp (page character and compatibility mode), AT, LINKSTYLE and URL/MTO are
// all presentation-only requests the interpreter accepts, so the inventory must
// tolerate them too. Each is spelled the way an installed page spells it.
test('scan', 'presentation-only requests the interpreter accepts are tolerated',
     () => {
       let requests, i

       requests = [ '.pc ""', '.cp 1', '.AT 3', '.LINKSTYLE blue R <>', '.URL https://example.com', '.MTO a@b.c' ]
       for (i = 0; i < requests.length; i++) {
         let text, scan, parsed

         text = '.TH T 1\n.SH A\n' + requests[i] + '\ntext\n'
         scan = Roff.scan(text)
         parsed = ManParse.parse(text)
         equal(scan.ok, parsed.ok, requests[i])
         equal(scan.ok, 1, requests[i])
       }
     })

test('scan', 'known escapes render',
     () => {
       let scan

       scan = Roff.scan('.TH LS 1\n.SH NAME\n\\fBls\\fR \\- see \\(em and \\[alpha]\n')
       equal(scan.ok, 1)
     })

test('scan', 'metric escape is tolerated, not failed',
     () => {
       let scan

       scan = Roff.scan('.TH LS 1\n.SH NAME\na\\h\'-1p\'b\n')
       equal(scan.ok, 1)
       equal(scan.tolerated[0].name, 'h')
       equal(scan.tolerated[0].cls, 'metric')
     })

test('scan', 'unsupported escape fails',
     () => {
       let scan

       scan = Roff.scan('.TH LS 1\n.SH NAME\na\\!b\n')
       equal(scan.ok, 0)
       equal(failNames(scan).join(','), 'escape !')
     })

test('scan', 'unknown escape fails',
     () => {
       let scan

       scan = Roff.scan('.TH LS 1\n.SH NAME\na\\Zb\n')
       equal(scan.ok, 0)
       equal(failNames(scan).join(','), 'escape Z')
     })

// groff defines no escape for these printable characters: it warns "escape
// character ignored before 'Q'" and prints the letter as ordinary text, so
// `a \Q b` is `a Q b` and the page renders (p102). The inventory must tolerate
// them, or it refuses pages the interpreter accepts.
test('scan', 'an escape groff ignores is tolerated, not failed',
     () => {
       let scan

       scan = Roff.scan('.TH LS 1\n.SH NAME\na \\Q b\n')
       equal(scan.ok, 1)
       equal(scan.tolerated[0].name, 'Q')
       equal(scan.tolerated[0].cls, 'ignore')
     })

test('inventory', 'escapes groff ignores are classified ignore',
     () => {
       let ignored, i

       ignored = '123456789;<=>@GIJKPQTUWijqy'
       equal(ignored.length, 27)
       for (i = 0; i < ignored.length; i++)
         equal(Roff.escapeClass(ignored[i]), 'ignore')
     })

// The two halves from doc/Man.md's policy line: the static inventory must
// predict the interpreter for every printable character, not just the ones
// installed pages use today. Escapes that take an argument are spelled with a
// well-formed one, so the comparison is about classification rather than a
// truncated argument.
//
// `\o` is in that set because of p149: it overstrikes its argument, and only a
// one-glyph argument has a text model, so the interpreter refuses the longer
// ones. Spelled bare it is followed by " b", whose first space is an empty
// argument -- refused as an overstrike, not as an unknown escape. groff agrees
// the page renders (`a \o b` prints `a b`), but the comparison here is between
// the inventory and the interpreter, and a form the interpreter refuses has to
// be refused by the inventory too. `\N'65'` is A, a single glyph, so the same
// rule keeps it spellable.
test('scan', 'the inventory and the interpreter agree for every printable character',
     () => {
       let spelled, c

       spelled = { '(': '\\(aq', '[': '\\[aq]', f: '\\fB', N: "\\N'65'", o: "\\o'x'" }
       for (c = 32; c < 127; c++) {
         let ch, text, scan

         ch = String.fromCharCode(c)
         text = '.TH T 1\n.SH A\na ' + (spelled[ch] || ('\\' + ch)) + ' b\n'
         scan = Roff.scan(text)
         equal(scan.ok, ManParse.parse(text).ok, 'escape \\' + ch)
       }
     })

test('scan', 'a dropped backslash keeps the character',
     () => {
       let scan

       scan = Roff.scan('.TH LS 1\n.SH NAME\nfile \\] a\n')
       equal(scan.ok, 1)
     })

test('scan', 'non-ascii after a backslash is literal',
     () => {
       let scan

       scan = Roff.scan('.TH LS 1\n.SH NAME\n\\能\n')
       equal(scan.ok, 1)
     })

test('scan', 'undefined string is unresolved',
     () => {
       let scan

       scan = Roff.scan('.TH LS 1\n.SH NAME\n\\*[NOPE]\n')
       equal(scan.ok, 0)
       equal(unresolvedNames(scan).join(','), 'string NOPE')
     })

test('scan', 'unknown register is unresolved',
     () => {
       let scan

       scan = Roff.scan('.TH LS 1\n.SH NAME\n\\n[nope]\n')
       equal(scan.ok, 0)
       equal(unresolvedNames(scan).join(','), 'register nope')
     })

test('scan', 'groff registers and strings are predefined',
     () => {
       let scan

       scan = Roff.scan('.TH LS 1\n.if \\n(.g .ds Aq \\(aq\n.SH NAME\n\\*(.T\n')
       equal(scan.ok, 1)
     })

test('scan', 'auto-increment register name skips the sign',
     () => {
       let scan

       scan = Roff.scan('.TH LS 1\n.SH NAME\n\\n+X\n')
       equal(scan.unresolved[0].name, 'X')
     })

test('scan', 'a page that is only an include is detected',
     () => {
       let scan

       scan = Roff.scan('.so man1/systemd.1\n')
       equal(scan.kind, 'include')
       equal(scan.include, 'man1/systemd.1')
     })

test('scan', 'include with a body is a normal page',
     () => {
       let scan

       scan = Roff.scan('.TH LS 1\n.so man1/other.1\n.SH NAME\n')
       equal(scan.kind, 'man')
     })

test('scan', 'an ig block before the prologue does not pick the dialect',
     () => {
       equal(Roff.scan('.ig\n.Dd t\n..\n.TH T 1\n').kind, 'man')
       equal(Roff.scan('.ig END\n.Dd t\n.END\n.TH T 1\n').kind, 'man')
     })

test('scan', 'an unterminated name escape does not fail the page',
     () => {
       equal(Roff.scan('.TH T 1\n.SH A\nx \\*[name\n').ok, 1)
     })

test('scan', 'a page with no prologue is a man page',
     () => {
       equal(Roff.scan('just some text\n').kind, 'man')
     })

test('scan', 'a block marker is counted, not classified',
     () => {
       let scan

       scan = Roff.scan('.TH T 1\n.\\{\n')
       equal(scan.ok, 1)
       equal(scan.counts.macros['\\{'], 1)
     })

test('inventory', 'the macro class is exposed',
     () => {
       equal(Roff.macroClass('TH'), 'render')
       equal(Roff.macroClass('nope'), undefined)
     })

// A table keyed by a name taken from the page has to keep the page's names
// apart from Object.prototype: `\*[constructor]` is a string the page did not
// define, exactly like `\*[NOPE]`. js/man-parse.mjs builds its tables the same
// way for this reason (mh8); the audit's tables are the same kind of table, and
// an inherited name there is worse than a wrong glyph, because bin/man-audit
// then counts a page as renderable that the viewer refuses.
test('scan', 'a string named after an Object.prototype property is unresolved',
     () => {
       let scan

       scan = Roff.scan('.TH LS 1\n.SH NAME\n\\*[constructor]\n')
       equal(scan.ok, 0)
       equal(unresolvedNames(scan).join(','), 'string constructor')
     })

test('scan', 'a register named after an Object.prototype property is unresolved',
     () => {
       let scan

       scan = Roff.scan('.TH LS 1\n.SH NAME\n\\n[toString]\n')
       equal(scan.ok, 0)
       equal(unresolvedNames(scan).join(','), 'register toString')
     })

test('scan', 'a page that defines such a name still resolves it',
     () => {
       equal(Roff.scan('.TH LS 1\n.ds constructor OK\n.SH NAME\n\\*[constructor]\n').ok, 1)
       equal(Roff.scan('.TH LS 1\n.nr constructor 7\n.SH NAME\n\\n[constructor]\n').ok, 1)
     })

test('inventory', 'an inherited name is not a macro class',
     () => {
       equal(Roff.macroClass('constructor'), undefined)
       equal(Roff.macroClass('toString'), undefined)
     })

test('inventory', 'an inherited name is not an escape class',
     () => {
       equal(Roff.escapeClass('nope'), 0)
       equal(Roff.escapeClass('constructor'), 0)
     })

// The audit is the predictor for the viewer, so the two have to agree on the
// same page. They disagreed here: the parser refused it and the scan did not.
test('scan', 'the scan and the parser agree on an inherited name',
     () => {
       let page

       page = '.TH LS 1\n.SH NAME\ntext \\*[constructor] here\n'
       equal(Roff.scan(page).ok, 0)
       equal(ManParse.parse(page).ok, 0)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
