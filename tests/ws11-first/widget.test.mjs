import test from 'node:test';
import assert from 'node:assert/strict';
import { WIDGET_PATH, WIDGET_VERSION, widgetScript } from '../../assistant/chatbot/widget.mjs';
import { SITE_KEY } from '../../assistant/chatbot/harness.mjs';

// A deliberately small fake DOM: enough for the shipped widget to install and
// for a test to click the launcher and submit the form. No jsdom dependency.
class FakeElement {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this.attributes = {};
    this.listeners = {};
    this.hidden = false;
    this.disabled = false;
    this.textContent = '';
    this.className = '';
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  appendChild(child) { this.children.push(child); child.parent = this; return child; }
  addEventListener(type, handler) { (this.listeners[type] ??= []).push(handler); }
  fire(type, event = {}) {
    for (const handler of this.listeners[type] ?? []) handler({ preventDefault() {}, ...event });
  }
  focus() { this.focused = true; }
  querySelector() { return null; }
}

function runWidget({ turnstileLoaded = true } = {}) {
  const head = new FakeElement('head');
  const body = new FakeElement('body');
  const created = [];
  const document = {
    currentScript: new FakeElement('script'),
    head,
    body,
    createElement(tag) {
      const element = new FakeElement(tag);
      created.push(element);
      return element;
    },
    querySelector(selector) {
      return selector === '[data-lo-chatbot]'
        ? body.children.find(child => child.getAttribute('data-lo-chatbot') === '') ?? null
        : null;
    }
  };
  const renders = [];
  const resets = [];
  const window = {};
  if (turnstileLoaded) {
    window.turnstile = {
      render(container, options) {
        renders.push({ container, options });
        return renders.length;
      },
      reset(id) { resets.push(id); }
    };
  }
  const requests = [];
  const fetch = (url, init) => {
    requests.push({ url, init });
    return Promise.resolve({
      status: 200,
      json: () => Promise.resolve({
        answer: 'Willow opens at 9am.',
        citations: [{ url: 'https://willow.example/hours', title: 'Hours' }]
      })
    });
  };
  // eslint-disable-next-line no-new-func
  new Function('document', 'window', 'fetch', widgetScript({ siteKey: SITE_KEY }))(document, window, fetch);
  const root = body.children[0];
  const panel = root.children[0];
  const launch = root.children[1];
  const form = panel.children[4];
  const status = panel.children[3];
  const input = form.children[0];
  return { document, body, root, panel, launch, form, input, status, renders, resets, requests, window, created };
}

test('the widget starts collapsed and honours the hidden attribute in CSS', () => {
  const widget = runWidget();
  assert.equal(widget.panel.hidden, true);
  assert.equal(widget.launch.getAttribute('aria-expanded'), 'false');
  const css = widget.created.find(element => element.tagName === 'style');
  assert.match(css.textContent, /\.lo-panel\[hidden\]\{display:none!important\}/);
});

test('reopening the panel reuses one Turnstile instance instead of rendering twice', () => {
  const widget = runWidget();
  widget.launch.fire('click');
  assert.equal(widget.panel.hidden, false);
  assert.equal(widget.launch.getAttribute('aria-expanded'), 'true');
  assert.equal(widget.renders.length, 1);

  widget.launch.fire('click');
  assert.equal(widget.panel.hidden, true);
  assert.equal(widget.launch.getAttribute('aria-expanded'), 'false');

  widget.launch.fire('click');
  assert.equal(widget.renders.length, 1, 'no second widget is rendered into the same container');
  assert.deepEqual(widget.resets, [1], 'the existing challenge is reset instead');
});

test('the widget disables the composer when Turnstile did not load', () => {
  const widget = runWidget({ turnstileLoaded: false });
  widget.launch.fire('click');
  assert.equal(widget.panel.hidden, false);
  assert.equal(widget.renders.length, 0);
  assert.equal(widget.form.children[1].disabled, true);
  assert.match(widget.status.textContent, /challenge did not load/);
});

test('the widget posts to the reviewed same-origin chat path after verification', async () => {
  const widget = runWidget();
  widget.launch.fire('click');
  const options = widget.renders[0].options;
  options.callback('turnstile-token');
  widget.input.value = 'When do you open?';
  widget.form.fire('submit');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(widget.requests.length, 1);
  assert.equal(widget.requests[0].url, '/chat');
  assert.deepEqual(JSON.parse(widget.requests[0].init.body), {
    message: 'When do you open?',
    turnstileToken: 'turnstile-token'
  });
  const log = widget.panel.children[1];
  assert.ok(log.children.some(child => child.textContent === 'Willow opens at 9am.'));
  assert.ok(log.children.some(child => child.children?.[0]?.children?.[0]?.href === 'https://willow.example/hours'));
});

test('the widget refuses an invalid site key or endpoint', () => {
  assert.throws(() => widgetScript({ siteKey: 'short' }), error => error.code === 'widget_site_key_invalid');
  assert.throws(() => widgetScript({ siteKey: SITE_KEY, endpoint: 'https://evil.example/chat' }),
    error => error.code === 'widget_endpoint_invalid');
  assert.equal(WIDGET_PATH, '/widget.js');
  assert.equal(WIDGET_VERSION, 2);
});
