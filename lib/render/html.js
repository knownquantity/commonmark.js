"use strict";

import { escapeXml } from "../common.js";
import Renderer from "./renderer.js";

var reUnsafeProtocol = /^javascript:|vbscript:|file:|data:/i;
var reSafeDataProtocol = /^data:image\/(?:png|gif|jpeg|webp)/i;

var potentiallyUnsafe = function(url) {
    return reUnsafeProtocol.test(url) && !reSafeDataProtocol.test(url);
};

// Helper function to produce an HTML tag.  `attrs` is a preformatted
// string (e.g. ' href="..." title="..."'), possibly empty.
function tag(name, attrs, selfclosing) {
    if (this.disableTags > 0) {
        return;
    }
    if (selfclosing) {
        this.buffer += "<" + name + attrs + " />";
    } else {
        this.buffer += "<" + name + attrs + ">";
    }
    this.lastOut = ">";
}

function HtmlRenderer(options) {
    options = options || {};
    // by default, soft breaks are rendered as newlines in HTML
    options.softbreak = options.softbreak || "\n";
    // set to "<br />" to make them hard breaks
    // set to " " if you want to ignore line wrapping in source
    this.esc = options.esc || escapeXml;
    // escape html with a custom function
    // else use escapeXml

    this.disableTags = 0;
    this.lastOut = "\n";
    this.options = options;
}

/* Node methods */

function text(node) {
    this.lit(this.esc(node.literal));
}

function softbreak() {
    this.lit(this.options.softbreak);
}

function linebreak() {
    this.tag("br", "", true);
    this.cr();
}

function link(node, entering) {
    if (entering) {
        var attrs = this.attrs(node);
        if (!(this.options.safe && potentiallyUnsafe(node.destination))) {
            attrs += ' href="' + this.esc(node.destination) + '"';
        }
        if (node.title) {
            attrs += ' title="' + this.esc(node.title) + '"';
        }
        this.tag("a", attrs);
    } else {
        this.tag("/a", "");
    }
}

function image(node, entering) {
    if (entering) {
        if (this.disableTags === 0) {
            if (this.options.safe && potentiallyUnsafe(node.destination)) {
                this.lit('<img src="" alt="');
            } else {
                this.lit('<img src="' + this.esc(node.destination) + '" alt="');
            }
        }
        this.disableTags += 1;
    } else {
        this.disableTags -= 1;
        if (this.disableTags === 0) {
            if (node.title) {
                this.lit('" title="' + this.esc(node.title));
            }
            this.lit('" />');
        }
    }
}

function emph(node, entering) {
    this.tag(entering ? "em" : "/em", "");
}

function strong(node, entering) {
    this.tag(entering ? "strong" : "/strong", "");
}

function paragraph(node, entering) {
    var grandparent = node.parent.parent;
    if (grandparent !== null && grandparent.type === "list" && grandparent.listTight) {
        return;
    }
    if (entering) {
        this.cr();
        this.tag("p", this.attrs(node));
    } else {
        this.tag("/p", "");
        this.cr();
    }
}

function heading(node, entering) {
    var tagname = "h" + node.level;
    if (entering) {
        this.cr();
        this.tag(tagname, this.attrs(node));
    } else {
        this.tag("/" + tagname, "");
        this.cr();
    }
}

function code(node) {
    this.tag("code", "");
    this.out(node.literal);
    this.tag("/code", "");
}

function code_block(node) {
    var attrs = this.attrs(node);
    var info = node.info;
    if (info) {
        var first_word = /^\S+/.exec(info);
        if (first_word !== null) {
            var cls = this.esc(first_word[0]);
            if (!cls.startsWith("language-")) {
                cls = "language-" + cls;
            }
            attrs += ' class="' + cls + '"';
        }
    }
    this.cr();
    this.tag("pre", "");
    this.tag("code", attrs);
    this.out(node.literal);
    this.tag("/code", "");
    this.tag("/pre", "");
    this.cr();
}

function thematic_break(node) {
    var attrs = this.attrs(node);
    this.cr();
    this.tag("hr", attrs, true);
    this.cr();
}

function block_quote(node, entering) {
    if (entering) {
        this.cr();
        this.tag("blockquote", this.attrs(node));
        this.cr();
    } else {
        this.cr();
        this.tag("/blockquote", "");
        this.cr();
    }
}

function list(node, entering) {
    var tagname = node.listType === "bullet" ? "ul" : "ol";

    if (entering) {
        var attrs = this.attrs(node);
        var start = node.listStart;
        if (start !== null && start !== 1) {
            attrs += ' start="' + start + '"';
        }
        this.cr();
        this.tag(tagname, attrs);
        this.cr();
    } else {
        this.cr();
        this.tag("/" + tagname, "");
        this.cr();
    }
}

function item(node, entering) {
    if (entering) {
        this.tag("li", this.attrs(node));
    } else {
        this.tag("/li", "");
        this.cr();
    }
}

function html_inline(node) {
    if (this.options.safe) {
        this.lit("<!-- raw HTML omitted -->");
    } else {
        this.lit(node.literal);
    }
}

function html_block(node) {
    this.cr();
    if (this.options.safe) {
        this.lit("<!-- raw HTML omitted -->");
    } else {
        this.lit(node.literal);
    }
    this.cr();
}

function custom_inline(node, entering) {
    if (entering && node.onEnter) {
        this.lit(node.onEnter);
    } else if (!entering && node.onExit) {
        this.lit(node.onExit);
    }
}

function custom_block(node, entering) {
    this.cr();
    if (entering && node.onEnter) {
        this.lit(node.onEnter);
    } else if (!entering && node.onExit) {
        this.lit(node.onExit);
    }
    this.cr();
}

/* Helper methods */

function out(s) {
    this.lit(this.esc(s));
}

function attrs(node) {
    if (this.options.sourcepos) {
        var pos = node.sourcepos;
        if (pos) {
            return (
                ' data-sourcepos="' +
                pos[0][0] +
                ":" +
                pos[0][1] +
                "-" +
                pos[1][0] +
                ":" +
                pos[1][1] +
                '"'
            );
        }
    }
    return "";
}

// quick browser-compatible inheritance
HtmlRenderer.prototype = Object.create(Renderer.prototype);

HtmlRenderer.prototype.text = text;
HtmlRenderer.prototype.html_inline = html_inline;
HtmlRenderer.prototype.html_block = html_block;
HtmlRenderer.prototype.softbreak = softbreak;
HtmlRenderer.prototype.linebreak = linebreak;
HtmlRenderer.prototype.link = link;
HtmlRenderer.prototype.image = image;
HtmlRenderer.prototype.emph = emph;
HtmlRenderer.prototype.strong = strong;
HtmlRenderer.prototype.paragraph = paragraph;
HtmlRenderer.prototype.heading = heading;
HtmlRenderer.prototype.code = code;
HtmlRenderer.prototype.code_block = code_block;
HtmlRenderer.prototype.thematic_break = thematic_break;
HtmlRenderer.prototype.block_quote = block_quote;
HtmlRenderer.prototype.list = list;
HtmlRenderer.prototype.item = item;
HtmlRenderer.prototype.custom_inline = custom_inline;
HtmlRenderer.prototype.custom_block = custom_block;

HtmlRenderer.prototype.esc = escapeXml;

HtmlRenderer.prototype.out = out;
HtmlRenderer.prototype.tag = tag;
HtmlRenderer.prototype.attrs = attrs;

export default HtmlRenderer;