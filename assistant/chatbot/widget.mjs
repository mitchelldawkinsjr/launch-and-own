// The embed snippet for the customer chatbot.
//
// Served from the customer's own Worker (`GET /widget.js`), never from a
// third-party CDN, so the site keeps one script-src origin and there is no
// supply-chain hop. The only public value in the script is the Turnstile site
// key; no Workers AI, AI Search or Turnstile secret is ever sent to the browser.
//
// When Turnstile is configured but the challenge script did not load, the
// widget disables the composer instead of falling back to an unprotected POST.
// The server refuses unverified tokens anyway; this only avoids a dead click.
//
// The panel starts hidden and stays hidden while collapsed: the `hidden`
// attribute is honoured with an explicit display rule so the author flex style
// cannot override it. Reopening reuses the single Turnstile instance instead of
// rendering a second widget into the same container.

import { CHATBOT_ROUTE_PATHS } from './limits.mjs';

export const WIDGET_PATH = CHATBOT_ROUTE_PATHS.widget;
export const WIDGET_VERSION = 2;
const SITE_KEY = /^[A-Za-z0-9_-]{10,64}$/;

export function widgetScript({ siteKey, turnstile = true, endpoint = CHATBOT_ROUTE_PATHS.chat } = {}) {
  if (typeof siteKey !== 'string' || !SITE_KEY.test(siteKey)) {
    const error = new Error('A Turnstile site key is required to render the chatbot widget');
    error.code = 'widget_site_key_invalid';
    throw error;
  }
  if (typeof endpoint !== 'string' || !/^\/(?!\/)[A-Za-z0-9._/-]{1,120}$/.test(endpoint)) {
    const error = new Error('The widget endpoint must be a same-origin path');
    error.code = 'widget_endpoint_invalid';
    throw error;
  }
  const config = JSON.stringify({
    v: WIDGET_VERSION,
    siteKey,
    endpoint,
    turnstile: turnstile === true
  });

  return `/* Launch & Own customer chatbot widget v${WIDGET_VERSION} */
(function () {
  'use strict';
  var CONFIG = ${config};
  var current = document.currentScript;
  if (!current || !CONFIG.siteKey) return;
  if (document.querySelector('[data-lo-chatbot]')) return;

  var css = document.createElement('style');
  css.textContent = [
    '[data-lo-chatbot]{position:fixed;right:18px;bottom:18px;z-index:2147483000;',
    'font:14px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#16181d}',
    '[data-lo-chatbot] .lo-launch{border:0;border-radius:999px;padding:12px 18px;',
    'background:#16181d;color:#fff;cursor:pointer;box-shadow:0 6px 24px rgba(0,0,0,.22)}',
    '[data-lo-chatbot] .lo-panel{width:min(340px,calc(100vw - 36px));max-height:min(460px,',
    'calc(100vh - 36px));margin-bottom:10px;background:#fff;border-radius:14px;',
    'box-shadow:0 18px 48px rgba(0,0,0,.26);display:flex;flex-direction:column;overflow:hidden}',
    '[data-lo-chatbot] .lo-panel[hidden]{display:none!important}',
    '[data-lo-chatbot] .lo-head{padding:12px 14px;border-bottom:1px solid #eceef2;font-weight:600}',
    '[data-lo-chatbot] .lo-log{flex:1;overflow:auto;padding:12px 14px;display:flex;flex-direction:column;gap:10px}',
    '[data-lo-chatbot] .lo-msg{margin:0;white-space:pre-wrap;word-break:break-word}',
    '[data-lo-chatbot] .lo-msg.lo-user{align-self:flex-end;background:#eef2ff;padding:8px 10px;border-radius:10px}',
    '[data-lo-chatbot] .lo-cites{margin:4px 0 0;padding-left:18px;font-size:12px;color:#4a5260}',
    '[data-lo-chatbot] form{display:flex;gap:8px;padding:10px;border-top:1px solid #eceef2}',
    '[data-lo-chatbot] input{flex:1;min-width:0;border:1px solid #d7dbe2;border-radius:8px;padding:9px 10px;font:inherit}',
    '[data-lo-chatbot] button[type=submit]{border:0;border-radius:8px;padding:0 14px;background:#16181d;color:#fff;cursor:pointer}',
    '[data-lo-chatbot] button[disabled]{opacity:.55;cursor:not-allowed}',
    '[data-lo-chatbot] .lo-status{padding:0 14px 12px;font-size:12px;color:#7b4b00}',
    '[data-lo-chatbot] .lo-status[hidden]{display:none!important}',
    '[data-lo-chatbot] .lo-turnstile{padding:0 14px 12px}'
  ].join('');
  document.head.appendChild(css);

  var root = document.createElement('div');
  root.setAttribute('data-lo-chatbot', '');
  var panel = document.createElement('div');
  panel.className = 'lo-panel';
  panel.hidden = true;

  var head = document.createElement('div');
  head.className = 'lo-head';
  head.textContent = 'Ask about this site';

  var log = document.createElement('div');
  log.className = 'lo-log';
  log.setAttribute('role', 'log');
  log.setAttribute('aria-live', 'polite');

  var turnstileBox = document.createElement('div');
  turnstileBox.className = 'lo-turnstile';
  var status = document.createElement('p');
  status.className = 'lo-status';
  status.hidden = true;

  var form = document.createElement('form');
  var input = document.createElement('input');
  input.type = 'text';
  input.name = 'message';
  input.maxLength = 500;
  input.placeholder = 'Type your question';
  input.setAttribute('aria-label', 'Your question');
  var submit = document.createElement('button');
  submit.type = 'submit';
  submit.textContent = 'Send';
  form.appendChild(input);
  form.appendChild(submit);

  var launch = document.createElement('button');
  launch.type = 'button';
  launch.className = 'lo-launch';
  launch.textContent = 'Ask a question';
  launch.setAttribute('aria-expanded', 'false');

  panel.appendChild(head);
  panel.appendChild(log);
  panel.appendChild(turnstileBox);
  panel.appendChild(status);
  panel.appendChild(form);
  root.appendChild(panel);
  root.appendChild(launch);
  document.body.appendChild(root);

  var token = '';
  var widgetId = null;
  var busy = false;

  function setStatus(text) {
    status.textContent = text || '';
    status.hidden = !text;
  }

  function addMessage(role, text) {
    var p = document.createElement('p');
    p.className = 'lo-msg lo-' + role;
    p.textContent = text;
    log.appendChild(p);
    log.scrollTop = log.scrollHeight;
    return p;
  }

  function addCitations(citations) {
    if (!citations || !citations.length) return;
    var list = document.createElement('ul');
    list.className = 'lo-cites';
    citations.forEach(function (cite) {
      var item = document.createElement('li');
      var link = document.createElement('a');
      link.href = cite.url;
      link.rel = 'noopener noreferrer';
      link.target = '_blank';
      link.textContent = cite.title || cite.url;
      item.appendChild(link);
      list.appendChild(item);
    });
    log.appendChild(list);
    log.scrollTop = log.scrollHeight;
  }

  function mountTurnstile() {
    if (!CONFIG.turnstile) return true;
    if (!window.turnstile) {
      setStatus('The verification challenge did not load. Reload the page to chat.');
      submit.disabled = true;
      return false;
    }
    if (widgetId !== null) {
      // Reopening the panel reuses the existing instance. Rendering again into
      // the same container would stack two challenges and lose the callback.
      token = '';
      if (typeof window.turnstile.reset === 'function') window.turnstile.reset(widgetId);
      submit.disabled = false;
      return true;
    }
    widgetId = window.turnstile.render(turnstileBox, {
      sitekey: CONFIG.siteKey,
      callback: function (value) { token = value; setStatus(''); submit.disabled = busy; },
      'expired-callback': function () { token = ''; submit.disabled = true; },
      'error-callback': function () { setStatus('Verification failed. Reload the page to try again.'); }
    });
    return true;
  }

  launch.addEventListener('click', function () {
    var open = panel.hidden;
    panel.hidden = !open;
    launch.setAttribute('aria-expanded', String(open));
    if (!open) {
      token = '';
      return;
    }
    if (!mountTurnstile()) return;
    input.focus();
  });

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (busy) return;
    var message = input.value.trim();
    if (!message) { input.focus(); return; }
    if (CONFIG.turnstile && !token) { setStatus('Finish the verification challenge first.'); return; }
    busy = true;
    submit.disabled = true;
    setStatus('');
    addMessage('user', message);
    input.value = '';

    fetch(CONFIG.endpoint, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: message, turnstileToken: token })
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (body) {
        return { status: response.status, body: body };
      });
    }).then(function (result) {
      if (result.status === 200 && typeof result.body.answer === 'string') {
        addMessage('bot', result.body.answer);
        addCitations(result.body.citations);
      } else if (result.status === 429) {
        addMessage('bot', 'The chat is busy right now. Please try again in a minute.');
      } else if (result.status === 403) {
        addMessage('bot', 'Verification failed. Reload the page and try again.');
      } else {
        addMessage('bot', 'The chat is unavailable right now. Please contact the business directly.');
      }
    }).catch(function () {
      addMessage('bot', 'The chat is unavailable right now. Please contact the business directly.');
    }).then(function () {
      busy = false;
      submit.disabled = CONFIG.turnstile ? !token : false;
      token = '';
      if (widgetId !== null && window.turnstile && typeof window.turnstile.reset === 'function') {
        window.turnstile.reset(widgetId);
      }
    });
  });
})();`;
}
