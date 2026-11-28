"use strict";

function Renderer() {}

/**
 *  Walks the AST and calls member methods for each Node type.
 *
 *  @param ast {Node} The root of the abstract syntax tree.
 */
function render(ast) {
    var walker = ast.walker(),
        event,
        node,
        entering,
        fn;

    this.buffer = "";
    this.lastOut = "\n";

    while ((event = walker.next())) {
        node = event.node;
        entering = event.entering;

        switch (node.type) {
            case "text":
                if (this.text) {
                    this.text(node, entering);
                }
                break;
            case "paragraph":
                if (this.paragraph) {
                    this.paragraph(node, entering);
                }
                break;
            case "softbreak":
                if (this.softbreak) {
                    this.softbreak(node, entering);
                }
                break;
            case "list":
                if (this.list) {
                    this.list(node, entering);
                }
                break;
            case "item":
                if (this.item) {
                    this.item(node, entering);
                }
                break;
            case "heading":
                if (this.heading) {
                    this.heading(node, entering);
                }
                break;
            case "code_block":
                if (this.code_block) {
                    this.code_block(node, entering);
                }
                break;
            case "emphasis":
                if (this.emphasis) {
                    this.emphasis(node, entering);
                }
                break;
            case "link":
                if (this.link) {
                    this.link(node, entering);
                }
                break;
            case "code":
                if (this.code) {
                    this.code(node, entering);
                }
                break;
            case "strong":
                if (this.strong) {
                    this.strong(node, entering);
                }
                break;
            case "block_quote":
                if (this.block_quote) {
                    this.block_quote(node, entering);
                }
                break;
            case "image":
                if (this.image) {
                    this.image(node, entering);
                }
                break;
            case "linebreak":
                if (this.linebreak) {
                    this.linebreak(node, entering);
                }
                break;
            case "thematic_break":
                if (this.thematic_break) {
                    this.thematic_break(node, entering);
                }
                break;
            case "html_block":
                if (this.html_block) {
                    this.html_block(node, entering);
                }
                break;
            case "html_inline":
                if (this.html_inline) {
                    this.html_inline(node, entering);
                }
                break;
            case "document":
                if (this.document) {
                    this.document(node, entering);
                }
                break;
            case "custom_block":
                if (this.custom_block) {
                    this.custom_block(node, entering);
                }
                break;
            case "custom_inline":
                if (this.custom_inline) {
                    this.custom_inline(node, entering);
                }
                break;
            default:
                fn = this[node.type];
                if (fn) {
                    fn.call(this, node, entering);
                }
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