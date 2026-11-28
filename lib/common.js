"use strict";

import encode from "mdurl/encode.js";
import { decodeHTMLStrict } from "entities";

var C_BACKSLASH = 92;

var ENTITY = "&(?:#x[a-f0-9]{1,6}|#[0-9]{1,7}|[a-z][a-z0-9]{1,31});";

var TAGNAME = "[A-Za-z][A-Za-z0-9-]*";
var ATTRIBUTENAME = "[a-zA-Z_:][a-zA-Z0-9:._-]*";
var UNQUOTEDVALUE = "[^\"'=<>`\\x00-\\x20]+";
var SINGLEQUOTEDVALUE = "'[^']*'";
var DOUBLEQUOTEDVALUE = '"[^"]*"';
var ATTRIBUTEVALUE =
    "(?:" +
    UNQUOTEDVALUE +
    "|" +
    SINGLEQUOTEDVALUE +
    "|" +
    DOUBLEQUOTEDVALUE +
    ")";
var ATTRIBUTEVALUESPEC = "(?:" + "\\s*=" + "\\s*" + ATTRIBUTEVALUE + ")";
var ATTRIBUTE = "(?:" + "\\s+" + ATTRIBUTENAME + ATTRIBUTEVALUESPEC + "?)";
var OPENTAG = "<" + TAGNAME + ATTRIBUTE + "*" + "\\s*/?>";
var CLOSETAG = "</" + TAGNAME + "\\s*[>]";
var HTMLCOMMENT = "<!-->|<!--->|<!--[\\s\\S]*?-->"
var PROCESSINGINSTRUCTION = "[<][?][\\s\\S]*?[?][>]";
var DECLARATION = "<![A-Za-z]+" + "[^>]*>";
var CDATA = "<!\\[CDATA\\[[\\s\\S]*?\\]\\]>";
var HTMLTAG =
    "(?:" +
    OPENTAG +
    "|" +
    CLOSETAG +
    "|" +
    HTMLCOMMENT +
    "|" +
    PROCESSINGINSTRUCTION +
    "|" +
    DECLARATION +
    "|" +
    CDATA +
    ")";
var reHtmlTag = new RegExp("^" + HTMLTAG);

var reBackslashOrAmp = /[\\&]/;

var ESCAPABLE = "[!\"#$%&'()*+,./:;<=>?@[\\\\\\]^_`{|}~-]";

var reEntityOrEscapedChar = new RegExp("\\\\" + ESCAPABLE + "|" + ENTITY, "gi");

var XMLSPECIAL = '[&<>"]';

var reXmlSpecial = new RegExp(XMLSPECIAL, "g");

// Table of the ASCII characters a backslash may escape (ESCAPABLE).
var escapableTable = new Uint8Array(128);
var escapableChars = "!\"#$%&'()*+,./:;<=>?@[\\]^_`{|}~-";
for (var escapableIndex = 0; escapableIndex < escapableChars.length; escapableIndex++) {
    escapableTable[escapableChars.charCodeAt(escapableIndex)] = 1;
}

// If s[i] is "&" and an entity reference (as matched by ENTITY) starts
// there, return the index just past its trailing ";".  Otherwise -1.
// Each branch is a greedy character class with a length cap followed by a
// required ";": a shorter run can only match when the longest one is
// followed by ";", so a plain capped scan is equivalent to backtracking.
var matchEntityEnd = function(s, i, len) {
    var j = i + 1;
    if (j >= len) {
        return -1;
    }
    var c = s.charCodeAt(j);
    var start;
    var h;
    if (c === 35) {
        // "#"
        j += 1;
        if (j >= len) {
            return -1;
        }
        c = s.charCodeAt(j);
        if (c === 120 || c === 88) {
            // "x" or "X": 1-6 hex digits
            j += 1;
            start = j;
            while (j < len && j - start < 6) {
                h = s.charCodeAt(j);
                if (
                    (h >= 48 && h <= 57) ||
                    (h >= 97 && h <= 102) ||
                    (h >= 65 && h <= 70)
                ) {
                    j += 1;
                } else {
                    break;
                }
            }
        } else {
            // 1-7 decimal digits
            start = j;
            while (j < len && j - start < 7) {
                h = s.charCodeAt(j);
                if (h >= 48 && h <= 57) {
                    j += 1;
                } else {
                    break;
                }
            }
        }
        if (j > start && j < len && s.charCodeAt(j) === 59) {
            return j + 1;
        }
        return -1;
    }
    // Named entity: [a-z][a-z0-9]{1,31}, matched case-insensitively.
    start = j;
    while (j < len && j - start < 32) {
        h = s.charCodeAt(j);
        if (
            (h >= 97 && h <= 122) ||
            (h >= 65 && h <= 90) ||
            (j > start && h >= 48 && h <= 57)
        ) {
            j += 1;
        } else {
            break;
        }
    }
    if (j - start >= 2 && j < len && s.charCodeAt(j) === 59) {
        return j + 1;
    }
    return -1;
};

// Replace entities and backslash escapes with literal characters.  The
// no-special-character case (the common one) is a pair of native scans;
// everything else is a single hand-rolled forward pass, keeping the big
// alternating entity regexp and its per-match callback off this hot path.
var unescapeString = function(s) {
    var i = s.indexOf("\\");
    var amp = s.indexOf("&");
    if (i < 0) {
        i = amp;
    } else if (amp >= 0 && amp < i) {
        i = amp;
    }
    if (i < 0) {
        return s;
    }
    var len = s.length;
    var result = i === 0 ? "" : s.slice(0, i);
    var start = i;
    var c;
    var d;
    var end;
    while (i < len) {
        c = s.charCodeAt(i);
        if (c === C_BACKSLASH) {
            if (i + 1 < len) {
                d = s.charCodeAt(i + 1);
                if (d < 128 && escapableTable[d] === 1) {
                    result += s.slice(start, i) + s.charAt(i + 1);
                    i += 2;
                    start = i;
                    continue;
                }
            }
            i += 1;
            continue;
        }
        if (c === 38) {
            end = matchEntityEnd(s, i, len);
            if (end > 0) {
                result += s.slice(start, i) + decodeHTMLStrict(s.slice(i, end));
                i = end;
                start = i;
                continue;
            }
        }
        i += 1;
    }
    return result + s.slice(start);
};

var normalizeURI = function(uri) {
    try {
        return encode(uri);
    } catch (err) {
        return uri;
    }
};

var C_AMP = 38;
var C_LT = 60;
var C_GT = 62;
var C_QUOT = 34;

// Table marking the characters special in XML/HTML: 1 for & < > " and 0
// otherwise.  It spans the whole UTF-16 code-unit range so the scan below
// needs exactly one always-in-bounds load per character, with no separate
// range test (charCodeAt is known to be a uint16, so the bounds check on
// this 65536-entry array folds away).
var xmlSpecialTable = new Uint8Array(65536);
xmlSpecialTable[C_AMP] = 1;
xmlSpecialTable[C_LT] = 1;
xmlSpecialTable[C_GT] = 1;
xmlSpecialTable[C_QUOT] = 1;

// Slow path of escapeXml: `pos` is the index of the first character that
// needs escaping.  One flat forward char-code scan with a local alias of the
// special-character table takes the place of the shared global regexp here
// (no per-special test() calls, no lastIndex bookkeeping); each run between
// specials is copied with one slice and each special character is mapped
// exactly as before.
// reXmlSpecial.lastIndex is reset on entry so the successful fast-path
// test() in escapeXml cannot leak state into the next call.
var escapeXmlSlow = function(s, pos) {
    reXmlSpecial.lastIndex = 0;
    var table = xmlSpecialTable;
    var len = s.length;
    var result = "";
    var start = 0;
    var i = pos;
    var c;

    while (i < len) {
        c = s.charCodeAt(i);
        if (table[c] === 1) {
            result += s.slice(start, i);
            result +=
                c === C_AMP
                    ? "&amp;"
                    : c === C_LT
                      ? "&lt;"
                      : c === C_GT
                        ? "&gt;"
                        : "&quot;";
            start = i + 1;
        }
        i += 1;
    }
    return result + s.slice(start);
};

// Escape the characters that are special in XML/HTML.  The overwhelmingly
// common case is a string with nothing to escape, so that check is kept in
// a tiny function here (cheap to call, easy for the JIT to inline); all the
// work for strings that do need escaping lives in escapeXmlSlow.
var escapeXml = function(s) {
    if (reXmlSpecial.test(s)) {
        return escapeXmlSlow(s, reXmlSpecial.lastIndex - 1);
    }
    // no special characters: test() reset lastIndex to 0
    return s;
};

export {
    unescapeString,
    normalizeURI,
    escapeXml,
    reHtmlTag,
    OPENTAG,
    CLOSETAG,
    ENTITY,
    ESCAPABLE
};