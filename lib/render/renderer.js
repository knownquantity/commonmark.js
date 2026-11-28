"use strict";

function Renderer() {}

/**
 *  Walks the AST and calls member methods for each Node type.
 *
 *  @param ast {Node} The root of the abstract syntax tree.
 */
function render(ast) {
    var node = ast;
    var entering = true;
    var leaf;
    var child;
    var fn;

    this.buffer = "";
    this.lastOut = "\n";

    for (;;) {
        switch (node.type) {
            case "text":
                leaf = true;
                if (this.text) {
                    this.text(node, entering);
                }
                break;
            case "paragraph":
                leaf = false;
                if (this.paragraph) {
                    this.paragraph(node, entering);
                }
                break;
            case "softbreak":
                leaf = true;
                if (this.softbreak) {
                    this.softbreak(node, entering);
                }
                break;
            case "list":
                leaf = false;
                if (this.list) {
                    this.list(node, entering);
                }
                break;
            case "item":
                leaf = false;
                if (this.item) {
                    this.item(node, entering);
                }
                break;
            case "heading":
                leaf = false;
                if (this.heading) {
                    this.heading(node, entering);
                }
                break;
            case "code_block":
                leaf = true;
                if (this.code_block) {
                    this.code_block(node, entering);
                }
                break;
            case "emphasis":
                leaf = false;
                if (this.emphasis) {
                    this.emphasis(node, entering);
                }
                break;
            case "link":
                leaf = false;
                if (this.link) {
                    this.link(node, entering);
                }
                break;
            case "code":
                leaf = true;
                if (this.code) {
                    this.code(node, entering);
                }
                break;
            case "strong":
                leaf = false;
                if (this.strong) {
                    this.strong(node, entering);
                }
                break;
            case "block_quote":
                leaf = false;
                if (this.block_quote) {
                    this.block_quote(node, entering);
                }
                break;
            case "image":
                leaf = false;
                if (this.image) {
                    this.image(node, entering);
                }
                break;
            case "linebreak":
                leaf = true;
                if (this.linebreak) {
                    this.linebreak(node, entering);
                }
                break;
            case "thematic_break":
                leaf = true;
                if (this.thematic_break) {
                    this.thematic_break(node, entering);
                }
                break;
            case "html_block":
                leaf = true;
                if (this.html_block) {
                    this.html_block(node, entering);
                }
                break;
            case "html_inline":
                leaf = true;
                if (this.html_inline) {
                    this.html_inline(node, entering);
                }
                break;
            case "document":
                leaf = false;
                if (this.document) {
                    this.document(node, entering);
                }
                break;
            case "custom_block":
                leaf = !node.isContainer;
                if (this.custom_block) {
                    this.custom_block(node, entering);
                }
                break;
            case "custom_inline":
                leaf = !node.isContainer;
                if (this.custom_inline) {
                    this.custom_inline(node, entering);
                }
                break;
            default:
                leaf = !node.isContainer;
                fn = this[node.type];
                if (fn) {
                    fn.call(this, node, entering);
                }
        }

        // Advance the traversal, entering children before moving on and
        // giving containers a second (exiting) visit exactly like the
        // AST walker would.
        if (entering && !leaf) {
            child = node._firstChild;
            if (child !== null) {
                node = child;
                continue;
            }
            entering = false;
            continue;
        }

        if (node === ast) {
            break;
        }

        child = node._next;
        if (child === null) {
            node = node._parent;
            entering = false;
        } else {
            node = child;
            entering = true;
        }
    }
    return this.buffer;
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