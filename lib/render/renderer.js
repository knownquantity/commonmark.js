"use strict";

function Renderer() {}

/**
 *  Walks the AST and calls member methods for each Node type.
 *
 *  @param ast {Node} The root of the abstract syntax tree.
 */
function render(ast) {
    var node = ast;
    var kind;
    var child;
    var fn;
    var depth = 0;
    // Exit-handler code of each open ancestor.  Saving it on the way down
    // lets the exiting phase switch on a small integer instead of
    // re-matching the node's type string, and lets a popped-to ancestor
    // exit without any further dispatch work.
    var kinds = [];

    this.buffer = "";
    this.lastOut = "\n";

    for (;;) {
        // Entering visit.  `kind` is -1 for leaves, 0 for a container type
        // without a dedicated case (generic lookup on exit), and a positive
        // code naming the container's exiting handler.
        switch (node._type) {
            case "text":
                kind = -1;
                if (this.text) {
                    this.text(node, true);
                }
                break;
            case "paragraph":
                kind = 1;
                if (this.paragraph) {
                    this.paragraph(node, true);
                }
                break;
            case "softbreak":
                kind = -1;
                if (this.softbreak) {
                    this.softbreak(node, true);
                }
                break;
            case "item":
                kind = 3;
                if (this.item) {
                    this.item(node, true);
                }
                break;
            case "list":
                kind = 2;
                if (this.list) {
                    this.list(node, true);
                }
                break;
            case "emphasis":
                kind = 4;
                if (this.emphasis) {
                    this.emphasis(node, true);
                }
                break;
            case "code":
                kind = -1;
                if (this.code) {
                    this.code(node, true);
                }
                break;
            case "strong":
                kind = 5;
                if (this.strong) {
                    this.strong(node, true);
                }
                break;
            case "heading":
                kind = 8;
                if (this.heading) {
                    this.heading(node, true);
                }
                break;
            case "link":
                kind = 6;
                if (this.link) {
                    this.link(node, true);
                }
                break;
            case "block_quote":
                kind = 9;
                if (this.block_quote) {
                    this.block_quote(node, true);
                }
                break;
            case "linebreak":
                kind = -1;
                if (this.linebreak) {
                    this.linebreak(node, true);
                }
                break;
            case "document":
                kind = 10;
                if (this.document) {
                    this.document(node, true);
                }
                break;
            case "thematic_break":
                kind = -1;
                if (this.thematic_break) {
                    this.thematic_break(node, true);
                }
                break;
            case "html_block":
                kind = -1;
                if (this.html_block) {
                    this.html_block(node, true);
                }
                break;
            case "html_inline":
                kind = -1;
                if (this.html_inline) {
                    this.html_inline(node, true);
                }
                break;
            case "code_block":
                kind = -1;
                if (this.code_block) {
                    this.code_block(node, true);
                }
                break;
            case "image":
                kind = 7;
                if (this.image) {
                    this.image(node, true);
                }
                break;
            case "custom_block":
                kind = node.isContainer ? 11 : -1;
                if (this.custom_block) {
                    this.custom_block(node, true);
                }
                break;
            case "custom_inline":
                kind = node.isContainer ? 12 : -1;
                if (this.custom_inline) {
                    this.custom_inline(node, true);
                }
                break;
            default:
                kind = node.isContainer ? 0 : -1;
                fn = this[node._type];
                if (fn) {
                    fn.call(this, node, true);
                }
        }

        if (kind >= 0) {
            // Container: descend into its first child if it has one.
            child = node._firstChild;
            if (child !== null) {
                kinds[depth++] = kind;
                node = child;
                continue;
            }
        } else if (node === ast) {
            return this.buffer;
        }

        if (kind < 0) {
            // Leaf: it has no exiting handler, so go straight to the next
            // sibling, or back up to the parent.
            child = node._next;
            if (child !== null) {
                node = child;
                continue;
            }
            node = node._parent;
            kind = kinds[--depth];
        }

        // Exiting visits: only containers reach here.
        for (;;) {
            switch (kind) {
                case 1:
                    if (this.paragraph) {
                        this.paragraph(node, false);
                    }
                    break;
                case 3:
                    if (this.item) {
                        this.item(node, false);
                    }
                    break;
                case 2:
                    if (this.list) {
                        this.list(node, false);
                    }
                    break;
                case 4:
                    if (this.emphasis) {
                        this.emphasis(node, false);
                    }
                    break;
                case 5:
                    if (this.strong) {
                        this.strong(node, false);
                    }
                    break;
                case 6:
                    if (this.link) {
                        this.link(node, false);
                    }
                    break;
                case 8:
                    if (this.heading) {
                        this.heading(node, false);
                    }
                    break;
                case 9:
                    if (this.block_quote) {
                        this.block_quote(node, false);
                    }
                    break;
                case 7:
                    if (this.image) {
                        this.image(node, false);
                    }
                    break;
                case 10:
                    if (this.document) {
                        this.document(node, false);
                    }
                    break;
                case 11:
                    if (this.custom_block) {
                        this.custom_block(node, false);
                    }
                    break;
                case 12:
                    if (this.custom_inline) {
                        this.custom_inline(node, false);
                    }
                    break;
                default:
                    fn = this[node._type];
                    if (fn) {
                        fn.call(this, node, false);
                    }
            }

            if (node === ast) {
                return this.buffer;
            }

            child = node._next;
            if (child !== null) {
                node = child;
                break;
            }
            node = node._parent;
            kind = kinds[--depth];
        }
    }
}

/**
 *  Concatenate a literal string to the buffer.
 *
 *  @param str {String} The string to concatenate.
 */
function lit(str) {
    this.buffer += str;
    this.lastOut = str;
}

/**
 *  Output a newline to the buffer.
 */
function cr() {
    if (this.lastOut !== "\n") {
        this.lit("\n");
    }
}

/**
 *  Concatenate a string to the buffer possibly escaping the content.
 *
 *  Concrete renderer implementations should override this method.
 *
 *  @param str {String} The string to concatenate.
 */
function out(str) {
    this.lit(str);
}

/**
 *  Escape a string for the target renderer.
 *
 *  Abstract function that should be implemented by concrete
 *  renderer implementations.
 *
 *  @param str {String} The string to escape.
 */
function esc(str) {
    return str;
}

Renderer.prototype.render = render;
Renderer.prototype.out = out;
Renderer.prototype.lit = lit;
Renderer.prototype.cr = cr;
Renderer.prototype.esc = esc;

export default Renderer;