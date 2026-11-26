/**
 * @fileoverview Lightweight, zero-dependency HTML-to-DOM helper for Node.js tests.
 *
 * Parses HTML fragments into a minimal DOM-like element tree supporting
 * `tagName`, `children`, `textContent`, `getAttribute`, `querySelector`, and
 * `querySelectorAll` for testing extractors against saved Google Meet fixtures.
 */

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
};

/**
 * Decodes common HTML entities and numeric character references.
 *
 * @param {string} str Raw HTML text or attribute value.
 * @returns {string} Decoded string.
 */
function decodeEntities(str) {
  return str.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (match, entity) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isNaN(code) ? match : String.fromCodePoint(code);
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isNaN(code) ? match : String.fromCodePoint(code);
    }
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, entity)
      ? NAMED_ENTITIES[entity]
      : match;
  });
}

/**
 * Minimal text node representation.
 */
class MiniTextNode {
  /**
   * @param {string} data Text content.
   */
  constructor(data) {
    this.nodeType = 3;
    this.data = data;
    /** @type {MiniElement|null} */
    this.parentNode = null;
  }
}

/**
 * Parses a single compound CSS selector (without combinators) into matchers.
 *
 * @param {string} part Single compound selector such as `button[aria-label*="Captions" i]`.
 * @returns {{ tag: string|null, id: string|null, classes: string[], attrs: Array<{ name: string, op: string|null, value: string|null, caseInsensitive: boolean }> }}
 */
function parseCompoundSelector(part) {
  let rest = part.trim();
  let tag = null;
  let id = null;
  const classes = [];
  const attrs = [];

  const tagMatch = rest.match(/^([a-zA-Z0-9_-]+|\*)/);
  if (tagMatch) {
    if (tagMatch[1] !== '*') {
      tag = tagMatch[1].toUpperCase();
    }
    rest = rest.slice(tagMatch[0].length);
  }

  while (rest.length > 0) {
    if (rest[0] === '#') {
      const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
      if (!m) break;
      id = m[1];
      rest = rest.slice(m[0].length);
    } else if (rest[0] === '.') {
      const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
      if (!m) break;
      classes.push(m[1]);
      rest = rest.slice(m[0].length);
    } else if (rest[0] === '[') {
      const closeIdx = rest.indexOf(']');
      if (closeIdx === -1) break;
      const inside = rest.slice(1, closeIdx).trim();
      rest = rest.slice(closeIdx + 1);

      const attrMatch = inside.match(
        /^([a-zA-Z0-9_:-]+)(?:\s*([*^$|~]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+))(?:\s+([iIsS]))?)?$/
      );
      if (attrMatch) {
        const name = attrMatch[1].toLowerCase();
        const op = attrMatch[2] || null;
        const value = attrMatch[3] ?? attrMatch[4] ?? attrMatch[5] ?? null;
        const caseInsensitive = (attrMatch[6] || '').toLowerCase() === 'i';
        attrs.push({ name, op, value, caseInsensitive });
      }
    } else {
      break;
    }
  }

  return { tag, id, classes, attrs };
}

/**
 * Checks whether an element matches a single compound selector.
 *
 * @param {MiniElement} el Target element.
 * @param {ReturnType<typeof parseCompoundSelector>} parsed Parsed compound selector.
 * @returns {boolean}
 */
function matchesCompound(el, parsed) {
  if (parsed.tag && el.tagName !== parsed.tag) {
    return false;
  }
  if (parsed.id !== null && el.getAttribute('id') !== parsed.id) {
    return false;
  }
  if (parsed.classes.length > 0) {
    const classList = (el.getAttribute('class') || '').split(/\s+/).filter(Boolean);
    for (const cls of parsed.classes) {
      if (!classList.includes(cls)) {
        return false;
      }
    }
  }
  for (const attr of parsed.attrs) {
    const actual = el.getAttribute(attr.name);
    if (actual === null) {
      return false;
    }
    if (!attr.op) {
      continue;
    }
    const left = attr.caseInsensitive ? actual.toLowerCase() : actual;
    const right = attr.caseInsensitive ? (attr.value || '').toLowerCase() : (attr.value || '');
    if (attr.op === '=' && left !== right) return false;
    if (attr.op === '*=' && !left.includes(right)) return false;
    if (attr.op === '^=' && !left.startsWith(right)) return false;
    if (attr.op === '$=' && !left.endsWith(right)) return false;
    if (attr.op === '~=' && !left.split(/\s+/).includes(right)) return false;
    if (attr.op === '|=' && left !== right && !left.startsWith(`${right}-`)) return false;
  }
  return true;
}

/**
 * Splits a selector string on top-level commas (ignoring commas inside `[...]`).
 *
 * @param {string} selector CSS selector string.
 * @returns {string[]}
 */
function splitSelectorList(selector) {
  const parts = [];
  let current = '';
  let inBracket = false;
  let quote = null;

  for (let i = 0; i < selector.length; i += 1) {
    const ch = selector[i];
    if (quote) {
      current += ch;
      if (ch === quote && selector[i - 1] !== '\\') {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === '[') {
      inBracket = true;
      current += ch;
    } else if (ch === ']') {
      inBracket = false;
      current += ch;
    } else if (ch === ',' && !inBracket) {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) {
    parts.push(current.trim());
  }
  return parts;
}

/**
 * Tokenizes a complex selector into compound parts and combinators (` ` or `>`).
 *
 * @param {string} selector Single complex selector.
 * @returns {Array<{ combinator: string|null, compound: ReturnType<typeof parseCompoundSelector> }>}
 */
function tokenizeComplexSelector(selector) {
  const tokens = [];
  let i = 0;
  let nextCombinator = null;

  while (i < selector.length) {
    while (i < selector.length && /\s/.test(selector[i])) {
      if (tokens.length > 0 && nextCombinator === null) {
        nextCombinator = ' ';
      }
      i += 1;
    }
    if (i >= selector.length) break;

    if (selector[i] === '>') {
      nextCombinator = '>';
      i += 1;
      while (i < selector.length && /\s/.test(selector[i])) i += 1;
    }

    let part = '';
    let inBracket = false;
    let quote = null;
    while (i < selector.length) {
      const ch = selector[i];
      if (quote) {
        part += ch;
        if (ch === quote && selector[i - 1] !== '\\') quote = null;
        i += 1;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        part += ch;
      } else if (ch === '[') {
        inBracket = true;
        part += ch;
      } else if (ch === ']') {
        inBracket = false;
        part += ch;
      } else if (!inBracket && (/\s/.test(ch) || ch === '>')) {
        break;
      } else {
        part += ch;
      }
      i += 1;
    }

    if (part) {
      tokens.push({ combinator: nextCombinator, compound: parseCompoundSelector(part) });
      nextCombinator = null;
    }
  }

  return tokens;
}

/**
 * Minimal DOM-like element node for Node.js unit tests.
 */
export class MiniElement {
  /**
   * @param {string} tagName Element tag name (normalized to uppercase).
   * @param {Record<string, string>} [attrs] Initial attribute map.
   */
  constructor(tagName, attrs = {}) {
    this.nodeType = 1;
    this.tagName = tagName.toUpperCase();
    /** @type {Map<string, string>} */
    this._attrs = new Map();
    for (const [k, v] of Object.entries(attrs)) {
      this._attrs.set(k.toLowerCase(), v);
    }
    /** @type {Array<MiniElement|MiniTextNode>} */
    this.childNodes = [];
    /** @type {MiniElement[]} */
    this.children = [];
    /** @type {MiniElement|null} */
    this.parentNode = null;
  }

  /**
   * Appends a child element or text node.
   *
   * @param {MiniElement|MiniTextNode} node Child node to append.
   * @returns {MiniElement|MiniTextNode} The appended node.
   */
  appendChild(node) {
    node.parentNode = this;
    this.childNodes.push(node);
    if (node instanceof MiniElement) {
      this.children.push(node);
    }
    return node;
  }

  /**
   * Removes a direct child element or text node.
   *
   * @param {MiniElement|MiniTextNode} node Child node to remove.
   * @returns {MiniElement|MiniTextNode} The removed node.
   */
  removeChild(node) {
    const idx = this.childNodes.indexOf(node);
    if (idx !== -1) {
      this.childNodes.splice(idx, 1);
    }
    if (node instanceof MiniElement) {
      const cIdx = this.children.indexOf(node);
      if (cIdx !== -1) {
        this.children.splice(cIdx, 1);
      }
    }
    node.parentNode = null;
    return node;
  }

  /**
   * Concatenated text content of this element and its descendants.
   *
   * @returns {string}
   */
  get textContent() {
    let out = '';
    for (const child of this.childNodes) {
      if (child instanceof MiniTextNode) {
        out += child.data;
      } else {
        out += child.textContent;
      }
    }
    return out;
  }

  /**
   * Replaces all children with a single text node.
   *
   * @param {string} value New text content.
   */
  set textContent(value) {
    this.childNodes = [];
    this.children = [];
    if (value !== '') {
      this.appendChild(new MiniTextNode(String(value)));
    }
  }

  /**
   * Returns the value of an attribute, or `null` if absent.
   *
   * @param {string} name Attribute name (case-insensitive).
   * @returns {string|null}
   */
  getAttribute(name) {
    const val = this._attrs.get(String(name).toLowerCase());
    return val === undefined ? null : val;
  }

  /**
   * Sets an attribute value.
   *
   * @param {string} name Attribute name.
   * @param {string} value Attribute value.
   * @returns {void}
   */
  setAttribute(name, value) {
    this._attrs.set(String(name).toLowerCase(), String(value));
  }

  /**
   * Checks whether an attribute is present on this element.
   *
   * @param {string} name Attribute name (case-insensitive).
   * @returns {boolean}
   */
  hasAttribute(name) {
    return this._attrs.has(String(name).toLowerCase());
  }

  /**
   * Tests whether this element matches a CSS selector string.
   *
   * @param {string} selector CSS selector.
   * @returns {boolean}
   */
  matches(selector) {
    const selectors = splitSelectorList(selector);
    for (const sel of selectors) {
      const tokens = tokenizeComplexSelector(sel);
      if (tokens.length === 0) continue;
      if (this._matchesTokens(this, tokens, tokens.length - 1)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Recursively matches complex selector tokens from right to left.
   *
   * @param {MiniElement} el Current element.
   * @param {ReturnType<typeof tokenizeComplexSelector>} tokens Selector tokens.
   * @param {number} idx Current token index.
   * @returns {boolean}
   */
  _matchesTokens(el, tokens, idx) {
    if (!matchesCompound(el, tokens[idx].compound)) {
      return false;
    }
    if (idx === 0) {
      return true;
    }
    const combinator = tokens[idx].combinator;
    if (combinator === '>') {
      return el.parentNode !== null && this._matchesTokens(el.parentNode, tokens, idx - 1);
    }
    let ancestor = el.parentNode;
    while (ancestor) {
      if (this._matchesTokens(ancestor, tokens, idx - 1)) {
        return true;
      }
      ancestor = ancestor.parentNode;
    }
    return false;
  }

  /**
   * Returns the first descendant element matching `selector`, or `null`.
   *
   * @param {string} selector CSS selector.
   * @returns {MiniElement|null}
   */
  querySelector(selector) {
    for (const child of this.children) {
      if (child.matches(selector)) {
        return child;
      }
      const nested = child.querySelector(selector);
      if (nested) {
        return nested;
      }
    }
    return null;
  }

  /**
   * Returns all descendant elements matching `selector` in document order.
   *
   * @param {string} selector CSS selector.
   * @returns {MiniElement[]}
   */
  querySelectorAll(selector) {
    /** @type {MiniElement[]} */
    const results = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (child.matches(selector)) {
          results.push(child);
        }
        walk(child);
      }
    };
    walk(this);
    return results;
  }
}

/**
 * Parses an HTML attribute string into a key/value map.
 *
 * @param {string} attrSource Raw attribute slice inside a start tag.
 * @returns {Record<string, string>}
 */
function parseAttributes(attrSource) {
  /** @type {Record<string, string>} */
  const attrs = {};
  const attrRegex = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match;
  while ((match = attrRegex.exec(attrSource)) !== null) {
    const name = match[1].toLowerCase();
    const rawVal = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[name] = decodeEntities(rawVal);
  }
  return attrs;
}

/**
 * Parses an HTML fragment into a root {@link MiniElement} tree.
 *
 * Handles void HTML tags (`img`, `br`, `input`, `meta`, `link`, `hr`, etc.),
 * HTML comments, and standard HTML entities (`&amp;`, `&lt;`, `&gt;`, `&quot;`,
 * `&#39;`, `&#x27;`).
 *
 * @param {string} html HTML fragment string to parse.
 * @returns {MiniElement} Root container element whose `children` are the top-level parsed elements.
 */
export function parseHtmlFragment(html) {
  const root = new MiniElement('ROOT');
  /** @type {MiniElement[]} */
  const stack = [root];

  let pos = 0;
  const len = html.length;

  while (pos < len) {
    const lt = html.indexOf('<', pos);
    if (lt === -1) {
      const tailText = decodeEntities(html.slice(pos));
      if (tailText) {
        stack[stack.length - 1].appendChild(new MiniTextNode(tailText));
      }
      break;
    }

    if (lt > pos) {
      const text = decodeEntities(html.slice(pos, lt));
      if (text) {
        stack[stack.length - 1].appendChild(new MiniTextNode(text));
      }
    }

    if (html.startsWith('<!--', lt)) {
      const commentEnd = html.indexOf('-->', lt + 4);
      pos = commentEnd === -1 ? len : commentEnd + 3;
      continue;
    }

    const gt = html.indexOf('>', lt + 1);
    if (gt === -1) {
      break;
    }

    const rawTag = html.slice(lt + 1, gt).trim();
    pos = gt + 1;

    if (!rawTag || rawTag.startsWith('!')) {
      continue;
    }

    if (rawTag.startsWith('/')) {
      const closeName = rawTag.slice(1).trim().toUpperCase();
      for (let i = stack.length - 1; i > 0; i -= 1) {
        if (stack[i].tagName === closeName) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    const selfClosing = rawTag.endsWith('/');
    const tagBody = selfClosing ? rawTag.slice(0, -1).trim() : rawTag;
    const spaceIdx = tagBody.search(/\s/);
    const tagName = (spaceIdx === -1 ? tagBody : tagBody.slice(0, spaceIdx)).toLowerCase();
    const attrSource = spaceIdx === -1 ? '' : tagBody.slice(spaceIdx + 1);

    const el = new MiniElement(tagName, parseAttributes(attrSource));
    stack[stack.length - 1].appendChild(el);

    if (!selfClosing && !VOID_TAGS.has(tagName)) {
      stack.push(el);
    }
  }

  return root;
}
