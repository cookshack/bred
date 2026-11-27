// Special character names used by roff escapes: \(xx and \[name].
//
// A name that is not here fails the page, so this table is a closed set. It
// covers every name in the installed Debian corpus plus common neighbours;
// bin/man-audit reports anything missing.

let chars, accents, symbols, greek

accents = { "'a": 'á',
            "'c": 'ć',
            "'e": 'é',
            "'i": 'í',
            "'o": 'ó',
            "'u": 'ú',
            "'A": 'Á',
            "'C": 'Ć',
            "'E": 'É',
            "'I": 'Í',
            "'O": 'Ó',
            "'U": 'Ú',
            '`a': 'à',
            '`e': 'è',
            '`i': 'ì',
            '`o': 'ò',
            '`u': 'ù',
            '`A': 'À',
            '`E': 'È',
            '`I': 'Ì',
            '`O': 'Ò',
            '`U': 'Ù',
            ':a': 'ä',
            ':e': 'ë',
            ':i': 'ï',
            ':o': 'ö',
            ':u': 'ü',
            ':A': 'Ä',
            ':E': 'Ë',
            ':I': 'Ï',
            ':O': 'Ö',
            ':U': 'Ü',
            '~a': 'ã',
            '~n': 'ñ',
            '~o': 'õ',
            '~A': 'Ã',
            '~N': 'Ñ',
            '~O': 'Õ',
            ',c': 'ç',
            ',C': 'Ç',
            '^a': 'â',
            '^e': 'ê',
            '^i': 'î',
            '^o': 'ô',
            '^u': 'û',
            '^A': 'Â',
            '^E': 'Ê',
            '^I': 'Î',
            '^O': 'Ô',
            '^U': 'Û',
            'oa': 'å',
            'oA': 'Å',
            '/l': 'ł',
            '/L': 'Ł',
            '/o': 'ø',
            '/O': 'Ø',
            'ae': 'æ',
            'AE': 'Æ',
            'oe': 'œ',
            'OE': 'Œ',
            'ss': 'ß',
            'aa': '´',
            'ga': '`' }

symbols = { 'aq': "'",
            'dq': '"',
            'lq': '“',
            'rq': '”',
            'oq': '‘',
            'cq': '’',
            'Bq': '„',
            'bq': '‚',
            'bu': '•',
            'ba': '|',
            'sc': '§',
            '**': '∗',
            'em': '—',
            'en': '–',
            'hy': '\u2010', // typographic hyphen; a bare - and \- stay ASCII
            '-': '-', // groff_char(7) spells the minus sign \- and \[-] alike
            'ha': '^',
            'ti': '~',
            'sl': '/',
            'rs': '\\',
            'or': '|',
            'br': '│',
            'bv': '⎪',
            'an': '⎯',
            'at': '@',
            'co': '©',
            'rg': '®',
            'tm': '™',
            'de': '°',
            'dg': '†',
            'dd': '‡',
            'mc': 'µ',
            'mu': '×',
            'di': '÷',
            '+-': '±',
            '->': '→',
            '<-': '←',
            'lA': '⇐',
            'rA': '⇒',
            'hA': '⇔',
            'ua': '↑',
            'uA': '⇑',
            'da': '↓',
            'dA': '⇓',
            'va': '↕',
            'vA': '⇕',
            '>=': '≥',
            '<=': '≤',
            '!=': '≠',
            '==': '≡',
            '~~': '≈',
            'if': '∞',
            'sr': '√',
            'is': '∫',
            'pd': '∂',
            'no': '¬',
            'la': '⟨',
            'ra': '⟩',
            'lB': '[',
            'rB': ']',
            'lC': '{',
            'rC': '}',
            'Fo': '«',
            'Fc': '»',
            '12': '½',
            '14': '¼',
            '34': '¾',
            'S1': '¹',
            'S2': '²',
            'S3': '³',
            'pl': '+',
            'mi': '−',
            'tmu': '×',
            // groff_char(7) names that no installed page uses, so the corpus
            // never proved them. groff prints the first group and refuses the
            // last: it knows `uc`, `ur`, `ll`, `lr`, `cl` and `cr` but has no
            // glyph for them in this encoding, so they are known with no text.
            'md': '⋅',
            'c*': '⊗',
            'r!': '¡',
            'OK': '✓',
            'Eu': '€',
            'sq': '□',
            'lf': '⌊',
            'rf': '⌋',
            'lc': '⌈',
            'rc': '⌉',
            '18': '⅛',
            '38': '⅜',
            '58': '⅝',
            '78': '⅞',
            'ul': '_',
            'uc': '',
            'ur': '',
            'll': '',
            'lr': '',
            'cl': '',
            'cr': '' }

greek = { 'ts': 'ς', // teliko sigma, the final form of `*s`
          '*a': 'α',
          '*b': 'β',
          '*g': 'γ',
          '*d': 'δ',
          '*e': 'ε',
          '*z': 'ζ',
          '*y': 'η',
          '*h': 'θ',
          '*i': 'ι',
          '*k': 'κ',
          '*l': 'λ',
          '*m': 'μ',
          '*n': 'ν',
          '*c': 'ξ',
          '*o': 'ο',
          '*p': 'π',
          '*r': 'ρ',
          '*s': 'σ',
          '*t': 'τ',
          '*u': 'υ',
          '*f': 'ϕ', // groff prints GREEK PHI SYMBOL, not the letter phi
          '*x': 'χ',
          '*q': 'ψ',
          '*w': 'ω',
          '*D': 'Δ',
          '*Q': 'Ψ',
          '*L': 'Λ',
          '*C': 'Ξ',
          '*P': 'Π',
          '*S': 'Σ',
          '*F': 'Φ',
          '*G': 'Γ',
          '*Y': 'Η',
          '*W': 'Ω',
          '*A': 'Α',
          '*B': 'Β',
          '*E': 'Ε',
          '*Z': 'Ζ',
          '*H': 'Θ',
          '*I': 'Ι',
          '*K': 'Κ',
          '*M': 'Μ',
          '*N': 'Ν',
          '*O': 'Ο',
          '*R': 'Ρ',
          '*T': 'Τ',
          '*U': 'Υ',
          '*X': 'Χ' }

chars = Object.assign({}, accents, symbols, greek)

export
function charOf
(name) {
  let ch

  ch = chars[name]
  return (ch == undefined) ? 0 : ch
}

export
function charByNumber
(num) {
  let code

  code = Number(num)
  // groff writes \N'55296' as the raw bytes ed a0 80, which is not UTF-8. A
  // surrogate is not a Unicode scalar value, so it has no text form here.
  if ((code >= 0xD800) && (code <= 0xDFFF))
    return 0
  // Code point 0 is NUL. groff writes it as a NUL byte, so it *is* a glyph:
  // refusing the page for it makes one NUL draw nothing and lose the rest of
  // the line. groff -Tutf8 -man, each form proved on its own:
  //   `K1 [a\[char0]b] K2`  -> `K1 [a\0b] K2`
  //   `K1 [a\N'0'b] K2`     -> `K1 [a\0b] K2`
  //   `K1 [a\[u0000]b] K2`  -> `K1 [a\0b] K2`
  if (code == 0)
    return '\0'
  if (Number.isFinite(code) && (code > 0) && (code < 0x110000))
    return String.fromCodePoint(code)
  return 0
}

// `\N` takes a number, not a JavaScript one: groff reads an optional `+` and
// decimal digits. `\N'0x41'` is char 0 followed by the text `x41'`, and
// `\N'1e2'` is char 1 followed by `e2'`, so neither is hex nor a power of ten.
// Leading zeros are decimal (`\N'040'` is char 40). A hex or exponent form
// that `Number()` would read has no code point here, so it is not a number.
export
function charNumber
(num) {
  if (/^\+?[0-9]+$/.test(num) == 0)
    return 0
  return charByNumber(num)
}

// groff refuses a printable ASCII `u` code point unless it has a special
// character name: `\[u0041]` is the plain glyph `A` and warns "can't find
// special character '\A'", while `\[u0040]` is \(at and prints. Digits,
// letters and the punctuation below are plain glyphs; space, the control
// range and DEL are synthesised from the code point itself and work.
function plainGlyph
(code) {
  if ((code >= 0x30) && (code <= 0x39))
    return 1
  if ((code >= 0x41) && (code <= 0x5A))
    return 1
  if ((code >= 0x61) && (code <= 0x7A))
    return 1
  return '!%&()*,.:;<>?'.includes(String.fromCharCode(code)) ? 1 : 0
}

// A `u` name is a code point only in groff's own spelling: at least four
// upper-case hex digits, with no padding beyond four. `\[uA]` is the named
// arrow, not hex, and `\[uAB]` is a name groff cannot find.
function unicodeCode
(name) {
  let digits, code

  digits = name.slice(1)
  if (digits.length < 4)
    return 0
  if (digits.length > 6)
    return 0
  if (/[^0-9A-F]/.test(digits))
    return 0
  if ((digits.length > 4) && (digits[0] == '0'))
    return 0
  code = Number('0x' + digits)
  if (plainGlyph(code))
    return 0
  return charByNumber(code)
}

// A `char` name is a code point in canonical decimal. groff takes `charNNN`
// and refuses `char0x41`, `char+65`, `char065` and `char1e2`.
function charDecimal
(name) {
  let digits, n

  digits = name.slice(4)
  if (/^(0|[1-9][0-9]*)$/.test(digits) == 0)
    return 0
  n = Number(digits)
  // `\[charN]` is a glyph lookup in the output encoding, not a bare code
  // point: 0..255 exists, anything above prints nothing (groff warns) rather
  // than a Unicode character. The empty string is "known, no glyph", which the
  // callers distinguish from 0 ("unknown").
  if (n > 255)
    return ''
  return charByNumber(n)
}

export
function charOfBracket
(name) {
  let ch

  ch = charOf(name)
  if (typeof ch == 'string')
    return ch
  if (name.startsWith('u'))
    return unicodeCode(name)
  if (name.startsWith('char'))
    return charDecimal(name)
  return 0
}
