"use strict";

import Node from "./node.js";
import * as common from "./common.js";
import fromCodePoint from "./from-code-point.js";
import { decodeHTMLStrict } from "entities";

var normalizeURI = common.normalizeURI;
var unescapeString = common.unescapeString;

// Constants for character codes:

var C_NEWLINE = 10;
var C_ASTERISK = 42;
var C_UNDERSCORE = 95;
var C_BACKTICK = 96;
var C_OPEN_BRACKET = 91;
var C_CLOSE_BRACKET = 93;
var C_LESSTHAN = 60;
var C_BANG = 33;
var C_BACKSLASH = 92;
var C_AMPERSAND = 38;
var C_OPEN_PAREN = 40;
var C_CLOSE_PAREN = 41;
var C_COLON = 58;
var C_SINGLEQUOTE = 39;
var C_DOUBLEQUOTE = 34;

// Some regexps used in inline parser:

var ESCAPABLE = common.ESCAPABLE;
var ESCAPED_CHAR = "\\\\" + ESCAPABLE;

var ENTITY = common.ENTITY;
var reHtmlTag = common.reHtmlTag;

var rePunctuation = new RegExp(
    /^[!"#$%&'()*+,\-./:;<=>?@\[\]\\^_`{|}~\p{P}\p{S}]/u);

var reLinkTitle = new RegExp(
    '^(?:"(' +
        ESCAPED_CHAR +
        '|\\\\[^\\\\]' +
        '|[^\\\\"\\x00])*"' +
        "|" +
        "'(" +
        ESCAPED_CHAR +
        '|\\\\[^\\\\]' +
        "|[^\\\\'\\x00])*'" +
        "|" +
        "\\((" +
        ESCAPED_CHAR +
        '|\\\\[^\\\\]' +
        "|[^\\\\()\\x00])*\\))"
);

var reLinkDestinationBraces = /^(?:<(?:[^<>\n\\\x00]|\\.)*>)/;

var reEscapable = new RegExp("^" + ESCAPABLE);

var reEntityHere = new RegExp("^" + ENTITY, "i");

var reTicks = /`+/;

var reTicksHere = /^`+/;

var reEllipses = /\.\.\./g;

var reDash = /--+/g;

var reEmailAutolink = /^<([a-zA-Z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*)>/;

var reAutolink = /^<[A-Za-z][A-Za-z0-9.+-]{1,31}:[^<>\x00-\x20]*>/i;

var reSpnl = /^ *(?:\n *)?/;

var reWhitespaceChar = /^[ \t\n\x0b\x0c\x0d]/;

var reUnicodeWhitespaceChar = /^\s/;

var reFinalSpace = / *$/;

var reInitialSpace = /^ */;

var reSpaceAtEndOfLine = /^ *(?:\n|$)/;

var reLinkLabel = /^\[(?:[^\\\[\]]|\\.){0,1000}\]/s;

// Matches a string of non-special characters.
var reMain = /^[^\n`\[\]\\!<&*_'"]+/m;

// Sticky (unanchored) copies of the anchored regexps above.  A sticky regexp
// can only match at `lastIndex`, so the remaining subject never has to be
// sliced before every attempt.  They are derived from the originals so the
// patterns cannot drift apart.
var stickyCopy = function(re) {
    var source = re.source;
    if (source.charCodeAt(0) === 94 /* ^ */) {
        source = source.slice(1);
    }
    return new RegExp(source, re.flags + "y");
};

var reTicksHereY = stickyCopy(reTicksHere);
var reEmailAutolinkY = stickyCopy(reEmailAutolink);
var reAutolinkY = stickyCopy(reAutolink);
var reHtmlTagY = stickyCopy(reHtmlTag);
var reLinkTitleY = stickyCopy(reLinkTitle);
var reLinkDestinationBracesY = stickyCopy(reLinkDestinationBraces);
var reLinkLabelY = stickyCopy(reLinkLabel);
var reEntityHereY = stickyCopy(reEntityHere);
var reSpaceAtEndOfLineY = stickyCopy(reSpaceAtEndOfLine);

var text = function(s) {
    var node = new Node("text");
    node._literal = s;
    return node;
};

// normalize a reference in reference link (remove []s, trim,
// collapse internal space, unicode case fold.
// See commonmark/commonmark.js#168.
var normalizeReferenceSlow = function(string) {
    return string
        .slice(1, string.length - 1)
        .trim()
        .replace(/[ \t\r\n]+/g, " ")
        .toLowerCase()
        .toUpperCase();
};

// The label is always the raw source range including its surrounding
// brackets, and is almost always plain ASCII.  In that case trim,
// whitespace collapse and case fold can be done by a single scan plus
// either one slice+toUpperCase (already normalized apart from case) or one
// small build of the collapsed string -- no slice/trim/regexp/toLowerCase
// intermediates.  Anything else (controls, non-ASCII) takes the generic
// path, so the result is always identical.
var normalizeReference = function(string) {
    var len = string.length;
    if (
        len < 2 ||
        string.charCodeAt(0) !== C_OPEN_BRACKET ||
        string.charCodeAt(len - 1) !== C_CLOSE_BRACKET
    ) {
        return normalizeReferenceSlow(string);
    }
    var start = 1;
    var end = len - 1;
    var c;
    // trim leading whitespace
    while (start < end) {
        c = string.charCodeAt(start);
        if (c === 32 || c === 9 || c === 10 || c === 13) {
            start++;
        } else {
            break;
        }
    }
    // trim trailing whitespace
    while (end > start) {
        c = string.charCodeAt(end - 1);
        if (c === 32 || c === 9 || c === 10 || c === 13) {
            end--;
        } else {
            break;
        }
    }
    if (start === end) {
        return "";
    }
    var simple = true; // no whitespace run to collapse, only plain spaces
    var ascii = true;
    var prevSpace = false;
    var i;
    for (i = start; i < end; i++) {
        c = string.charCodeAt(i);
        if (c === 32 || c === 9 || c === 10 || c === 13) {
            if (prevSpace || c !== 32) {
                simple = false;
            }
            prevSpace = true;
        } else {
            if (c < 33 || c > 126) {
                ascii = false;
            }
            prevSpace = false;
        }
    }
    if (!ascii) {
        return normalizeReferenceSlow(string);
    }
    if (simple) {
        return string.slice(start, end).toUpperCase();
    }
    // collapse internal whitespace runs into single spaces
    var out = "";
    var segStart = start;
    i = start;
    while (i < end) {
        c = string.charCodeAt(i);
        if (c === 32 || c === 9 || c === 10 || c === 13) {
            out += string.slice(segStart, i) + " ";
            i++;
            while (i < end) {
                c = string.charCodeAt(i);
                if (c === 32 || c === 9 || c === 10 || c === 13) {
                    i++;
                } else {
                    break;
                }
            }
            segStart = i;
        } else {
            i++;
        }
    }
    if (segStart < end) {
        out += string.slice(segStart, end);
    }
    return out.toUpperCase();
};

// INLINE PARSER

// These are methods of an InlineParser object, defined below.
// An InlineParser keeps track of a subject (a string to be
// parsed) and a position in that subject.

// If re matches at current position in the subject, advance
// position in subject and return the match; otherwise return null.
var match = function(re) {
    var m = re.exec(this.subject.slice(this.pos));
    if (m === null) {
        return null;
    } else {
        this.pos += m.index + m[0].length;
        return m[0];
    }
};

// Same as match(), but for a sticky copy of one of the anchored regexps:
// it can only match at the current position, so the remaining subject does
// not need to be sliced first.
var matchHere = function(re) {
    re.lastIndex = this.pos;
    var m = re.exec(this.subject);
    if (m === null) {
        return null;
    }
    this.pos = re.lastIndex;
    return m[0];
};

// Returns the code for the character at the current subject position, or -1
// there are no more characters.
var peek = function() {
    if (this.pos < this.subject.length) {
        return this.subject.charCodeAt(this.pos);
    } else {
        return -1;
    }
};

// Parse zero or more space characters, including at most one newline
var spnl = function() {
    var subj = this.subject;
    var len = subj.length;
    var pos = this.pos;
    while (pos < len && subj.charCodeAt(pos) === 32) {
        pos++;
    }
    if (pos < len && subj.charCodeAt(pos) === C_NEWLINE) {
        pos++;
        while (pos < len && subj.charCodeAt(pos) === 32) {
            pos++;
        }
    }
    this.pos = pos;
    return true;
};

// All of the parsers below try to match something at the current position
// in the subject.  If they succeed in matching anything, they
// return the inline matched, advancing the subject.

// Attempt to parse backticks, adding either a backtick code span or a
// literal sequence of backticks.
var parseBackticks = function(block) {
    var subj = this.subject;
    var len = subj.length;
    var startpos = this.pos;
    var pos = startpos;
    var c;
    while (pos < len) {
        c = subj.charCodeAt(pos);
        if (c !== C_BACKTICK) {
            break;
        }
        pos++;
    }
    if (pos === startpos) {
        return false;
    }
    var afterOpenTicks = pos;
    var numTicks = pos - startpos;
    // Find the first run of backticks of exactly the same length.
    while (pos < len) {
        pos = subj.indexOf("`", pos);
        if (pos === -1) {
            break;
        }
        var runStart = pos;
        while (pos < len) {
            c = subj.charCodeAt(pos);
            if (c !== C_BACKTICK) {
                break;
            }
            pos++;
        }
        if (pos - runStart === numTicks) {
            this.pos = pos;
            var node = new Node("code");
            var contents = subj.slice(afterOpenTicks, runStart);
            if (contents.indexOf("\n") !== -1) {
                contents = contents.replace(/\n/gm, " ");
            }
            var clen = contents.length;
            if (
                clen > 2 &&
                contents.charCodeAt(0) === 32 &&
                contents.charCodeAt(clen - 1) === 32
            ) {
                // strip one leading and trailing space unless the contents
                // are all spaces
                var i = 1;
                while (i < clen - 1 && contents.charCodeAt(i) === 32) {
                    i++;
                }
                node._literal =
                    i < clen - 1 ? contents.slice(1, clen - 1) : contents;
            } else {
                node._literal = contents;
            }
            block.appendChild(node);
            return true;
        }
    }
    // If we got here, we didn't match a closing backtick sequence.
    this.pos = afterOpenTicks;
    block.appendChild(text(subj.slice(startpos, afterOpenTicks)));
    return true;
};

// Parse a backslash-escaped special character, adding either the escaped
// character, a hard line break (if the backslash is followed by a newline),
// or a literal backslash to the block's children.  Assumes current character
// is a backslash.
var parseBackslash = function(block) {
    var subj = this.subject;
    var pos = this.pos + 1;
    var c = pos < subj.length ? subj.charCodeAt(pos) : -1;
    this.pos = pos;
    if (c === C_NEWLINE) {
        this.pos = pos + 1;
        block.appendChild(new Node("linebreak"));
    } else if (isEscapableCode(c)) {
        block.appendChild(text(subj.charAt(pos)));
        this.pos = pos + 1;
    } else {
        block.appendChild(text("\\"));
    }
    return true;
};

// Attempt to parse an autolink (URL or email in pointy brackets).
var parseAutolink = function(block) {
    var m;
    var dest;
    var node;
    if ((m = this.matchHere(reEmailAutolinkY))) {
        dest = m.slice(1, m.length - 1);
        node = new Node("link");
        node._destination = normalizeURIOrRaw("mailto:" + dest);
        node._title = "";
        node.appendChild(text(dest));
        block.appendChild(node);
        return true;
    } else if ((m = this.matchHere(reAutolinkY))) {
        dest = m.slice(1, m.length - 1);
        node = new Node("link");
        node._destination = normalizeURIOrRaw(dest);
        node._title = "";
        node.appendChild(text(dest));
        block.appendChild(node);
        return true;
    } else {
        return false;
    }
};

// Attempt to parse a raw HTML tag.
var parseHtmlTag = function(block) {
    var subj = this.subject;
    var pos = this.pos;
    if (pos + 1 >= subj.length) {
        return false;
    }
    var c = subj.charCodeAt(pos + 1);
    // Every HTML-tag alternative starts with a letter, '/', '!' or '?'.
    if (
        !(
            (c >= 65 && c <= 90) ||
            (c >= 97 && c <= 122) ||
            c === 47 /* / */ ||
            c === C_BANG ||
            c === 63 /* ? */
        )
    ) {
        return false;
    }
    var m = this.matchHere(reHtmlTagY);
    if (m === null) {
        return false;
    } else {
        var node = new Node("html_inline");
        node._literal = m;
        block.appendChild(node);
        return true;
    }
};

// Scan a sequence of characters with code cc, and return information about
// the number of delimiters and whether they are positioned such that
// they can open and/or close emphasis or strong emphasis.  A utility
// function for strong/emph parsing.
// Equivalent to reUnicodeWhitespaceChar.test(fromCodePoint(c)), but works on
// a code unit and short-circuits the (very common) ASCII case.
var isWhitespaceCode = function(c) {
    if (c < 128) {
        return c === 32 || (c >= 9 && c <= 13);
    } else if (c < 256) {
        return c === 0xa0;
    }
    return (
        c === 0x1680 ||
        (c >= 0x2000 && c <= 0x200a) ||
        c === 0x2028 ||
        c === 0x2029 ||
        c === 0x202f ||
        c === 0x205f ||
        c === 0x3000 ||
        c === 0xfeff
    );
};

// Equivalent to rePunctuation.test(fromCodePoint(c)) for a code unit.
var isPunctuationCode = function(c) {
    if (c < 128) {
        return (
            (c >= 33 && c <= 47) ||
            (c >= 58 && c <= 64) ||
            (c >= 91 && c <= 96) ||
            (c >= 123 && c <= 126)
        );
    }
    return rePunctuation.test(fromCodePoint(c));
};

// Equivalent to reEscapable.test(char) for a single code unit:
// the ASCII punctuation ranges are exactly the escapable characters.
var isEscapableCode = function(c) {
    return (
        (c >= 33 && c <= 47) ||
        (c >= 58 && c <= 64) ||
        (c >= 91 && c <= 96) ||
        (c >= 123 && c <= 126)
    );
};

// Class bits for a single UTF-16 code unit: 1 = whitespace, 2 = punctuation
// (the two are disjoint, as they are for ASCII).  Classes are memoized per
// code unit: the table is prefilled with the sentinel 4 ("not computed yet")
// and ASCII is filled eagerly, so a delimiter run surrounded by ASCII costs
// one load, while a run next to non-ASCII text pays for one classification
// (and no regexp call) the first time that code unit is seen.
var CHAR_CLASS = new Uint8Array(65536).fill(4);
for (var asciiClassI = 0; asciiClassI < 128; asciiClassI++) {
    CHAR_CLASS[asciiClassI] =
        (asciiClassI === 32 || (asciiClassI >= 9 && asciiClassI <= 13)
            ? 1
            : 0) |
        ((asciiClassI >= 33 && asciiClassI <= 47) ||
        (asciiClassI >= 58 && asciiClassI <= 64) ||
        (asciiClassI >= 91 && asciiClassI <= 96) ||
        (asciiClassI >= 123 && asciiClassI <= 126)
            ? 2
            : 0);
}
var classifyCodeUnit = function(c) {
    var cls = isWhitespaceCode(c) ? 1 : 0;
    if (cls === 0 && isPunctuationCode(c)) {
        cls = 2;
    }
    CHAR_CLASS[c] = cls;
    return cls;
};

// For each (before class << 2 | after class), the delimiter flags of the
// three kinds of delimiter: 1 = can open, 2 = can close.  A single load
// replaces the whole flanking boolean cascade.
var STAR_FLAGS = new Uint8Array(16);
var UNDERSCORE_FLAGS = new Uint8Array(16);
var QUOTE_FLAGS = new Uint8Array(16);
for (var beforeClassI = 0; beforeClassI < 4; beforeClassI++) {
    var beforeIsWs = beforeClassI & 1;
    var beforeIsPunct = (beforeClassI >> 1) & 1;
    for (var afterClassI = 0; afterClassI < 4; afterClassI++) {
        var afterIsWs = afterClassI & 1;
        var afterIsPunct = (afterClassI >> 1) & 1;
        var isLeft =
            !afterIsWs && (!afterIsPunct || beforeIsWs || beforeIsPunct);
        var isRight =
            !beforeIsWs && (!beforeIsPunct || afterIsWs || afterIsPunct);
        var flagIndex = (beforeClassI << 2) | afterClassI;
        STAR_FLAGS[flagIndex] = (isLeft ? 1 : 0) | (isRight ? 2 : 0);
        UNDERSCORE_FLAGS[flagIndex] =
            (isLeft && (!isRight || beforeIsPunct) ? 1 : 0) |
            (isRight && (!isLeft || afterIsPunct) ? 2 : 0);
        QUOTE_FLAGS[flagIndex] =
            (isLeft && !isRight ? 1 : 0) | (isRight ? 2 : 0);
    }
}

// For each delimiter kind (0 = asterisk, 1 = underscore, 2 = single quote,
// 3 = double quote) and each pair of ASCII neighbour code units, the very
// same flags.  For the (overwhelmingly common) ASCII case one indexed load
// replaces the two class lookups, their sentinel checks, the index
// computation and the flag-table selection of the generic path.
var DELIM_FLAGS_ASCII = new Uint8Array(4 << 14);
for (var asciiBefore = 0; asciiBefore < 128; asciiBefore++) {
    var asciiBeforeClass = CHAR_CLASS[asciiBefore];
    for (var asciiAfter = 0; asciiAfter < 128; asciiAfter++) {
        var asciiFlagIndex = (asciiBeforeClass << 2) | CHAR_CLASS[asciiAfter];
        var asciiPair = (asciiBefore << 7) | asciiAfter;
        DELIM_FLAGS_ASCII[asciiPair] = STAR_FLAGS[asciiFlagIndex];
        DELIM_FLAGS_ASCII[(1 << 14) | asciiPair] =
            UNDERSCORE_FLAGS[asciiFlagIndex];
        DELIM_FLAGS_ASCII[(2 << 14) | asciiPair] = QUOTE_FLAGS[asciiFlagIndex];
        DELIM_FLAGS_ASCII[(3 << 14) | asciiPair] = QUOTE_FLAGS[asciiFlagIndex];
    }
}

// Interned strings for short asterisk/underscore runs (indices 0-8 hold runs
// of asterisks, 9-17 the same-length runs of underscores), so a run of up to
// eight delimiters needs no substring allocation.
var RUN_STRS = [
    "",
    "*",
    "**",
    "***",
    "****",
    "*****",
    "******",
    "*******",
    "********",
    "",
    "_",
    "__",
    "___",
    "____",
    "_____",
    "______",
    "_______",
    "________"
];

// Handle a delimiter marker for emphasis or a quote.  The delimiter scan
// (formerly a separate `scanDelims` returning a freshly allocated result
// object) is fused in here, so a delimiter run costs one call and no
// auxiliary object; the neighbouring whitespace/punctuation classification
// is only performed where its value can actually reach the result.
var handleDelim = function(cc, block) {
    var startpos = this.pos;
    var subj = this.subject;
    var len = subj.length;
    var pos = startpos + 1;
    var numdelims = 1;
    var kind;

    // The caller already matched `cc` at `startpos`, so the first delimiter
    // is known and the ordinary run is merged into the kind selection.
    if (cc === C_ASTERISK) {
        kind = 0;
    } else if (cc === C_UNDERSCORE) {
        kind = 1;
    } else if (cc === C_SINGLEQUOTE) {
        kind = 2;
    } else {
        kind = 3;
    }

    // Scan the run while computing the following character: the character
    // that terminates the run is exactly the `cc_after` the flanking test
    // needs, so it is read once instead of twice.
    var cc_after;
    if (kind < 2) {
        cc_after = pos < len ? subj.charCodeAt(pos) : C_NEWLINE;
        while (cc_after === cc) {
            numdelims++;
            pos++;
            cc_after = pos < len ? subj.charCodeAt(pos) : C_NEWLINE;
        }
    } else {
        cc_after = pos < len ? subj.charCodeAt(pos) : C_NEWLINE;
    }

    var cc_before = startpos === 0 ? C_NEWLINE : subj.charCodeAt(startpos - 1);

    var flags;
    if ((cc_before | cc_after) < 128) {
        flags = DELIM_FLAGS_ASCII[(kind << 14) | (cc_before << 7) | cc_after];
    } else {
        var before_class = CHAR_CLASS[cc_before];
        if (before_class === 4) {
            before_class = classifyCodeUnit(cc_before);
        }
        var after_class = CHAR_CLASS[cc_after];
        if (after_class === 4) {
            after_class = classifyCodeUnit(cc_after);
        }
        var flag_index = (before_class << 2) | after_class;
        flags =
            kind === 0
                ? STAR_FLAGS[flag_index]
                : kind === 1
                  ? UNDERSCORE_FLAGS[flag_index]
                  : QUOTE_FLAGS[flag_index];
    }
    var can_open = (flags & 1) !== 0;
    var can_close = (flags & 2) !== 0;

    this.pos = pos;
    var contents;
    if (kind < 2) {
        contents =
            numdelims <= 8
                ? RUN_STRS[(kind === 1 ? 9 : 0) + numdelims]
                : subj.slice(startpos, pos);
    } else if (kind === 2) {
        contents = "\u2019";
    } else {
        contents = "\u201C";
    }
    var node = new Node("text");
    node._literal = contents;
    block.appendChild(node);

    // Add entry to stack for this opener.  (A quote can only reach this
    // function when smart punctuation is enabled, so the smart test that
    // used to guard this block is always true.)
    if (can_open || can_close) {
        var delim = {
            cc: cc,
            numdelims: numdelims,
            origdelims: numdelims,
            node: node,
            previous: this.delimiters,
            next: null,
            can_open: can_open,
            can_close: can_close
        };
        this.delimiters = delim;
        if (delim.previous !== null) {
            delim.previous.next = delim;
        }
    }

    return true;
};

var removeDelimiter = function(delim) {
    if (delim.previous !== null) {
        delim.previous.next = delim.next;
    }
    if (delim.next === null) {
        // top of stack
        this.delimiters = delim.previous;
    } else {
        delim.next.previous = delim.previous;
    }
};

var removeDelimitersBetween = function(bottom, top) {
    if (bottom.next !== top) {
        bottom.next = top;
        top.previous = bottom;
    }
};

var processEmphasis = function(stack_bottom) {
    // Nothing above the bottom of the stack: there is no opener and no
    // closer to pair up, so skip the table allocation and both walks.  This
    // is the usual case for delimiter-free blocks and for links whose
    // contents hold no further delimiters.
    if (this.delimiters === stack_bottom || this.delimiters === null) {
        return;
    }

    var opener, closer, old_closer;
    var opener_inl, closer_inl;
    var tempstack;
    var use_delims;
    var tmp, next;
    var opener_found;
    var openers_bottom = [
        stack_bottom,
        stack_bottom,
        stack_bottom,
        stack_bottom,
        stack_bottom,
        stack_bottom,
        stack_bottom,
        stack_bottom,
        stack_bottom,
        stack_bottom,
        stack_bottom,
        stack_bottom,
        stack_bottom,
        stack_bottom
    ];
    var openers_bottom_index;
    var odd_match = false;
    // find first closer above stack_bottom:
    closer = this.delimiters;
    while (closer !== null && closer.previous !== stack_bottom) {
        closer = closer.previous;
    }
    // move forward, looking for closers, and handling each
    while (closer !== null) {
        var closercc = closer.cc;
        if (!closer.can_close) {
            closer = closer.next;
        } else {
            // found emphasis closer. now look back for first matching opener:
            opener = closer.previous;
            opener_found = false;
            switch (closercc) {
               case C_SINGLEQUOTE:
                 openers_bottom_index = 0;
                 break;
               case C_DOUBLEQUOTE:
                 openers_bottom_index = 1;
                 break;
               case C_UNDERSCORE:
                 openers_bottom_index = 2 + (closer.can_open ? 3 : 0)
                                          + (closer.origdelims % 3);
                 break;
               case C_ASTERISK:
                 openers_bottom_index = 8 + (closer.can_open ? 3 : 0)
                                          + (closer.origdelims % 3);
                 break;
            }
            while (
                opener !== null &&
                opener !== stack_bottom &&
                opener !== openers_bottom[openers_bottom_index]
            ) {
                odd_match =
                    (closer.can_open || opener.can_close) &&
                    closer.origdelims % 3 !== 0 &&
                    (opener.origdelims + closer.origdelims) % 3 === 0;
                if (opener.cc === closer.cc && opener.can_open && !odd_match) {
                    opener_found = true;
                    break;
                }
                opener = opener.previous;
            }
            old_closer = closer;

            if (closercc === C_ASTERISK || closercc === C_UNDERSCORE) {
                if (!opener_found) {
                    closer = closer.next;
                } else {
                    // calculate actual number of delimiters used from closer
                    use_delims =
                        closer.numdelims >= 2 && opener.numdelims >= 2 ? 2 : 1;

                    opener_inl = opener.node;
                    closer_inl = closer.node;

                    // remove used delimiters from stack elts and inlines
                    opener.numdelims -= use_delims;
                    closer.numdelims -= use_delims;
                    opener_inl._literal = opener_inl._literal.slice(
                        0,
                        opener_inl._literal.length - use_delims
                    );
                    closer_inl._literal = closer_inl._literal.slice(
                        0,
                        closer_inl._literal.length - use_delims
                    );

                    // build contents for new emph element
                    var emph = new Node(use_delims === 1 ? "emph" : "strong");

                    tmp = opener_inl._next;
                    while (tmp && tmp !== closer_inl) {
                        next = tmp._next;
                        tmp.unlink();
                        emph.appendChild(tmp);
                        tmp = next;
                    }

                    opener_inl.insertAfter(emph);

                    // remove elts between opener and closer in delimiters stack
                    removeDelimitersBetween(opener, closer);

                    // if opener has 0 delims, remove it and the inline
                    if (opener.numdelims === 0) {
                        opener_inl.unlink();
                        this.removeDelimiter(opener);
                    }

                    if (closer.numdelims === 0) {
                        closer_inl.unlink();
                        tempstack = closer.next;
                        this.removeDelimiter(closer);
                        closer = tempstack;
                    }
                }
            } else if (closercc === C_SINGLEQUOTE) {
                closer.node._literal = "\u2019";
                if (opener_found) {
                    opener.node._literal = "\u2018";
                }
                closer = closer.next;
            } else if (closercc === C_DOUBLEQUOTE) {
                closer.node._literal = "\u201D";
                if (opener_found) {
                    opener.node.literal = "\u201C";
                }
                closer = closer.next;
            }
            if (!opener_found) {
                // Set lower bound for future searches for openers:
                openers_bottom[openers_bottom_index] =
                    old_closer.previous;
                if (!old_closer.can_open) {
                    // We can remove a closer that can't be an opener,
                    // once we've seen there's no matching opener:
                    this.removeDelimiter(old_closer);
                }
            }
        }
    }

    // remove all delimiters
    while (this.delimiters !== null && this.delimiters !== stack_bottom) {
        this.removeDelimiter(this.delimiters);
    }
};

// mdurl's encoder (used by normalizeURI) passes alphanumeric characters plus
// its default character set through unchanged, and unescapeString only
// rewrites strings containing a backslash or an "&".  A destination built
// solely from characters in this table therefore needs neither pass: the
// scan below replaces the generic encoder's per-character string
// concatenation and the unescape regexp test.
var URI_SAFE = new Uint8Array(128);
(function() {
    var extra = ";/?:@&=+$,-_.!*'()#";
    var i;
    for (i = 48; i <= 57; i++) {
        URI_SAFE[i] = 1;
    }
    for (i = 65; i <= 90; i++) {
        URI_SAFE[i] = 1;
    }
    for (i = 97; i <= 122; i++) {
        URI_SAFE[i] = 1;
    }
    for (i = 0; i < extra.length; i++) {
        URI_SAFE[extra.charCodeAt(i)] = 1;
    }
})();

// normalizeURI, without running the encoder when it cannot change anything.
var normalizeURIOrRaw = function(uri) {
    var len = uri.length;
    for (var i = 0; i < len; i++) {
        var c = uri.charCodeAt(i);
        if (c >= 128 || URI_SAFE[c] === 0) {
            return normalizeURI(uri);
        }
    }
    return uri;
};

// unescapeString followed by normalizeURI, with a single scan covering both:
// anything outside the table (and "&", which may start an entity) takes the
// generic path.  A backslash is outside the table, as are "%", space,
// quotes, "<", ">" and every non-ASCII code unit.
var normalizeLinkDest = function(raw) {
    var len = raw.length;
    for (var i = 0; i < len; i++) {
        var c = raw.charCodeAt(i);
        if (c >= 128 || URI_SAFE[c] === 0 || c === C_AMPERSAND) {
            return normalizeURI(unescapeString(raw));
        }
    }
    return raw;
};

// Attempt to parse link title (sans quotes), returning the string
// or null if no match.
// Hand-rolled equivalent of reLinkTitle: an unescaped closing delimiter
// ends the title; a backslash escapes the next character unless that
// character is another backslash (matching `\\[^\\]`); an unescaped NUL
// (and, for parenthesized titles, an unescaped "(") aborts the match.
var parseLinkTitle = function() {
    var subj = this.subject;
    var len = subj.length;
    var start = this.pos;
    if (start >= len) {
        return null;
    }
    var open = subj.charCodeAt(start);
    var close;
    if (open === C_DOUBLEQUOTE) {
        close = C_DOUBLEQUOTE;
    } else if (open === C_SINGLEQUOTE) {
        close = C_SINGLEQUOTE;
    } else if (open === C_OPEN_PAREN) {
        close = C_CLOSE_PAREN;
    } else {
        return null;
    }
    var paren = open === C_OPEN_PAREN;
    var pos = start + 1;
    var c;
    // Without a backslash or an "&" there is nothing for unescapeString to
    // change, so the generic pass (and its regexp test) can be skipped.
    var plain = true;
    while (pos < len) {
        c = subj.charCodeAt(pos);
        if (c === close) {
            this.pos = pos + 1;
            var raw = subj.slice(start + 1, pos);
            return plain ? raw : unescapeString(raw);
        }
        if (c === C_BACKSLASH) {
            if (pos + 1 >= len || subj.charCodeAt(pos + 1) === C_BACKSLASH) {
                return null;
            }
            plain = false;
            pos += 2;
        } else if (c === 0 || (paren && c === C_OPEN_PAREN)) {
            return null;
        } else {
            if (c === C_AMPERSAND) {
                plain = false;
            }
            pos++;
        }
    }
    return null;
};

// Attempt to parse link destination, returning the string or
// null if no match.
var parseLinkDestination = function() {
    var subj = this.subject;
    var len = subj.length;
    if (this.pos < len && subj.charCodeAt(this.pos) === C_LESSTHAN) {
        // Hand-rolled equivalent of /^<(?:[^<>\n\\\x00]|\\.)*>/: the first
        // unescaped ">" ends the destination.  A backslash escapes the next
        // character, except a line terminator (as "." does in the original
        // regexp), and an unescaped "<", newline or NUL aborts the match.
        var start = this.pos + 1;
        var i = start;
        var c;
        while (i < len) {
            c = subj.charCodeAt(i);
            if (c === 62 /* > */) {
                this.pos = i + 1;
                // chop off surrounding <..>:
                return normalizeLinkDest(subj.slice(start, i));
            }
            if (c === C_LESSTHAN || c === C_NEWLINE || c === 0) {
                return null;
            }
            if (c === C_BACKSLASH) {
                if (i + 1 >= len) {
                    return null;
                }
                c = subj.charCodeAt(i + 1);
                if (
                    c === C_NEWLINE ||
                    c === 13 ||
                    c === 0x2028 ||
                    c === 0x2029
                ) {
                    return null;
                }
                i += 2;
            } else {
                i++;
            }
        }
        return null;
    }
    // TODO handrolled parser; res should be null or the string
    var subj = this.subject;
    var len = subj.length;
    var savepos = this.pos;
    var pos = savepos;
    var openparens = 0;
    var c = -1;
    while (pos < len) {
        c = subj.charCodeAt(pos);
        if (
            c === C_BACKSLASH &&
            isEscapableCode(pos + 1 < len ? subj.charCodeAt(pos + 1) : -1)
        ) {
            pos += 1;
            if (pos < len) {
                pos += 1;
            }
        } else if (c === C_OPEN_PAREN) {
            pos += 1;
            openparens += 1;
        } else if (c === C_CLOSE_PAREN) {
            if (openparens < 1) {
                break;
            } else {
                pos += 1;
                openparens -= 1;
            }
        } else if (c === 32 || (c >= 9 && c <= 13)) {
            break;
        } else {
            pos += 1;
        }
    }
    this.pos = pos;
    if (pos === savepos && c !== C_CLOSE_PAREN) {
        return null;
    }
    if (openparens !== 0) {
        return null;
    }
    var dest = subj.slice(savepos, pos);
    return normalizeLinkDest(dest);
};

// Attempt to parse a link label, returning number of characters parsed.
// Hand-rolled equivalent of /^\[(?:[^\\\[\]]|\\.){0,1000}\]/s: the scan is
// deterministic (an unescaped "[" ends the possibilities, and a trailing
// backslash cannot be matched), so no regexp engine call, match array or
// backtracking is needed.  A match longer than 1001 characters is rejected
// exactly as before, still having advanced `pos` like the regexp match did.
var parseLinkLabel = function() {
    var subj = this.subject;
    var len = subj.length;
    var start = this.pos;
    if (start >= len || subj.charCodeAt(start) !== C_OPEN_BRACKET) {
        return 0;
    }
    var pos = start + 1;
    var units = 0;
    var c;
    while (pos < len) {
        c = subj.charCodeAt(pos);
        if (c === C_CLOSE_BRACKET) {
            var n = pos + 1 - start;
            this.pos = pos + 1;
            return n > 1001 ? 0 : n;
        }
        if (c === C_OPEN_BRACKET || units === 1000) {
            return 0;
        }
        units++;
        if (c === C_BACKSLASH) {
            if (pos + 1 >= len) {
                return 0;
            }
            pos += 2;
        } else {
            pos++;
        }
    }
    return 0;
};

// Add open bracket to delimiter stack and add a text node to block's children.
var parseOpenBracket = function(block) {
    var startpos = this.pos;
    this.pos += 1;

    var node = text("[");
    block.appendChild(node);

    // Add entry to stack for this opener
    this.addBracket(node, startpos, false);
    return true;
};

// IF next character is [, and ! delimiter to delimiter stack and
// add a text node to block's children.  Otherwise just add a text node.
var parseBang = function(block) {
    var startpos = this.pos;
    this.pos += 1;
    if (this.peek() === C_OPEN_BRACKET) {
        this.pos += 1;

        var node = text("![");
        block.appendChild(node);

        // Add entry to stack for this opener
        this.addBracket(node, startpos + 1, true);
    } else {
        block.appendChild(text("!"));
    }
    return true;
};

// Try to match close bracket against an opening in the delimiter
// stack.  Add either a link or image, or a plain [ character,
// to block's children.  If there is a matching delimiter,
// remove it from the delimiter stack.
var parseCloseBracket = function(block) {
    var startpos;
    var is_image;
    var dest;
    var title;
    var matched = false;
    var reflabel;
    var opener;

    this.pos += 1;
    startpos = this.pos;

    // get last [ or ![
    opener = this.brackets;

    if (opener === null) {
        // no matched opener, just return a literal
        block.appendChild(text("]"));
        return true;
    }

    if (!opener.active) {
        // no matched opener, just return a literal
        block.appendChild(text("]"));
        // take opener off brackets stack
        this.removeBracket();
        return true;
    }

    // If we got here, open is a potential opener
    is_image = opener.image;

    // Check to see if we have a link/image

    var savepos = this.pos;

    // Inline link?
    if (this.peek() === C_OPEN_PAREN) {
        this.pos++;
        if (
            this.spnl() &&
            (dest = this.parseLinkDestination()) !== null &&
            this.spnl() &&
            // make sure there's a space before the title:
            ((isWhitespaceCode(
                this.pos > 0 ? this.subject.charCodeAt(this.pos - 1) : -1
            ) &&
                (title = this.parseLinkTitle())) ||
                true) &&
            this.spnl() &&
            this.peek() === C_CLOSE_PAREN
        ) {
            this.pos += 1;
            matched = true;
        } else {
            this.pos = savepos;
        }
    }

    if (!matched) {
        // When the document collected no link reference definitions no label
        // lookup can succeed, so skip the label scan, its slices and the
        // label normalization entirely.  `this.pos` is rewound to
        // `startpos` in the unmatched branch below in that case anyway.
        // The emptiness of the refmap is memoized per refmap object; adding
        // a definition invalidates it (see parseReference).
        var refmap = this.refmap;
        if (refmap !== this.refmapSeen) {
            this.refmapSeen = refmap;
            this.refmapHasKeys = false;
            for (var refkey in refmap) {
                this.refmapHasKeys = true;
                break;
            }
        }
        if (this.refmapHasKeys) {
            // Next, see if there's a link label
            var beforelabel = this.pos;
            var n = this.parseLinkLabel();
            if (n > 2) {
                reflabel = this.subject.slice(beforelabel, beforelabel + n);
            } else if (!opener.bracketAfter) {
                // Empty or missing second label means to use the first label as the reference.
                // The reference must not contain a bracket. If we know there's a bracket, we don't even bother checking it.
                reflabel = this.subject.slice(opener.index, startpos);
            }
            if (n === 0) {
                // If shortcut reference link, rewind before spaces we skipped.
                this.pos = savepos;
            }

            if (reflabel) {
                // lookup rawlabel in refmap
                var link = refmap[normalizeReference(reflabel)];
                if (link) {
                    dest = link.destination;
                    title = link.title;
                    matched = true;
                }
            }
        }
    }

    if (matched) {
        var node = new Node(is_image ? "image" : "link");
        node._destination = dest;
        node._title = title || "";

        var tmp, next;
        tmp = opener.node._next;
        while (tmp) {
            next = tmp._next;
            tmp.unlink();
            node.appendChild(tmp);
            tmp = next;
        }
        block.appendChild(node);
        this.processEmphasis(opener.previousDelimiter);
        this.removeBracket();
        opener.node.unlink();

        // We remove this bracket and processEmphasis will remove later delimiters.
        // Now, for a link, we also deactivate earlier link openers.
        // (no links in links)
        if (!is_image) {
            opener = this.brackets;
            while (opener !== null) {
                if (!opener.image) {
                    opener.active = false; // deactivate this opener
                }
                opener = opener.previous;
            }
        }

        return true;
    } else {
        // no match

        this.removeBracket(); // remove this opener from stack
        this.pos = startpos;
        block.appendChild(text("]"));
        return true;
    }
};

var addBracket = function(node, index, image) {
    if (this.brackets !== null) {
        this.brackets.bracketAfter = true;
    }
    this.brackets = {
        node: node,
        previous: this.brackets,
        previousDelimiter: this.delimiters,
        index: index,
        image: image,
        active: true
    };
};

var removeBracket = function() {
    this.brackets = this.brackets.previous;
};

// Attempt to parse an entity.
// Hand-rolled equivalent of /^&(?:#x[a-f0-9]{1,6}|#[0-9]{1,7}|[a-z][a-z0-9]{1,31});/i:
// the shape is fully deterministic, so a plain code-unit scan gives the
// same match (including the digit/letter count limits, which make an
// over-long run fail exactly like the regexp) without a sticky exec.
var parseEntity = function(block) {
    var subj = this.subject;
    var len = subj.length;
    var start = this.pos;
    var pos = start + 1;
    if (pos >= len) {
        return false;
    }
    var c = subj.charCodeAt(pos);
    pos++;
    if (c === 35 /* # */) {
        if (pos >= len) {
            return false;
        }
        c = subj.charCodeAt(pos);
        if (c === 120 || c === 88 /* x, X */) {
            pos++;
            var hexDigits = 0;
            while (pos < len && hexDigits < 6) {
                c = subj.charCodeAt(pos);
                if (
                    (c >= 48 && c <= 57) ||
                    (c >= 97 && c <= 102) ||
                    (c >= 65 && c <= 70)
                ) {
                    pos++;
                    hexDigits++;
                } else {
                    break;
                }
            }
            if (hexDigits === 0) {
                return false;
            }
        } else {
            var digits = 0;
            while (pos < len && digits < 7) {
                c = subj.charCodeAt(pos);
                if (c >= 48 && c <= 57) {
                    pos++;
                    digits++;
                } else {
                    break;
                }
            }
            if (digits === 0) {
                return false;
            }
        }
    } else if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122)) {
        // first character already consumed; 1 to 31 more are allowed
        var alnum = 0;
        while (pos < len && alnum < 31) {
            c = subj.charCodeAt(pos);
            if (
                (c >= 48 && c <= 57) ||
                (c >= 65 && c <= 90) ||
                (c >= 97 && c <= 122)
            ) {
                pos++;
                alnum++;
            } else {
                break;
            }
        }
        if (alnum === 0) {
            return false;
        }
    } else {
        return false;
    }
    if (pos >= len || subj.charCodeAt(pos) !== 59 /* ; */) {
        return false;
    }
    pos++;
    this.pos = pos;
    block.appendChild(text(decodeHTMLStrict(subj.slice(start, pos))));
    return true;
};

// Convert a run of hyphens to en/em dashes (smart punctuation).
var replaceDashes = function(chars) {
    var len = chars.length;
    var enCount = 0;
    var emCount = 0;
    if (len % 3 === 0) {
        // If divisible by 3, use all em dashes
        emCount = len / 3;
    } else if (len % 2 === 0) {
        // If divisible by 2, use all en dashes
        enCount = len / 2;
    } else if (len % 3 === 2) {
        // If 2 extra dashes, use en dash for last 2; em dashes for rest
        enCount = 1;
        emCount = (len - 2) / 3;
    } else {
        // Use en dashes for last 4 hyphens; em dashes for rest
        enCount = 2;
        emCount = (len - 4) / 3;
    }
    return "\u2014".repeat(emCount) + "\u2013".repeat(enCount);
};

// Parse a run of ordinary characters, or a single character with
// a special meaning in markdown, as a plain string.
var parseString = function(block) {
    // Equivalent to matching /^[^\n`\[\]\\!<&*_'"]+/m (smart) or
    // /^[^\n`\[\]\\!<&*_]+/m (non-smart), but without slicing the
    // remaining subject or invoking the regexp engine.  Outside smart
    // mode the quote characters are not special at all, so they are
    // kept inside the run: that produces exactly the same rendered
    // literal as the per-quote text nodes parseInline would otherwise
    // append, but with far fewer nodes.
    var subj = this.subject;
    var len = subj.length;
    var startpos = this.pos;
    var pos = startpos;
    var smart = this.options.smart;
    var c;
    if (smart) {
        while (pos < len) {
            c = subj.charCodeAt(pos);
            if (
                c === C_NEWLINE ||
                c === C_BACKTICK ||
                c === C_OPEN_BRACKET ||
                c === C_CLOSE_BRACKET ||
                c === C_BACKSLASH ||
                c === C_BANG ||
                c === C_LESSTHAN ||
                c === C_AMPERSAND ||
                c === C_ASTERISK ||
                c === C_UNDERSCORE ||
                c === C_SINGLEQUOTE ||
                c === C_DOUBLEQUOTE
            ) {
                break;
            }
            pos++;
        }
    } else {
        while (pos < len) {
            c = subj.charCodeAt(pos);
            if (
                c === C_NEWLINE ||
                c === C_BACKTICK ||
                c === C_OPEN_BRACKET ||
                c === C_CLOSE_BRACKET ||
                c === C_BACKSLASH ||
                c === C_BANG ||
                c === C_LESSTHAN ||
                c === C_AMPERSAND ||
                c === C_ASTERISK ||
                c === C_UNDERSCORE
            ) {
                break;
            }
            pos++;
        }
    }
    if (pos === startpos) {
        return false;
    }
    this.pos = pos;
    var m = subj.slice(startpos, pos);
    if (smart) {
        // Only pay for the (global) smart-punctuation regexps when the
        // run can actually contain a match.
        if (m.indexOf("...") !== -1) {
            m = m.replace(reEllipses, "\u2026");
        }
        if (m.indexOf("--") !== -1) {
            m = m.replace(reDash, replaceDashes);
        }
    }
    var node = new Node("text");
    node._literal = m;
    block.appendChild(node);
    return true;
};

// Parse a newline.  If it was preceded by two spaces, return a hard
// line break; otherwise a soft line break.
var parseNewline = function(block) {
    var subj = this.subject;
    var len = subj.length;
    var pos = this.pos + 1; // assume we're at a \n
    this.pos = pos;
    // check previous node for trailing spaces
    var lastc = block._lastChild;
    var lit = lastc !== null && lastc !== undefined && lastc._type === "text"
        ? lastc._literal
        : null;
    var llen = lit === null ? 0 : lit.length;
    if (llen > 0 && lit.charCodeAt(llen - 1) === 32) {
        var hardbreak = llen > 1 && lit.charCodeAt(llen - 2) === 32;
        // equivalent to replace(/ *$/, ""): drop the trailing space run
        var i = llen - 1;
        while (i > 0 && lit.charCodeAt(i - 1) === 32) {
            i--;
        }
        lastc._literal = lit.slice(0, i);
        block.appendChild(new Node(hardbreak ? "linebreak" : "softbreak"));
    } else {
        block.appendChild(new Node("softbreak"));
    }
    // gobble leading spaces in next line
    while (pos < len && subj.charCodeAt(pos) === 32) {
        pos++;
    }
    this.pos = pos;
    return true;
};

// Attempt to parse a link reference, modifying refmap.
var parseReference = function(s, refmap) {
    this.subject = s;
    this.pos = 0;
    var rawlabel;
    var dest;
    var title;
    var matchChars;
    var startpos = this.pos;

    // label:
    matchChars = this.parseLinkLabel();
    if (matchChars === 0) {
        return 0;
    } else {
        rawlabel = this.subject.slice(0, matchChars);
    }

    // colon:
    if (this.peek() === C_COLON) {
        this.pos++;
    } else {
        this.pos = startpos;
        return 0;
    }

    //  link url
    this.spnl();

    dest = this.parseLinkDestination();
    if (dest === null) {
        this.pos = startpos;
        return 0;
    }

    var beforetitle = this.pos;
    this.spnl();
    if (this.pos !== beforetitle) {
        title = this.parseLinkTitle();
    }
    if (title === null) {
        // rewind before spaces
        this.pos = beforetitle;
    }

    // make sure we're at line end:
    var atLineEnd = true;
    if (this.matchHere(reSpaceAtEndOfLineY) === null) {
        if (title === null) {
            atLineEnd = false;
        } else {
            // the potential title we found is not at the line end,
            // but it could still be a legal link reference if we
            // discard the title
            title = null;
            // rewind before spaces
            this.pos = beforetitle;
            // and instead check if the link URL is at the line end
            atLineEnd = this.matchHere(reSpaceAtEndOfLineY) !== null;
        }
    }

    if (!atLineEnd) {
        this.pos = startpos;
        return 0;
    }

    var normlabel = normalizeReference(rawlabel);
    if (normlabel === "") {
        // label must contain non-whitespace characters
        this.pos = startpos;
        return 0;
    }

    if (!refmap[normlabel]) {
        refmap[normlabel] = { destination: dest, title: title === null ? "" : title };
        // The refmap is no longer empty: drop any cached "empty" verdict so
        // the label fast path in parseCloseBracket cannot stay disabled or
        // wrongly enabled.
        this.refmapHasKeys = true;
    }
    return this.pos - startpos;
};

// Parse the next inline element in subject, advancing subject position.
// On success, add the result to block's children and return true.
// On failure, return false.
var parseInline = function(block) {
    var res = false;
    var c = this.peek();
    if (c === -1) {
        return false;
    }
    switch (c) {
        case C_NEWLINE:
            res = this.parseNewline(block);
            break;
        case C_BACKSLASH:
            res = this.parseBackslash(block);
            break;
        case C_BACKTICK:
            res = this.parseBackticks(block);
            break;
        case C_ASTERISK:
        case C_UNDERSCORE:
            res = this.handleDelim(c, block);
            break;
        case C_SINGLEQUOTE:
        case C_DOUBLEQUOTE:
            res = this.options.smart && this.handleDelim(c, block);
            break;
        case C_OPEN_BRACKET:
            res = this.parseOpenBracket(block);
            break;
        case C_BANG:
            res = this.parseBang(block);
            break;
        case C_CLOSE_BRACKET:
            res = this.parseCloseBracket(block);
            break;
        case C_LESSTHAN:
            res = this.parseAutolink(block) || this.parseHtmlTag(block);
            break;
        case C_AMPERSAND:
            res = this.parseEntity(block);
            break;
        default:
            res = this.parseString(block);
            break;
    }
    if (!res) {
        this.pos += 1;
        block.appendChild(text(fromCodePoint(c)));
    }

    return true;
};

// Dispatch and stop tables for the fused text-run fast path below.  A code
// unit in INLINE_SPECIAL must be handled by parseInline; the other two
// tables mirror exactly the two variants of parseString's scanner (quotes
// are ordinary inside a non-smart run but special when smart punctuation
// is on, while they always dispatch through parseInline at a run start).
var INLINE_SPECIAL = new Uint8Array(65536);
var STOP_SMART = new Uint8Array(65536);
var STOP_NONSMART = new Uint8Array(65536);
var SPECIAL_CODES = [
    C_NEWLINE,
    C_BACKSLASH,
    C_BACKTICK,
    C_ASTERISK,
    C_UNDERSCORE,
    C_SINGLEQUOTE,
    C_DOUBLEQUOTE,
    C_OPEN_BRACKET,
    C_BANG,
    C_CLOSE_BRACKET,
    C_LESSTHAN,
    C_AMPERSAND
];
for (var specialIndex = 0; specialIndex < SPECIAL_CODES.length; specialIndex++) {
    var specialCode = SPECIAL_CODES[specialIndex];
    INLINE_SPECIAL[specialCode] = 1;
    STOP_SMART[specialCode] = 1;
    if (specialCode !== C_SINGLEQUOTE && specialCode !== C_DOUBLEQUOTE) {
        STOP_NONSMART[specialCode] = 1;
    }
}

// Parse string content in block into inline children,
// using refmap to resolve references.
var parseInlines = function(block) {
    this.subject = block._string_content.trim();
    this.pos = 0;
    this.delimiters = null;
    this.brackets = null;
    var subj = this.subject;
    var len = subj.length;
    var pos = 0;
    var smart = this.options.smart;
    var stop = smart ? STOP_SMART : STOP_NONSMART;
    var c;
    while (pos < len) {
        c = subj.charCodeAt(pos);
        if (INLINE_SPECIAL[c] !== 0) {
            this.pos = pos;
            this.parseInline(block);
            pos = this.pos;
        } else {
            // Ordinary text run: this is exactly parseString's scan, fused
            // in here so the common case pays neither a method lookup nor
            // a second function call (and no per-character branch chain).
            var startpos = pos;
            pos++;
            while (pos < len) {
                c = subj.charCodeAt(pos);
                if (stop[c] !== 0) {
                    break;
                }
                pos++;
            }
            var m = subj.slice(startpos, pos);
            if (smart) {
                if (m.indexOf("...") !== -1) {
                    m = m.replace(reEllipses, "\u2026");
                }
                if (m.indexOf("--") !== -1) {
                    m = m.replace(reDash, replaceDashes);
                }
            }
            var node = new Node("text");
            node._literal = m;
            block.appendChild(node);
        }
    }
    this.pos = pos;
    block._string_content = null; // allow raw string to be garbage collected
    this.processEmphasis(null);
};

// The InlineParser object.
function InlineParser(options) {
    return {
        subject: "",
        delimiters: null, // used by handleDelim method
        brackets: null,
        pos: 0,
        refmap: {},
        refmapSeen: null, // refmap object the emptiness check refers to
        refmapHasKeys: false,
        match: match,
        matchHere: matchHere,
        peek: peek,
        spnl: spnl,
        parseBackticks: parseBackticks,
        parseBackslash: parseBackslash,
        parseAutolink: parseAutolink,
        parseHtmlTag: parseHtmlTag,
        handleDelim: handleDelim,
        parseLinkTitle: parseLinkTitle,
        parseLinkDestination: parseLinkDestination,
        parseLinkLabel: parseLinkLabel,
        parseOpenBracket: parseOpenBracket,
        parseBang: parseBang,
        parseCloseBracket: parseCloseBracket,
        addBracket: addBracket,
        removeBracket: removeBracket,
        parseEntity: parseEntity,
        parseString: parseString,
        parseNewline: parseNewline,
        parseReference: parseReference,
        parseInline: parseInline,
        processEmphasis: processEmphasis,
        removeDelimiter: removeDelimiter,
        options: options || {},
        parse: parseInlines
    };
}

export default InlineParser;