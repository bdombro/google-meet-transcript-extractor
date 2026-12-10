import test from 'node:test';
import assert from 'node:assert/strict';

import { createCaptionVisibilityController } from '../src/content/caption-visibility.js';

function createStyle() {
  const values = new Map();
  return {
    setProperty(name, value) {
      values.set(name, value);
    },
    removeProperty(name) {
      values.delete(name);
    },
    get(name) {
      return values.get(name);
    },
  };
}

function createElement() {
  const listeners = new Map();
  return {
    style: { bottom: '' },
    attributes: new Map(),
    children: [],
    parentElement: null,
    nextSibling: null,
    className: '',
    textContent: '',
    isConnected: true,
    attributeWrites: [],
    setAttribute(name, value) {
      this.attributeWrites.push([name, String(value)]);
      this.attributes.set(name, String(value));
    },
    getAttribute(name) {
      return this.attributes.get(name) ?? null;
    },
    removeAttribute(name) {
      this.attributes.delete(name);
    },
    appendChild(child) {
      child.parentElement = this;
      this.children.push(child);
    },
    insertBefore(child) {
      child.parentElement = this;
      this.children.push(child);
    },
    addEventListener(name, listener) {
      listeners.set(name, listener);
    },
    removeEventListener(name) {
      listeners.delete(name);
    },
    click() {
      listeners.get('click')?.({
        preventDefault() {},
        stopPropagation() {},
      });
    },
    remove() {
      this.isConnected = false;
      if (this.parentElement) {
        this.parentElement.children = this.parentElement.children.filter(
          (child) => child !== this,
        );
      }
    },
  };
}

test('extension footer button toggles captions visibility without disabling capture', () => {
  const root = createElement();
  root.style = createStyle();
  const wrapper = createElement();
  wrapper.style.bottom = '80px';
  wrapper.setAttribute('data-side', '3');
  wrapper.setAttribute('data-priority', '999');
  const region = createElement();
  region.parentElement = wrapper;
  const controls = createElement();
  const nativeMount = createElement();
  nativeMount.parentElement = controls;
  controls.children.push(nativeMount);
  const nativeButton = createElement();
  nativeButton.parentElement = nativeMount;
  nativeButton.setAttribute('aria-pressed', 'true');
  const doc = {
    documentElement: root,
    querySelector(selector) {
      if (selector.includes('Captions and translation')) return nativeButton;
      if (selector.includes('aria-label="Captions"')) return region;
      return null;
    },
    createElement,
  };
  const win = {
    getComputedStyle() {
      return { bottom: '80px' };
    },
  };
  const controller = createCaptionVisibilityController({ doc, win });

  controller.sync(region);
  const toggleMount = controls.children[1];
  const toggleButton = toggleMount.children[0];

  assert.equal(controller.isHidden(), true);
  assert.equal(toggleButton.getAttribute('aria-label'), 'Show captions');
  assert.equal(root.style.get('--meet-transcript-caption-stage-bottom'), '88px');
  assert.equal(root.style.get('--meet-transcript-caption-corner-bottom'), '80px');
  assert.equal(root.getAttribute('data-meet-transcript-captions-hidden') !== null, true);

  const writesBeforeRepeatSync = toggleButton.attributeWrites.length;
  controller.sync(region);
  assert.equal(toggleButton.attributeWrites.length, writesBeforeRepeatSync);

  toggleButton.click();

  assert.equal(controller.isHidden(), false);
  assert.equal(toggleButton.getAttribute('aria-label'), 'Hide captions');
  assert.equal(root.getAttribute('data-meet-transcript-captions-hidden'), null);
  assert.equal(nativeButton.getAttribute('aria-pressed'), 'true');
  assert.equal(region.parentElement, wrapper);

  controller.reset();
  controller.stop();
  assert.equal(root.getAttribute('data-meet-transcript-captions-hidden'), null);
  assert.equal(toggleMount.isConnected, false);
});
