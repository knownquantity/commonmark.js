"use strict";

import Node from "./node.js";
import { unescapeString, OPENTAG, CLOSETAG } from "./common.js";
import InlineParser from "./inlines.js";

var CODE_INDENT = 4;

var C_TAB = 9;
var C_NEWLINE = 10;
var C_CARRIAGE_RETURN = 13;
var C_GREATERTHAN = 62;
var C_LESSTHAN = 60;
var C_SPACE = 32;
var C_OPEN_BRACKET = 91;
var C_HASH = 35;
var C_BACKTICK = 96;
var C_TILDE = 126;
var C_STAR = 42;
var C_PLUS = 43;
var C_MINUS = 45;
var C_UNDERSCORE = 95;
var C_EQUALS = 61;

var reHtmlBlockOpen = [
    /./, // dummy for 0
    /^<(?:script|pre|textarea|style)(?:\s|>|$)/i,
    /^<!--/,
    /^<[?]/,
    /^<![A-Za-z]/,
    /^<!\[CDATA\[/,
    /^<[/]?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[123456]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|section|search|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:\s|[/]?[>]|$)/i,
    new RegExp("^(?:" + OPENTAG + "|" + CLOSETAG + ")\\s*$", "i")
];

var reHtmlBlockClose = [
    /./, // dummy for 0
    /<\/(?:script|pre|textarea|style)>/i,
    /-->/,
    /\?>/,
    />/,
    /\]\]>/
];

// Equivalent to testing /^(?:\*[ \t]*){3,}$|^(?:_[ \t]*){3,}$|^(?:-[ \t]*){3,}$/
// at position start of ln, without allocating a substring.
var isThematicBreak = function(ln, start) {
    var len = ln.length;
    var marker = ln.charCodeAt(start);
    var count = 0;
    for (var i = start; i < len; i++) {
        var c = ln.charCodeAt(i);
        if (c === marker) {
            count++;
        } else if (c !== C_SPACE && c !== C_TAB) {
            return false;
        }
    }
    return count >= 3;
};

var reMaybeSpecial = /^[#`~*+_=<>0-9-]/;

var reNonSpace = /[^ \t\f\v\r\n]/;

var reBulletListMarker = /^[*+-]/;

var reOrderedListMarker = /^(\d{1,9})([.)])/;

var reATXHeadingMarker = /^#{1,6}(?:[ \t]+|$)/;

var reCodeFence = /^`{3,}(?!.*`)|^~{3,}/;

var reClosingCodeFence = /^(?:`{3,}|~{3,})(?=[ \t]*$)/;

var reSetextHeadingLine = /^(?:=+|-+)[ \t]*$/;

var reLineEnding = /\r\n|\n|\r/;

// Returns true if string contains only space characters.
var isBlank = function(s) {
    return !reNonSpace.test(s);
};

var isSpaceOrTab = function(c) {
    return c === C_SPACE || c === C_TAB;
};

// Equivalent to testing /^[#`~*+_=<>0-9-]/ against the rest of the
// current line, but without allocating a substring.
var isMaybeSpecial = function(c) {
    if (c >= 48 && c <= 57) {
        // 0-9
        return true;
    }
    switch (c) {
        case 35: // #
        case 96: // `
        case 126: // ~
        case 42: // *
        case 43: // +
        case 95: // _
        case 61: // =
        case 60: // <
        case 62: // >
        case 45: // -
            return true;
        default:
            return false;
    }
};

var peek = function(ln, pos) {
    if (pos < ln.length) {
        return ln.charCodeAt(pos);
    } else {
        return -1;
    }
};

// DOC PARSER

// These are methods of a Parser object, defined below.

// Returns true if block ends with a blank line.
var endsWithBlankLine = function(block) {
    return block.next &&
        block.sourcepos[1][0] !== block.next.sourcepos[0][0] - 1;
};

// Add a line to the block at the tip.  We assume the tip
// can accept lines -- that check should be done before calling this.
var addLine = function() {
    if (this.partiallyConsumedTab) {
        this.offset += 1; // skip over tab
        // add space characters:
        var charsToTab = 4 - (this.column % 4);
        this.tip._string_content += " ".repeat(charsToTab);
    }
    this.tip._string_content += this.currentLine.slice(this.offset) + "\n";
};

// `blocks[type].canContain(tag)`, inlined: the call site in addChild is
// megamorphic (one target per container type), while these are the only
// block types that can be the tip, and this call site is monomorphic.
var canContain = function(type, tag) {
    switch (type) {
        case "document":
        case "block_quote":
        case "item":
            return tag !== "item";
        case "list":
            return tag === "item";
        default:
            return false;
    }
};

// Give every block node the same hidden class.  The block parser and the
// finalizer then see monomorphic property loads for `_type`, `_open`,
// `_sourcepos`, `_string_content`, `_lastChild`, `_listData`, `_isFenced`
// and friends; without this every block type adds its own fields after
// construction, so those sites turn megamorphic (and a megamorphic load is
// several times the cost of a monomorphic one).
var initBlock = function(node) {
    node._string_content = "";
    node._listData = null;
    node._isFenced = false;
    node._fenceLength = 0;
    node._fenceChar = "";
    node._fenceOffset = 0;
    node._htmlBlockType = 0;
    node.level = 0;
    node.info = "";
    node._literal = null;
    return node;
};

// Add block of type tag as a child of the tip.  If the tip can't
// accept children, close and finalize it and try its parent,
// and so on til we find a block that can accept children.
var addChild = function(tag, offset) {
    // `canContain` inlined over the backing `_type` field (the `type`
    // accessor is a getter): only a list can contain an item, and only a
    // document, block quote or item can contain anything else.
    var tip = this.tip;
    var t = tip._type;
    var lineNumber = this.lineNumber;
    if (tag === "item") {
        while (t !== "list") {
            this.finalize(tip, lineNumber - 1);
            tip = this.tip;
            t = tip._type;
        }
    } else {
        while (t !== "document" && t !== "block_quote" && t !== "item") {
            this.finalize(tip, lineNumber - 1);
            tip = this.tip;
            t = tip._type;
        }
    }

    var newBlock = initBlock(
        new Node(tag, [
            [lineNumber, offset + 1], // offset 0 = column 1
            [0, 0]
        ])
    );
    // `tip.appendChild(newBlock)` inlined: newBlock is freshly constructed,
    // so there is no previous/next sibling to unlink and no need to route
    // through the generic (and no-op `unlink()`-calling) appendChild.
    newBlock._parent = tip;
    var last = tip._lastChild;
    if (last) {
        last._next = newBlock;
        newBlock._prev = last;
        tip._lastChild = newBlock;
    } else {
        tip._firstChild = newBlock;
        tip._lastChild = newBlock;
    }
    this.tip = newBlock;
    return newBlock;
};

// Parse a list marker and return data on the marker (type,
// start, delimiter, bullet character, padding) or null.
var parseListMarker = function(parser, container) {
    var line = parser.currentLine;
    var markerStart = parser.nextNonspace;
    var firstc = line.charCodeAt(markerStart);
    // Only *, +, - or a digit can begin a list marker; bail out before
    // allocating a substring otherwise.
    if (
        parser.indent >= 4 ||
        (firstc !== C_STAR &&
            firstc !== C_PLUS &&
            firstc !== C_MINUS &&
            (firstc < 48 || firstc > 57))
    ) {
        return null;
    }
    var markerLen;
    var bulletChar = null;
    var orderedStart = null;
    var orderedDelimiter = null;
    var nextc;
    var spacesStartCol;
    var spacesStartOffset;
    var c;
    if (firstc === C_STAR || firstc === C_PLUS || firstc === C_MINUS) {
        markerLen = 1;
        // string literals are interned, so no allocation here
        bulletChar = firstc === C_STAR ? "*" : firstc === C_PLUS ? "+" : "-";
    } else {
        // ordered marker: one to nine digits followed by "." or ")"
        var lineLength = line.length;
        var i = markerStart;
        var digits = 0;
        var num = 0;
        while (i < lineLength && digits < 9) {
            c = line.charCodeAt(i);
            if (c < 48 || c > 57) {
                break;
            }
            num = num * 10 + (c - 48);
            i++;
            digits++;
        }
        if (digits === 0) {
            return null;
        }
        c = line.charCodeAt(i);
        if (c !== 46 && c !== 41) {
            // not "." or ")"
            return null;
        }
        if (container.type === "paragraph" && num !== 1) {
            return null;
        }
        markerLen = digits + 1;
        orderedStart = num;
        orderedDelimiter = c === 46 ? "." : ")";
    }
    // make sure we have spaces after
    nextc = peek(line, markerStart + markerLen);
    if (!(nextc === -1 || nextc === C_TAB || nextc === C_SPACE)) {
        return null;
    }

    // if it interrupts paragraph, make sure first line isn't blank
    // (equivalent to /[^ \t\f\v\r\n]/ on the rest of the line)
    if (container.type === "paragraph") {
        var j = markerStart + markerLen;
        var len = line.length;
        var notBlank = false;
        while (j < len) {
            c = line.charCodeAt(j);
            if (
                c !== C_SPACE &&
                c !== C_TAB &&
                c !== 12 && // form feed
                c !== 11 && // vertical tab
                c !== C_CARRIAGE_RETURN &&
                c !== C_NEWLINE
            ) {
                notBlank = true;
                break;
            }
            j++;
        }
        if (!notBlank) {
            return null;
        }
    }

    var data = {
        type: bulletChar === null ? "ordered" : "bullet",
        tight: true, // lists are tight by default
        bulletChar: bulletChar,
        start: orderedStart,
        delimiter: orderedDelimiter,
        padding: null,
        markerOffset: parser.indent
    };

    // we've got a match! advance offset and calculate padding
    parser.advanceNextNonspace(); // to start of marker
    parser.advanceOffset(markerLen, true); // to end of marker
    spacesStartCol = parser.column;
    spacesStartOffset = parser.offset;
    do {
        parser.advanceOffset(1, true);
        nextc = peek(parser.currentLine, parser.offset);
    } while (parser.column - spacesStartCol < 5 && isSpaceOrTab(nextc));
    var blank_item = peek(parser.currentLine, parser.offset) === -1;
    var spaces_after_marker = parser.column - spacesStartCol;
    if (spaces_after_marker >= 5 || spaces_after_marker < 1 || blank_item) {
        data.padding = markerLen + 1;
        parser.column = spacesStartCol;
        parser.offset = spacesStartOffset;
        if (isSpaceOrTab(peek(parser.currentLine, parser.offset))) {
            parser.advanceOffset(1, true);
        }
    } else {
        data.padding = markerLen + spaces_after_marker;
    }
    return data;
};

// Returns true if the two list items are of the same type,
// with the same delimiter and bullet character.  This is used
// in agglomerating list items into lists.
var listsMatch = function(list_data, item_data) {
    return (
        list_data.type === item_data.type &&
        list_data.delimiter === item_data.delimiter &&
        list_data.bulletChar === item_data.bulletChar
    );
};

// Finalize and close any unmatched blocks.
var closeUnmatchedBlocks = function() {
    if (!this.allClosed) {
        // finalize any blocks not matched
        while (this.oldtip !== this.lastMatchedContainer) {
            var parent = this.oldtip._parent;
            this.finalize(this.oldtip, this.lineNumber - 1);
            this.oldtip = parent;
        }
        this.allClosed = true;
    }
};

// Remove link reference definitions from the paragraphs collected during
// block finalization.  Link reference definitions can only appear at the
// beginning of a paragraph, and paragraphs are finalized in document order,
// so visiting just those paragraphs whose content begins with `[` is
// equivalent to walking the whole block tree -- without allocating a walker
// event object per node.
var removeLinkReferenceDefinitions = function(parser, candidates) {
    var len = candidates.length;
    for (var k = 0; k < len; k++) {
        var node = candidates[k];
        var pos;
        var hasReferenceDefs = false;

        // Try parsing the beginning as link reference definitions;
        // Note that link reference definitions must be the beginning of a
        // paragraph node since link reference definitions cannot interrupt
        // paragraphs.
        while (
            peek(node._string_content, 0) === C_OPEN_BRACKET &&
                (pos = parser.inlineParser.parseReference(
                    node._string_content,
                    parser.refmap
                ))
        ) {
            const removedText = node._string_content.slice(0, pos);

            node._string_content = node._string_content.slice(pos);
            hasReferenceDefs = true;

            // -1 for final newline: count the newlines without splitting
            // the removed text into an array of lines.
            var newlines = 0;
            var i = removedText.indexOf("\n");
            while (i !== -1) {
                newlines++;
                i = removedText.indexOf("\n", i + 1);
            }
            node.sourcepos[0][0] += newlines;
        }
        if (hasReferenceDefs && isBlank(node._string_content)) {
            node.unlink();
        }
    }
};

// 'finalize' is run when the block is closed.
// 'continue' is run to check whether the block is continuing
// at a certain line and offset (e.g. whether a block quote
// contains a `>`.  It returns 0 for matched, 1 for not matched,
// and 2 for "we've dealt with this line completely, go to next."
var blocks = {
    document: {
        continue: function() {
            return 0;
        },
        finalize: function(parser, block) {
            // Only paragraphs whose content begins with `[` can hold link
            // reference definitions; block finalization records whether any
            // exist, so most documents skip the whole-tree walk below.
            if (parser.hasRefCandidates) {
                removeLinkReferenceDefinitions(parser, block);
            }
            return;
        },
        canContain: function(t) {
            return t !== "item";
        },
        acceptsLines: false
    },
    list: {
        continue: function() {
            return 0;
        },
        finalize: function(parser, block) {
            var item = block._firstChild;
            while (item) {
                // check for non-final list item ending with blank line:
                if (item._next && endsWithBlankLine(item)) {
                    block._listData.tight = false;
                    break;
                }
                // recurse into children of list item, to see if there are
                // spaces between any of them:
                var subitem = item._firstChild;
                while (subitem) {
                    if (
                        subitem._next &&
                        endsWithBlankLine(subitem)
                    ) {
                        block._listData.tight = false;
                        break;
                    }
                    subitem = subitem._next;
                }
                item = item._next;
            }
            block.sourcepos[1] = block._lastChild.sourcepos[1];
        },
        canContain: function(t) {
            return t === "item";
        },
        acceptsLines: false
    },
    block_quote: {
        continue: function(parser) {
            var ln = parser.currentLine;
            if (
                !parser.indented &&
                peek(ln, parser.nextNonspace) === C_GREATERTHAN
            ) {
                parser.advanceNextNonspace();
                parser.advanceOffset(1, false);
                if (isSpaceOrTab(peek(ln, parser.offset))) {
                    parser.advanceOffset(1, true);
                }
            } else {
                return 1;
            }
            return 0;
        },
        finalize: function() {
            return;
        },
        canContain: function(t) {
            return t !== "item";
        },
        acceptsLines: false
    },
    item: {
        continue: function(parser, container) {
            if (parser.blank) {
                if (container._firstChild == null) {
                    // Blank line after empty list item
                    return 1;
                } else {
                    parser.advanceNextNonspace();
                }
            } else if (
                parser.indent >=
                container._listData.markerOffset + container._listData.padding
            ) {
                parser.advanceOffset(
                    container._listData.markerOffset +
                        container._listData.padding,
                    true
                );
            } else {
                return 1;
            }
            return 0;
        },
        finalize: function(parser, block) {
            if (block._lastChild) {
                block.sourcepos[1] = block._lastChild.sourcepos[1];
            } else {
                // Empty list item
                block.sourcepos[1][0] = block.sourcepos[0][0];
                block.sourcepos[1][1] =
                    block._listData.markerOffset + block._listData.padding;
            }

            return;
        },
        canContain: function(t) {
            return t !== "item";
        },
        acceptsLines: false
    },
    heading: {
        continue: function() {
            // a heading can never container > 1 line, so fail to match:
            return 1;
        },
        finalize: function(parser, block) {
            // inline content is parsed once block parsing is done; collect
            // the node now rather than walking the whole tree afterwards.
            parser.pendingInlines.push(block);
        },
        canContain: function() {
            return false;
        },
        acceptsLines: false
    },
    thematic_break: {
        continue: function() {
            // a thematic break can never container > 1 line, so fail to match:
            return 1;
        },
        finalize: function() {
            return;
        },
        canContain: function() {
            return false;
        },
        acceptsLines: false
    },
    code_block: {
        continue: function(parser, container) {
            var ln = parser.currentLine;
            var indent = parser.indent;
            if (container._isFenced) {
                // fenced
                var match =
                    indent <= 3 &&
                    ln.charAt(parser.nextNonspace) === container._fenceChar &&
                    ln.slice(parser.nextNonspace).match(reClosingCodeFence);
                if (match && match[0].length >= container._fenceLength) {
                    // closing fence - we're at end of line, so we can return
                    parser.lastLineLength =
                        parser.offset + indent + match[0].length;
                    parser.finalize(container, parser.lineNumber);
                    return 2;
                } else {
                    // skip optional spaces of fence offset
                    var i = container._fenceOffset;
                    while (i > 0 && isSpaceOrTab(peek(ln, parser.offset))) {
                        parser.advanceOffset(1, true);
                        i--;
                    }
                }
            } else {
                // indented
                if (indent >= CODE_INDENT) {
                    parser.advanceOffset(CODE_INDENT, true);
                } else if (parser.blank) {
                    parser.advanceNextNonspace();
                } else {
                    return 1;
                }
            }
            return 0;
        },
        finalize: function(parser, block) {
            if (block._isFenced) {
                // fenced
                // first line becomes info string
                var content = block._string_content;
                var newlinePos = content.indexOf("\n");
                var firstLine = content.slice(0, newlinePos);
                var rest = content.slice(newlinePos + 1);
                block.info = unescapeString(firstLine.trim());
                block._literal = rest;
            } else {
                // indented
                var lines = block._string_content.split("\n");
                // Note that indented code block cannot be empty, so
                // lines.length cannot be zero.
                while (/^[ \t]*$/.test(lines[lines.length - 1])) {
                    lines.pop();
                }
                block._literal = lines.join("\n") + "\n";
                block.sourcepos[1][0] =
                    block.sourcepos[0][0] + lines.length - 1;
                block.sourcepos[1][1] =
                    block.sourcepos[0][1] + lines[lines.length - 1].length - 1;
            }
            block._string_content = null; // allow GC
        },
        canContain: function() {
            return false;
        },
        acceptsLines: true
    },
    html_block: {
        continue: function(parser, container) {
            return parser.blank &&
                (container._htmlBlockType === 6 ||
                    container._htmlBlockType === 7)
                ? 1
                : 0;
        },
        finalize: function(parser, block) {
            block._literal = block._string_content.replace(/\n$/, '');
            block._string_content = null; // allow GC
        },
        canContain: function() {
            return false;
        },
        acceptsLines: true
    },
    paragraph: {
        continue: function(parser) {
            return parser.blank ? 1 : 0;
        },
        finalize: function(parser, block) {
            if (block._string_content.charCodeAt(0) === C_OPEN_BRACKET) {
                parser.hasRefCandidates = true;
            }
            parser.pendingInlines.push(block);
        },
        canContain: function() {
            return false;
        },
        acceptsLines: true
    }
};

// block start functions.  Return values:
// 0 = no match
// 1 = matched container, keep going
// 2 = matched leaf, no more block starts
var blockStarts = [
    // block quote
    function(parser) {
        if (
            !parser.indented &&
            peek(parser.currentLine, parser.nextNonspace) === C_GREATERTHAN
        ) {
            parser.advanceNextNonspace();
            parser.advanceOffset(1, false);
            // optional following space
            if (isSpaceOrTab(peek(parser.currentLine, parser.offset))) {
                parser.advanceOffset(1, true);
            }
            parser.closeUnmatchedBlocks();
            parser.addChild("block_quote", parser.nextNonspace);
            return 1;
        } else {
            return 0;
        }
    },

    // ATX heading
    function(parser) {
        var match;
        if (
            !parser.indented &&
            parser.currentLine.charCodeAt(parser.nextNonspace) === C_HASH &&
            (match = parser.currentLine
                .slice(parser.nextNonspace)
                .match(reATXHeadingMarker))
        ) {
            parser.advanceNextNonspace();
            parser.advanceOffset(match[0].length, false);
            parser.closeUnmatchedBlocks();
            var container = parser.addChild("heading", parser.nextNonspace);
            container.level = match[0].trim().length; // number of #s
            // remove trailing ###s:
            container._string_content = parser.currentLine
                .slice(parser.offset)
                .replace(/^[ \t]*#+[ \t]*$/, "")
                .replace(/[ \t]+#+[ \t]*$/, "");
            parser.advanceOffset(parser.currentLine.length - parser.offset);
            return 2;
        } else {
            return 0;
        }
    },

    // Fenced code block
    function(parser) {
        var match;
        var c = parser.currentLine.charCodeAt(parser.nextNonspace);
        if (
            !parser.indented &&
            (c === C_BACKTICK || c === C_TILDE) &&
            (match = parser.currentLine
                .slice(parser.nextNonspace)
                .match(reCodeFence))
        ) {
            var fenceLength = match[0].length;
            parser.closeUnmatchedBlocks();
            var container = parser.addChild("code_block", parser.nextNonspace);
            container._isFenced = true;
            container._fenceLength = fenceLength;
            container._fenceChar = match[0][0];
            container._fenceOffset = parser.indent;
            parser.advanceNextNonspace();
            parser.advanceOffset(fenceLength, false);
            return 2;
        } else {
            return 0;
        }
    },

    // HTML block
    function(parser, container) {
        if (
            !parser.indented &&
            peek(parser.currentLine, parser.nextNonspace) === C_LESSTHAN
        ) {
            var s = parser.currentLine.slice(parser.nextNonspace);
            var blockType;

            for (blockType = 1; blockType <= 7; blockType++) {
                if (
                    reHtmlBlockOpen[blockType].test(s) &&
                    (blockType < 7 || (container.type !== "paragraph" &&
                     !(!parser.allClosed && !parser.blank &&
                       parser.tip.type === "paragraph") // maybe lazy
                    ))
                ) {
                    parser.closeUnmatchedBlocks();
                    // We don't adjust parser.offset;
                    // spaces are part of the HTML block:
                    var b = parser.addChild("html_block", parser.offset);
                    b._htmlBlockType = blockType;
                    return 2;
                }
            }
        }

        return 0;
    },

    // Setext heading
    function(parser, container) {
        var match;
        var c = parser.currentLine.charCodeAt(parser.nextNonspace);
        if (
            !parser.indented &&
            (c === C_EQUALS || c === C_MINUS) &&
            container.type === "paragraph" &&
            (match = parser.currentLine
                .slice(parser.nextNonspace)
                .match(reSetextHeadingLine))
        ) {
            parser.closeUnmatchedBlocks();
            // resolve reference link definitiosn
            var pos;
            while (
                peek(container._string_content, 0) === C_OPEN_BRACKET &&
                (pos = parser.inlineParser.parseReference(
                    container._string_content,
                    parser.refmap
                ))
            ) {
                container._string_content = container._string_content.slice(
                    pos
                );
            }
            if (container._string_content.length > 0) {
                var heading = initBlock(
                    new Node("heading", container.sourcepos)
                );
                heading.level = match[0][0] === "=" ? 1 : 2;
                heading._string_content = container._string_content;
                container.insertAfter(heading);
                container.unlink();
                parser.tip = heading;
                parser.advanceOffset(
                    parser.currentLine.length - parser.offset,
                    false
                );
                return 2;
            } else {
                return 0;
            }
        } else {
            return 0;
        }
    },

    // thematic break
    function(parser) {
        var c = parser.currentLine.charCodeAt(parser.nextNonspace);
        if (
            !parser.indented &&
            (c === C_STAR || c === C_MINUS || c === C_UNDERSCORE) &&
            isThematicBreak(parser.currentLine, parser.nextNonspace)
        ) {
            parser.closeUnmatchedBlocks();
            parser.addChild("thematic_break", parser.nextNonspace);
            parser.advanceOffset(
                parser.currentLine.length - parser.offset,
                false
            );
            return 2;
        } else {
            return 0;
        }
    },

    // list item
    function(parser, container) {
        var data;

        if (
            (!parser.indented || container.type === "list") &&
            (data = parseListMarker(parser, container))
        ) {
            parser.closeUnmatchedBlocks();

            // add the list if needed
            if (
                parser.tip.type !== "list" ||
                !listsMatch(container._listData, data)
            ) {
                container = parser.addChild("list", parser.nextNonspace);
                container._listData = data;
            }

            // add the list item
            container = parser.addChild("item", parser.nextNonspace);
            container._listData = data;
            return 1;
        } else {
            return 0;
        }
    },

    // indented code block
    function(parser) {
        if (
            parser.indented &&
            parser.tip.type !== "paragraph" &&
            !parser.blank
        ) {
            // indented code
            parser.advanceOffset(CODE_INDENT, true);
            parser.closeUnmatchedBlocks();
            parser.addChild("code_block", parser.offset);
            return 2;
        } else {
            return 0;
        }
    }
];

var advanceOffset = function(count, columns) {
    var currentLine = this.currentLine;
    var lineLength = currentLine.length;
    var charsToTab, charsToAdvance;
    var c;
    while (count > 0 && this.offset < lineLength) {
        c = currentLine.charCodeAt(this.offset);
        if (c === C_TAB) {
            charsToTab = 4 - (this.column % 4);
            if (columns) {
                this.partiallyConsumedTab = charsToTab > count;
                charsToAdvance = charsToTab > count ? count : charsToTab;
                this.column += charsToAdvance;
                this.offset += this.partiallyConsumedTab ? 0 : 1;
                count -= charsToAdvance;
            } else {
                this.partiallyConsumedTab = false;
                this.column += charsToTab;
                this.offset += 1;
                count -= 1;
            }
        } else {
            this.partiallyConsumedTab = false;
            this.offset += 1;
            this.column += 1; // assume ascii; block starts are ascii
            count -= 1;
        }
    }
};

var advanceNextNonspace = function() {
    this.offset = this.nextNonspace;
    this.column = this.nextNonspaceColumn;
    this.partiallyConsumedTab = false;
};

var findNextNonspace = function() {
    var currentLine = this.currentLine;
    var len = currentLine.length;
    var i = this.offset;
    var cols = this.column;
    var blank = true;
    var c;

    while (i < len) {
        c = currentLine.charCodeAt(i);
        if (c === C_SPACE) {
            i++;
            cols++;
        } else if (c === C_TAB) {
            i++;
            cols += 4 - (cols % 4);
        } else {
            blank = c === C_NEWLINE || c === C_CARRIAGE_RETURN;
            break;
        }
    }
    this.blank = blank;
    this.nextNonspace = i;
    this.nextNonspaceColumn = cols;
    this.indent = this.nextNonspaceColumn - this.column;
    this.indented = this.indent >= CODE_INDENT;
};

// Analyze a line of text and update the document appropriately.
// We parse markdown text by calling this on each line of input,
// then finalizing the document.
var incorporateLine = function(ln) {
    var t;

    var container = this.doc;
    this.oldtip = this.tip;
    this.offset = 0;
    this.column = 0;
    this.blank = false;
    this.partiallyConsumedTab = false;
    this.lineNumber += 1;

    this.currentLine = ln;

    // findNextNonspace()'s result depends only on (currentLine, offset,
    // column).  Every inlined continue handler below that moves the offset
    // clears this flag, so the container loop and the block-start loop
    // share one scan instead of re-comparing three fields per iteration.
    var nnValid = false;

    // For each containing block, try to parse the associated line start.
    // Bail out on failure: container will point to the last matching block.
    var lastChild;
    var cont;
    var inner;
    var match;
    while ((lastChild = container._lastChild) && lastChild._open) {
        container = lastChild;

        if (!nnValid) {
            this.findNextNonspace();
            nnValid = true;
        }

        // `this.blocks[container._type].continue(this, container)` inlined:
        // one string switch instead of a keyed block lookup plus a
        // megamorphic call per open container per line.
        switch (container._type) {
            case "paragraph":
                cont = this.blank ? 1 : 0;
                break;
            case "document":
            case "list":
                cont = 0;
                break;
            case "block_quote":
                if (
                    !this.indented &&
                    peek(ln, this.nextNonspace) === C_GREATERTHAN
                ) {
                    this.advanceNextNonspace();
                    this.advanceOffset(1, false);
                    if (isSpaceOrTab(peek(ln, this.offset))) {
                        this.advanceOffset(1, true);
                    }
                    nnValid = false;
                    cont = 0;
                } else {
                    cont = 1;
                }
                break;
            case "item":
                if (this.blank) {
                    if (container._firstChild == null) {
                        // Blank line after empty list item
                        cont = 1;
                    } else {
                        this.advanceNextNonspace();
                        nnValid = false;
                        cont = 0;
                    }
                } else if (
                    this.indent >=
                    container._listData.markerOffset +
                        container._listData.padding
                ) {
                    this.advanceOffset(
                        container._listData.markerOffset +
                            container._listData.padding,
                        true
                    );
                    nnValid = false;
                    cont = 0;
                } else {
                    cont = 1;
                }
                break;
            case "heading":
            case "thematic_break":
                // these can never span more than one line, so fail to match
                cont = 1;
                break;
            case "code_block":
                if (container._isFenced) {
                    // fenced
                    inner = this.indent;
                    match =
                        inner <= 3 &&
                        ln.charAt(this.nextNonspace) === container._fenceChar &&
                        ln.slice(this.nextNonspace).match(reClosingCodeFence);
                    if (match && match[0].length >= container._fenceLength) {
                        // closing fence - we're at end of line, so we can return
                        this.lastLineLength =
                            this.offset + inner + match[0].length;
                        this.finalize(container, this.lineNumber);
                        return;
                    }
                    // skip optional spaces of fence offset
                    inner = container._fenceOffset;
                    while (inner > 0 && isSpaceOrTab(peek(ln, this.offset))) {
                        this.advanceOffset(1, true);
                        inner--;
                    }
                    nnValid = false;
                    cont = 0;
                } else if (this.indent >= CODE_INDENT) {
                    // indented
                    this.advanceOffset(CODE_INDENT, true);
                    nnValid = false;
                    cont = 0;
                } else if (this.blank) {
                    this.advanceNextNonspace();
                    nnValid = false;
                    cont = 0;
                } else {
                    cont = 1;
                }
                break;
            case "html_block":
                cont =
                    this.blank &&
                    (container._htmlBlockType === 6 ||
                        container._htmlBlockType === 7)
                        ? 1
                        : 0;
                break;
            default:
                cont = this.blocks[container._type].continue(this, container);
                if (cont === 2) {
                    // end of line for fenced code close
                    return;
                }
                nnValid = false;
                break;
        }
        if (cont !== 0) {
            container = container._parent; // back up to last matching block
            break;
        }
    }

    this.allClosed = container === this.oldtip;
    this.lastMatchedContainer = container;

    var ctype = container._type;
    // only code blocks and HTML blocks accept lines but cannot contain
    // other blocks; paragraphs accept lines too but are handled below
    var matchedLeaf = ctype === "code_block" || ctype === "html_block";
    var starts = this.blockStarts;
    // Unless last matched container is a code block, try new container starts,
    // adding children to the last matched container:
    while (!matchedLeaf) {
        if (!nnValid) {
            this.findNextNonspace();
            nnValid = true;
        }

        var c0 = ln.charCodeAt(this.nextNonspace);
        // this is a little performance optimization: only a handful of
        // characters can begin a block, so bail out cheaply otherwise.
        if (!this.indented && !isMaybeSpecial(c0)) {
            this.advanceNextNonspace();
            break;
        }

        // Dispatch on the first non-space character rather than trying all
        // eight block starts in order: each of those characters can only
        // begin certain block types, and the candidates are tried in the
        // same relative order as the `blockStarts` array, so the first
        // match is unchanged.  The fixed-index call sites are monomorphic,
        // where the old `starts[i](...)` loop call site was not.
        var res;
        if (this.indented) {
            // no non-indented block start can match here; only a new item
            // of the enclosing list or an indented code block can begin.
            res = container._type === "list" ? starts[6](this, container) : 0;
            if (res === 0) {
                res = starts[7](this);
            }
        } else {
            switch (c0) {
                case C_GREATERTHAN:
                    res = starts[0](this);
                    break;
                case C_HASH:
                    res = starts[1](this);
                    break;
                case C_BACKTICK:
                case C_TILDE:
                    res = starts[2](this);
                    break;
                case C_LESSTHAN:
                    res = starts[3](this, container);
                    break;
                case C_EQUALS:
                    res = starts[4](this, container);
                    break;
                case C_MINUS:
                    res = starts[4](this, container);
                    if (res === 0) {
                        res = starts[5](this);
                    }
                    if (res === 0) {
                        res = starts[6](this, container);
                    }
                    break;
                case C_STAR:
                    res = starts[5](this);
                    if (res === 0) {
                        res = starts[6](this, container);
                    }
                    break;
                case C_UNDERSCORE:
                    res = starts[5](this);
                    break;
                case C_PLUS:
                    res = starts[6](this, container);
                    break;
                default:
                    // only a digit is left, which can begin an ordered list
                    res = starts[6](this, container);
                    break;
            }
        }

        if (res === 0) {
            // nothing matched
            this.advanceNextNonspace();
            break;
        }
        container = this.tip;
        // a block start consumed input; rescan on the next iteration
        nnValid = false;
        if (res === 2) {
            matchedLeaf = true;
        }
    }

    // What remains at the offset is a text line.  Add the text to the
    // appropriate container.

    // First check for a lazy paragraph continuation:
    if (!this.allClosed && !this.blank && this.tip._type === "paragraph") {
        // lazy paragraph continuation
        this.addLine();
    } else {
        // not a lazy continuation

        // finalize any blocks not matched
        if (!this.allClosed) {
            this.closeUnmatchedBlocks();
        }

        t = container._type;

        if (t === "paragraph" || t === "code_block" || t === "html_block") {
            this.addLine();
            // if HtmlBlock, check for end condition
            if (
                t === "html_block" &&
                container._htmlBlockType >= 1 &&
                container._htmlBlockType <= 5 &&
                reHtmlBlockClose[container._htmlBlockType].test(
                    this.currentLine.slice(this.offset)
                )
            ) {
                this.lastLineLength = ln.length;
                this.finalize(container, this.lineNumber);
            }
        } else if (this.offset < ln.length && !this.blank) {
            // create paragraph container for line
            container = this.addChild("paragraph", this.offset);
            this.advanceNextNonspace();
            this.addLine();
        }
    }
    this.lastLineLength = ln.length;
};

// Finalize a block.  Close it and do any necessary postprocessing,
// e.g. creating string_content from strings, setting the 'tight'
// or 'loose' status of a list, and parsing the beginnings
// of paragraphs for reference definitions.  Reset the tip to the
// parent of the closed block.
//
// The per-type work is inlined in a switch rather than going through
// `this.blocks[type].finalize`: that call site has one target per block
// type, so it is megamorphic (and hidden-class-cache missing) on every
// closed block, while the string cases below compare interned strings.
var finalize = function(block, lineNumber) {
    var above = block._parent;
    // `sourcepos` is exposed through a Node accessor; work with the
    // backing array directly and mutate the end position in place -- the
    // array is allocated fresh in addChild and no already-finalized block
    // is ever mutated again by its parent, so this saves both the accessor
    // calls and one allocation per block.
    var sourcepos = block._sourcepos;
    var end = sourcepos[1];
    var lastLineLength = this.lastLineLength;
    block._open = false;

    var content, item, subitem, next, newlinePos, lineStart, newlineCount, q;
    var lastChild, childEnd;
    // Ordered by frequency: paragraphs and list items dominate, and V8
    // lowers a string switch into sequential comparisons.  The default end
    // position is only stored by the cases that actually keep it: item,
    // list and indented code blocks derive their own, so they skip the two
    // stores entirely instead of overwriting them a few lines later.
    switch (block._type) {
        case "paragraph":
            if (block._string_content.charCodeAt(0) === C_OPEN_BRACKET) {
                // this paragraph may begin with link reference definitions;
                // collect it so the document step only visits these nodes
                this.hasRefCandidates = true;
                this.refCandidates.push(block);
            }
            this.pendingInlines.push(block);
            end[0] = lineNumber;
            end[1] = lastLineLength;
            break;
        case "item":
            lastChild = block._lastChild;
            if (lastChild) {
                childEnd = lastChild._sourcepos[1];
                end[0] = childEnd[0];
                end[1] = childEnd[1];
            } else {
                // Empty list item
                end[0] = sourcepos[0][0];
                end[1] =
                    block._listData.markerOffset + block._listData.padding;
            }
            break;
        case "list":
            item = block._firstChild;
            checkList: while (item) {
                // check for non-final list item ending with blank line:
                // (this is endsWithBlankLine, inlined over the internal
                // link fields)
                next = item._next;
                if (
                    next &&
                    item._sourcepos[1][0] !== next._sourcepos[0][0] - 1
                ) {
                    block._listData.tight = false;
                    break;
                }
                // recurse into children of list item, to see if there are
                // spaces between any of them; once the list is loose there
                // is nothing left to determine
                subitem = item._firstChild;
                while (subitem) {
                    next = subitem._next;
                    if (
                        next &&
                        subitem._sourcepos[1][0] !== next._sourcepos[0][0] - 1
                    ) {
                        block._listData.tight = false;
                        break checkList;
                    }
                    subitem = subitem._next;
                }
                item = item._next;
            }
            childEnd = block._lastChild._sourcepos[1];
            end[0] = childEnd[0];
            end[1] = childEnd[1];
            break;
        case "heading":
            // inline content is parsed once block parsing is done; collect
            // the node now rather than walking the whole tree afterwards.
            this.pendingInlines.push(block);
            end[0] = lineNumber;
            end[1] = lastLineLength;
            break;
        case "code_block":
            content = block._string_content;
            if (block._isFenced) {
                // fenced
                // first line becomes info string
                newlinePos = content.indexOf("\n");
                block.info = unescapeString(
                    content.slice(0, newlinePos).trim()
                );
                block._literal = content.slice(newlinePos + 1);
                end[0] = lineNumber;
                end[1] = lastLineLength;
            } else {
                // indented: drop the trailing blank lines without splitting
                // the content into an array of lines.  Every added line ends
                // with "\n", and an indented code block always contains at
                // least one non-blank line.
                var n = content.length;
                var i = n - 1;
                var c;
                while (i >= 0) {
                    c = content.charCodeAt(i);
                    if (c !== C_SPACE && c !== C_TAB && c !== C_NEWLINE) {
                        break;
                    }
                    i--;
                }
                // i: last character of the last non-blank line
                newlinePos = content.indexOf("\n", i);
                block._literal =
                    newlinePos + 1 === n
                        ? content
                        : content.slice(0, newlinePos + 1);
                lineStart = content.lastIndexOf("\n", i) + 1;
                // lines kept == newlines in _literal (it ends with one)
                newlineCount = 0;
                q = content.indexOf("\n");
                while (q !== -1 && q <= newlinePos) {
                    newlineCount++;
                    q = content.indexOf("\n", q + 1);
                }
                end[0] = sourcepos[0][0] + newlineCount - 1;
                end[1] = sourcepos[0][1] + newlinePos - lineStart - 1;
            }
            block._string_content = null; // allow GC
            break;
        case "html_block":
            content = block._string_content;
            // strip a single trailing newline
            block._literal =
                content.charCodeAt(content.length - 1) === C_NEWLINE
                    ? content.slice(0, -1)
                    : content;
            block._string_content = null; // allow GC
            end[0] = lineNumber;
            end[1] = lastLineLength;
            break;
        case "document":
            if (this.refCandidates.length > 0) {
                removeLinkReferenceDefinitions(this, this.refCandidates);
                // the parser is reused across documents: never carry
                // candidates over to the next parse
                this.refCandidates.length = 0;
            }
            end[0] = lineNumber;
            end[1] = lastLineLength;
            break;
        default:
            // thematic_break, block_quote: the generic end position
            end[0] = lineNumber;
            end[1] = lastLineLength;
            break;
    }

    this.tip = above;
};

// Walk through a block & children recursively, parsing string content
// into inline content where appropriate.
var processInlines = function() {
    this.inlineParser.refmap = this.refmap;
    this.inlineParser.options = this.options;
    var pending = this.pendingInlines;
    var len = pending.length;
    var node;
    for (var i = 0; i < len; i++) {
        node = pending[i];
        // paragraphs made up solely of link reference definitions have
        // already been unlinked; they render nothing, so skip them
        if (node._parent) {
            this.inlineParser.parse(node);
        }
    }
};

var Document = function() {
    return initBlock(
        new Node("document", [
            [1, 1],
            [0, 0]
        ])
    );
};

// The main parsing function.  Returns a parsed document AST.
var parse = function(input) {
    this.doc = new Document();
    this.tip = this.doc;
    this.refmap = {};
    this.pendingInlines = [];
    this.hasRefCandidates = false;
    this.lineNumber = 0;
    this.lastLineLength = 0;
    this.offset = 0;
    this.column = 0;
    this.lastMatchedContainer = this.doc;
    this.currentLine = "";
    var time = this.options.time;
    if (time) {
        console.time("preparing input");
    }
    // replace NUL characters for security, once per document rather
    // than once per line
    if (input.indexOf("\u0000") !== -1) {
        input = input.replace(/\0/g, "\uFFFD");
    }
    if (time) {
        console.timeEnd("preparing input");
    }
    if (time) {
        console.time("block parsing");
    }
    var len;
    var inputLength = input.length;
    var lastChar = input.charCodeAt(inputLength - 1);
    var i;
    var start;
    if (input.indexOf("\r") === -1) {
        // No carriage returns: walk the "\n"-separated lines without
        // allocating an array that holds every line of the document.
        var newlineCount = 0;
        start = 0;
        while ((i = input.indexOf("\n", start)) !== -1) {
            this.incorporateLine(input.slice(start, i));
            newlineCount++;
            start = i + 1;
        }
        if (start < inputLength) {
            this.incorporateLine(input.slice(start));
        } else if (lastChar !== C_NEWLINE) {
            this.incorporateLine("");
        }
        len = newlineCount + (lastChar === C_NEWLINE ? 0 : 1);
    } else {
        var lines = input.split(reLineEnding);
        len = lines.length;
        if (lastChar === C_NEWLINE) {
            // ignore last blank line created by final newline
            len -= 1;
        }
        for (i = 0; i < len; i++) {
            this.incorporateLine(lines[i]);
        }
    }
    while (this.tip) {
        this.finalize(this.tip, len);
    }
    if (time) {
        console.timeEnd("block parsing");
    }
    if (time) {
        console.time("inline parsing");
    }
    this.processInlines(this.doc);
    if (time) {
        console.timeEnd("inline parsing");
    }
    return this.doc;
};

// The Parser object.
function Parser(options) {
    return {
        doc: new Document(),
        blocks: blocks,
        blockStarts: blockStarts,
        tip: this.doc,
        oldtip: this.doc,
        currentLine: "",
        lineNumber: 0,
        offset: 0,
        column: 0,
        nextNonspace: 0,
        nextNonspaceColumn: 0,
        indent: 0,
        indented: false,
        blank: false,
        partiallyConsumedTab: false,
        allClosed: true,
        lastMatchedContainer: this.doc,
        refmap: {},
        pendingInlines: [],
        refCandidates: [],
        hasRefCandidates: false,
        lastLineLength: 0,
        inlineParser: new InlineParser(options),
        findNextNonspace: findNextNonspace,
        advanceOffset: advanceOffset,
        advanceNextNonspace: advanceNextNonspace,
        addLine: addLine,
        addChild: addChild,
        incorporateLine: incorporateLine,
        finalize: finalize,
        processInlines: processInlines,
        closeUnmatchedBlocks: closeUnmatchedBlocks,
        parse: parse,
        options: options || {}
    };
}

export default Parser;