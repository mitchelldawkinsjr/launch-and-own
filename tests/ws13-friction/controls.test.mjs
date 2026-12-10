// WS13 rendered-control tests.
//
// The rehearsal must count what the owner is actually shown. These tests drive
// the form reader with synthetic rendered markup: every input, select,
// textarea and acknowledgement is read; an undeclared control is refused; and
// a field that asks for a known fact, a secret or a copied identifier is
// classified as such instead of defaulting to configuration.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  classifyAddFormField,
  parseAddForm,
  readAddForm
} from './support.mjs';

function card(serviceId, inner) {
  return '<article class="was-card" id="' + serviceId + '"><h3>Test service</h3>' +
    '<form action="/services/add" method="POST">' +
    '<input type="hidden" name="csrf" value="test-csrf">' +
    '<input type="hidden" name="site" value="test-site">' +
    '<input type="hidden" name="service" value="' + serviceId + '">' +
    inner +
    '<button type="submit">Add</button></form></article>';
}

const DOMAIN_ACK =
  '<input type="checkbox" name="ack_dns-tls-completion" value="yes">';

test('a textarea is read as a rendered control, not ignored', () => {
  const html = card('domain',
    '<textarea name="hostname"></textarea>' + DOMAIN_ACK);
  const parsed = parseAddForm(html, 'domain');
  assert.deepEqual(parsed.visibleInputs.map(input => input.name), ['hostname']);
  assert.equal(parsed.visibleInputs[0].element, 'textarea');
  const form = readAddForm(parsed, 'domain');
  assert.equal(form.fields.length, 1);
  assert.equal(form.fields[0].inputClass, 'configuration');
  assert.equal(form.fields[0].fact, 'pages_domain.hostname');
});

test('an undeclared textarea fails the form instead of being skipped', () => {
  const html = card('domain',
    '<input name="hostname" type="text">' +
    '<textarea name="notes"></textarea>' + DOMAIN_ACK);
  assert.throws(() => readAddForm(parseAddForm(html, 'domain'), 'domain'),
    /undeclared textarea control: notes/);
});

test('an undeclared input fails the form instead of defaulting to configuration', () => {
  const html = card('domain',
    '<input name="hostname" type="text">' +
    '<input name="account_id" type="text">' + DOMAIN_ACK);
  assert.throws(() => readAddForm(parseAddForm(html, 'domain'), 'domain'),
    /undeclared input control: account_id/);
});

test('an extra acknowledgement box is refused, never ticked silently', () => {
  const html = card('domain',
    '<input name="hostname" type="text">' + DOMAIN_ACK +
    '<input type="checkbox" name="ack_extra-permission" value="yes">');
  assert.throws(() => readAddForm(parseAddForm(html, 'domain'), 'domain'),
    /undeclared acknowledgement: ack_extra-permission/);
});

test('a missing required acknowledgement fails the form', () => {
  const html = card('domain', '<input name="hostname" type="text">');
  assert.throws(() => readAddForm(parseAddForm(html, 'domain'), 'domain'),
    /does not collect the required acknowledgement: ack_dns-tls-completion/);
});

test('a known fact is classified as re-entry with a fact name that can match', () => {
  assert.deepEqual(classifyAddFormField({
    name: 'name', key: 'name', label: 'Website name', resourceKey: 'site', kind: 'text'
  }), { inputClass: 'reentry', fact: 'site.name' });
  assert.deepEqual(classifyAddFormField({
    name: 'project_name', key: 'name', label: 'Project name',
    resourceKey: 'project', kind: 'text'
  }), { inputClass: 'reentry', fact: 'project.name' });
  // A generic declared resource key must not hide a re-entry: the rendered
  // name is mapped back to the exact derived fact.
  assert.deepEqual(classifyAddFormField({
    name: 'project_name', key: 'name', label: 'Project name',
    resourceKey: 'service_input', kind: 'text'
  }), { inputClass: 'reentry', fact: 'project.name' });
  assert.deepEqual(classifyAddFormField({
    name: 'website_name', key: 'label', label: 'Website name',
    resourceKey: 'service_input', kind: 'text'
  }), { inputClass: 'reentry', fact: 'site.name' });
});

test('a secret or copied identifier keeps its own class', () => {
  assert.equal(classifyAddFormField({
    name: 'api_token', key: 'token', label: 'API token', resourceKey: 'provider', kind: 'text'
  }).inputClass, 'secret');
  assert.equal(classifyAddFormField({
    name: 'account_id', key: 'id', label: 'Account id', resourceKey: 'account', kind: 'text'
  }).inputClass, 'identifier');
  assert.equal(classifyAddFormField({
    name: 'installation_id', key: 'id', label: 'Installation id',
    resourceKey: 'installation', kind: 'text'
  }).inputClass, 'identifier');
});

test('a genuine configuration field stays configuration', () => {
  assert.deepEqual(classifyAddFormField({
    name: 'hostname', key: 'hostname', label: 'The website address you own',
    resourceKey: 'pages_domain', kind: 'hostname'
  }), { inputClass: 'configuration', fact: 'pages_domain.hostname' });
  assert.deepEqual(classifyAddFormField({
    name: 'destination', key: 'destination', label: 'Your existing inbox',
    resourceKey: 'email_rule', kind: 'email'
  }), { inputClass: 'configuration', fact: 'email_rule.destination' });
});
