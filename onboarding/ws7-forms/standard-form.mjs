// Standard contact form for a site that has no contact form of its own.
//
// This is deliberately one fixed form — name, email, message — not an intake
// builder. It only inserts markup; the reviewed connection in
// `site-connection.mjs` still routes it through the existing
// `connectContactForm` so the Worker action, Turnstile widget, CSP widening and
// sent/error notes are the same code every other connection uses.
import { FormsAdapterError } from './errors.mjs';

const HTML = /\.html?$/i;
const FORM = /<form\b[^>]*>[\s\S]*?<\/form>/gi;

export const STANDARD_FORM_FIELDS = Object.freeze(['name', 'email', 'message']);

export const STANDARD_FORM_HTML =
  '<section class="lo-contact" id="contact">' +
  '<h2>Contact us</h2>' +
  '<p>Send a message and we will get back to you.</p>' +
  '<form class="lo-form" id="contact-form">' +
  '<label for="lo-name">Name</label>' +
  '<input id="lo-name" name="name" autocomplete="name" required maxlength="120">' +
  '<label for="lo-email">Email</label>' +
  '<input id="lo-email" name="email" type="email" autocomplete="email" required maxlength="254">' +
  '<label for="lo-message">Message</label>' +
  '<textarea id="lo-message" name="message" rows="5" required maxlength="4000"></textarea>' +
  '<button class="btn" type="submit">Send message</button>' +
  '</form></section>';

function refuse(code) {
  throw new FormsAdapterError(code);
}

function decodeUtf8(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** True for an HTML file this adapter can safely insert a standard form into. */
export function canAddStandardForm(file) {
  if (!file || !HTML.test(file.path || '') || !(file.bytes instanceof Uint8Array)) return false;
  const html = decodeUtf8(file.bytes);
  return html !== null && /<\/body>/i.test(html);
}

/**
 * Insert the fixed standard contact form into one page.
 * Returns `{html, formIndex}` where `formIndex` is the zero-based index of the
 * inserted `<form>` among the page's forms, so the caller can connect exactly
 * this form even when the page also has a search or newsletter box.
 */
export function insertStandardContactForm(html, { path = 'index.html' } = {}) {
  if (typeof html !== 'string' || !HTML.test(path)) refuse('page_not_html');
  if (!/<\/body>/i.test(html)) refuse('page_body_missing');
  // A previous attempt may already have inserted it; never add a second form.
  if (html.includes('id="contact-form"') && /name="message"/i.test(html)) refuse('standard_form_exists');

  const beforeMain = html.search(/<\/main>/i);
  const at = beforeMain >= 0 ? beforeMain : html.search(/<\/body>/i);
  if (at < 0) refuse('page_body_missing');
  // The inserted form's index is its position among the forms that appear
  // before the insertion point. Forms after it (for example a footer search
  // box) must not shift the index onto the wrong form.
  const formIndex = [...html.slice(0, at).matchAll(FORM)].length;
  return {
    html: html.slice(0, at) + STANDARD_FORM_HTML + html.slice(at),
    formIndex
  };
}
