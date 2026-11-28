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

var unescapeChar = function(s) {
    if (s.charCodeAt(0) === C_BACKSLASH) {
        return s.charAt(1);
    } else {
        return decodeHTMLStrict(s);
    }
};

// Replace entities and backslash escapes with literal characters.
var unescapeString = function(s) {
    if (reBackslashOrAmp.test(s)) {
        return s.replace(reEntityOrEscapedChar, unescapeChar);
    } else {
        return s;
    }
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

// Slow path of escapeXml: `pos` is the index of the first character that
// needs escaping.  reXmlSpecial is global, so a successful test() leaves
// lastIndex just past the next character needing escaping; positions are
// read from there (no exec(), hence no match arrays), and the output is
// built with slices.  Every exit is a failed test(), which per spec sets
// lastIndex back to 0, so no state leaks to the next call.
var escapeXmlSlow = function(s, pos) {
    var result = pos === 0 ? "" : s.slice(0, pos);
    var start = pos;
    var c;
    var next;

    for (;;) {
        c = s.charCodeAt(start);
        result +=
            c === C_AMP
                ? "&amp;"
                : c === C_LT
                  ? "&lt;"
                  : c === C_GT
                    ? "&gt;"
                    : "&quot;";
        if (!reXmlSpecial.test(s)) {
            return result + s.slice(start + 1);
        }
        next = reXmlSpecial.lastIndex - 1;
        result += s.slice(start + 1, next);
        start = next;
    }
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