"use strict";

function Renderer() {}

/**
 *  Walks the AST and calls member methods for each Node type.
 *
 *  @param ast {Node} The root of the abstract syntax tree.
 */
function render(ast) {
    var node = ast;
    var leaf;
    var child;
    var fn;

    this.buffer = "";
    this.lastOut = "\n";

    for (;;) {
        // Entering visits: call the handler for the node, then descend into
        // its first child when it is a container with children.  A node
        // that is a leaf (or an empty container) falls through to the
        // exiting phase below.
        for (;;) {
            switch (node._type) {
                case "text":
                    leaf = true;
                    if (this.text) {
                        this.text(node, true);
                    }
                    break;
                case "softbreak":
                    leaf = true;
                    if (this.softbreak) {
                        this.softbreak(node, true);
                    }
                    break;
                case "paragraph":
                    leaf = false;
                    if (this.paragraph) {
                        this.paragraph(node, true);
                    }
                    break;
                case "list":
                    leaf = false;
                    if (this.list) {
                        this.list(node, true);
                    }
                    break;
                case "item":
                    leaf = false;
                    if (this.item) {
                        this.item(node, true);
                    }
                    break;
                case "code_block":
                    leaf = true;
                    if (this.code_block) {
                        this.code_block(node, true);
                    }
                    break;
                case "emphasis":
                    leaf = false;
                    if (this.emphasis) {
                        this.emphasis(node, true);
                    }
                    break;
                case "strong":
                    leaf = false;
                    if (this.strong) {
                        this.strong(node, true);
                    }
                    break;
                case "link":
                    leaf = false;
                    if (this.link) {
                        this.link(node, true);
                    }
                    break;
                case "heading":
                    leaf = false;
                    if (this.heading) {
                        this.heading(node, true);
                    }
                    break;
                case "code":
                    leaf = true;
                    if (this.code) {
                        this.code(node, true);
                    }
                    break;
                case "block_quote":
                    leaf = false;
                    if (this.block_quote) {
                        this.block_quote(node, true);
                    }
                    break;
                case "image":
                    leaf = false;
                    if (this.image) {
                        this.image(node, true);
                    }
                    break;
                case "linebreak":
                    leaf = true;
                    if (this.linebreak) {
                        this.linebreak(node, true);
                    }
                    break;
                case "document":
                    leaf = false;
                    if (this.document) {
                        this.document(node, true);
                    }
                    break;
                case "thematic_break":
                    leaf = true;
                    if (this.thematic_break) {
                        this.thematic_break(node, true);
                    }
                    break;
                case "html_block":
                    leaf = true;
                    if (this.html_block) {
                        this.html_block(node, true);
                    }
                    break;
                case "html_inline":
                    leaf = true;
                    if (this.html_inline) {
                        this.html_inline(node, true);
                    }
                    break;
                case "custom_block":
                    leaf = !node.isContainer;
                    if (this.custom_block) {
                        this.custom_block(node, true);
                    }
                    break;
                case "custom_inline":
                    leaf = !node.isContainer;
                    if (this.custom_inline) {
                        this.custom_inline(node, true);
                    }
                    break;
                default:
                    leaf = !node.isContainer;
                    fn = this[node._type];
                    if (fn) {
                        fn.call(this, node, true);
                    }
            }

            if (leaf) {
                break;
            }
            child = node._firstChild;
            if (child === null) {
                break;
            }
            node = child;
        }

        // Exiting visits: only containers reach here, so this switch needs
        // just the container types; leaves were already finished above.
        for (;;) {
            if (!leaf) {
                switch (node._type) {
                    case "paragraph":
                        if (this.paragraph) {
                            this.paragraph(node, false);
                        }
                        break;
                    case "text":
                        break;
                    case "list":
                        if (this.list) {
                            this.list(node, false);
                        }
                        break;
                    case "item":
                        if (this.item) {
                            this.item(node, false);
                        }
                        break;
                    case "emphasis":
                        if (this.emphasis) {
                            this.emphasis(node, false);
                        }
                        break;
                    case "strong":
                        if (this.strong) {
                            this.strong(node, false);
                        }
                        break;
                    case "link":
                        if (this.link) {
                            this.link(node, false);
                        }
                        break;
                    case "heading":
                        if (this.heading) {
                            this.heading(node, false);
                        }
                        break;
                    case "block_quote":
                        if (this.block_quote) {
                            this.block_quote(node, false);
                        }
                        break;
                    case "image":
                        if (this.image) {
                            this.image(node, false);
                        }
                        break;
                    case "document":
                        if (this.document) {
                            this.document(node, false);
                        }
                        break;
                    case "custom_block":
                        if (this.custom_block) {
                            this.custom_block(node, false);
                        }
                        break;
                    case "custom_inline":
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
            leaf = false;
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