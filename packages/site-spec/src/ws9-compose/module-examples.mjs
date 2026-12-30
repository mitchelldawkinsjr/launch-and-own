// WS9 generated module examples (M2 hub #313, work thread #335).
//
// Deterministic, original examples for all ten WS7/WS8 variants in both proof
// contexts (nonprofit and home services). Examples never contain fake contact
// details or testimonials; testimonials.quote-grid shows only an explicit
// omission example that the proof sites do not use. Pure ESM.

import { validateSafeText, validateNoSecrets } from '../../../../src/ws3-define/index.mjs';
import { makeError, safeLabel } from '../ws5-implement/index.mjs';
import {
  WS9_MODULE_EXAMPLES_SCHEMA,
  WS9_MODULE_EXAMPLES_VERSION,
  WS9_SUPPORTED_MODULE_IDS,
  WS9_SUPPORTED_MODULE_SET
} from './contract.mjs';
import { WS9_LIBRARY_BY_ID, getWs9Descriptor } from './descriptors.mjs';

const NONPROFIT = Object.freeze({
  name: 'Cedar Ring Learning Garden',
  tagline: 'Growing curious neighbors, one garden bed at a time',
  about: 'Cedar Ring Learning Garden pairs seasonal growing beds with free weekend workshops for families and first-time growers.',
  services: Object.freeze([
    'Seasonal growing beds',
    'Weekend family workshops',
    'Seed and tool library',
    'Volunteer work mornings'
  ])
});

const HOME_SERVICES = Object.freeze({
  name: 'Copper Latch Home Services',
  tagline: 'Careful repairs and seasonal upkeep for older homes',
  about: 'Copper Latch Home Services is a fictional neighborhood maintenance crew for small repairs, seasonal upkeep and practical home improvements.',
  services: Object.freeze([
    'Door and window adjustments',
    'Seasonal gutter clearing',
    'Fixture and trim repairs',
    'Safety checks for older homes'
  ])
});

function example(moduleEntry, extra = {}) {
  return Object.freeze({
    module: Object.freeze(moduleEntry),
    ...extra
  });
}

function variants() {
  return [
    {
      moduleId: 'navigation.classic',
      summary: 'Brand-led classic header with inline route and section navigation plus aria-current on the active page.',
      examples: {
        nonprofit: example({ id: 'navigation.classic' }, {
          specBinding: { name: NONPROFIT.name },
          note: 'Shell module first in the spec; reads spec.name only.'
        }),
        homeServices: example({ id: 'navigation.classic' }, {
          specBinding: { name: HOME_SERVICES.name },
          note: 'Multi-page navigation lists every emitted route with aria-current on the current page.'
        })
      }
    },
    {
      moduleId: 'footer.simple',
      summary: 'Quiet wrapping footer with brand and validated section or route actions.',
      examples: {
        nonprofit: example({ id: 'footer.simple' }, {
          specBinding: { name: NONPROFIT.name },
          note: 'Last module in the spec; single-page footer links to verified section anchors.'
        }),
        homeServices: example({ id: 'footer.simple' }, {
          specBinding: { name: HOME_SERVICES.name },
          note: 'Multi-page footer links to the other emitted pages only.'
        })
      }
    },
    {
      moduleId: 'hero.split',
      summary: 'Split hero statement with local CSS-only responsive visual panel and the single page h1.',
      examples: {
        nonprofit: example({ id: 'hero.split', page: 'index', key: 'welcome' }, {
          specBinding: {
            name: NONPROFIT.name,
            tagline: NONPROFIT.tagline,
            about: NONPROFIT.about
          },
          note: 'First content module on index; binds spec name, tagline and about.'
        }),
        homeServices: example({ id: 'hero.split', page: 'index', key: 'welcome' }, {
          specBinding: {
            name: HOME_SERVICES.name,
            tagline: HOME_SERVICES.tagline,
            about: HOME_SERVICES.about
          },
          note: 'First content module on the home-services index page.'
        })
      }
    },
    {
      moduleId: 'about.split-story',
      summary: 'Split story narrative with local CSS-only visual panel.',
      examples: {
        nonprofit: example({ id: 'about.split-story', page: 'index', key: 'story' }, {
          specBinding: { name: NONPROFIT.name, about: NONPROFIT.about },
          note: 'Placed before the services grid in the nonprofit proof order.'
        }),
        homeServices: example({ id: 'about.split-story', page: 'about', key: 'story' }, {
          specBinding: { name: HOME_SERVICES.name, about: HOME_SERVICES.about },
          note: 'Placed on the dedicated about page in the multi-page home-services proof.'
        })
      }
    },
    {
      moduleId: 'services.icon-grid',
      summary: 'Responsive numbered service card grid bound to validated spec services.',
      examples: {
        nonprofit: example({ id: 'services.icon-grid', page: 'index', key: 'programs' }, {
          specBinding: { services: NONPROFIT.services },
          note: 'Requires at least one verified spec service; proof uses four garden programs.'
        }),
        homeServices: example({ id: 'services.icon-grid', page: 'index', key: 'services-home' }, {
          specBinding: { services: HOME_SERVICES.services },
          note: 'Also repeated on the services page in the home-services proof.'
        })
      }
    },
    {
      moduleId: 'cta.banner',
      summary: 'Inverse call-to-action band with one validated route, fragment or mailto action.',
      examples: {
        nonprofit: example({
          id: 'cta.banner',
          page: 'index',
          key: 'volunteer-cta',
          props: {
            heading: 'Help tend the next season',
            description: 'Follow the visit notes or open the contact section to learn about volunteering.',
            actionLabel: 'See contact options'
          }
        }, {
          note: 'Action points to the verified contact section anchor; no email or external URL is invented.'
        }),
        homeServices: example({
          id: 'cta.banner',
          page: 'services',
          key: 'plan-visit',
          props: {
            heading: 'Plan a seasonal visit',
            description: 'Open the contact page for booking steps and current availability.',
            actionLabel: 'Open contact page'
          }
        }, {
          note: 'Action points to the emitted contact route; no fake contact data is supplied.'
        })
      }
    },
    {
      moduleId: 'faq.accordion',
      summary: 'Native details/summary question and answer disclosures; may be repeated with distinct keys and copy.',
      examples: {
        nonprofit: example({
          id: 'faq.accordion',
          page: 'index',
          key: 'visiting',
          props: {
            heading: 'Planning a first visit',
            intro: 'A few practical notes for neighbors visiting the garden.',
            items: [
              {
                question: 'When are the growing beds open?',
                answer: 'Beds are open during scheduled volunteer mornings and weekend workshop sessions.'
              },
              {
                question: 'Do I need experience to join a workshop?',
                answer: 'No experience is needed. Tools, gloves and a short orientation are provided.'
              }
            ]
          }
        }, {
          note: 'Repeated a second time on the same page with key workshops and different copy.'
        }),
        homeServices: example({
          id: 'faq.accordion',
          page: 'index',
          key: 'booking',
          props: {
            heading: 'How booking works',
            intro: 'A short overview of the seasonal visit steps.',
            items: [
              {
                question: 'Which repairs fit a seasonal visit?',
                answer: 'Small door, window, gutter and trim adjustments are typical seasonal visit requests.'
              },
              {
                question: 'Where are current rates listed?',
                answer: 'This proof site does not publish rates or contact details; those are available on request.'
              }
            ]
          }
        }, {
          note: 'Also repeated on the about page with a different heading and questions.'
        })
      }
    },
    {
      moduleId: 'testimonials.quote-grid',
      summary: 'Attributed quote grid; included in the component registry but intentionally omitted from both proof sites.',
      examples: {
        nonprofit: example({ id: 'testimonials.quote-grid', page: 'index', key: 'omitted' }, {
          omitted: true,
          note: 'Proof policy omits testimonials so no quote or attribution is fabricated.'
        }),
        homeServices: example({ id: 'testimonials.quote-grid', page: 'index', key: 'omitted' }, {
          omitted: true,
          note: 'Omitted from the home-services proof for the same no-fabricated-testimonial policy.'
        })
      }
    },
    {
      moduleId: 'gallery.grid',
      summary: 'Responsive CSS-only local visual frames with accessible alt text; repeatable with distinct keys.',
      examples: {
        nonprofit: example({
          id: 'gallery.grid',
          page: 'index',
          key: 'garden-panels',
          props: {
            heading: 'A walk through the garden',
            items: [
              {
                alt: 'Raised growing beds with hand-painted row markers',
                label: 'Beds',
                caption: 'A local CSS-only panel describing the raised bed area.'
              },
              {
                alt: 'Open workshop table under a simple timber shelter',
                label: 'Workshop',
                caption: 'A second local CSS-only panel describing the learning shelter.'
              }
            ]
          }
        }, {
          note: 'No image file or remote asset is emitted; frames are recorded as local CSS-only assets.'
        }),
        homeServices: example({
          id: 'gallery.grid',
          page: 'index',
          key: 'work-panels',
          props: {
            heading: 'Typical work areas',
            items: [
              {
                alt: 'Door hinge and latch adjustment diagram in warm tones',
                label: 'Doors',
                caption: 'A local CSS-only panel describing door and latch adjustments.'
              },
              {
                alt: 'Gutter run and downspout clearance diagram in cool tones',
                label: 'Gutters',
                caption: 'A second local CSS-only panel describing seasonal gutter care.'
              }
            ]
          }
        }, {
          note: 'Repeated a second time on the index page with key seasonal-checklist.'
        })
      }
    },
    {
      moduleId: 'contact.contact-details',
      summary: 'Contact panel showing validated name and optional validated email; safe placeholder when blank.',
      examples: {
        nonprofit: example({
          id: 'contact.contact-details',
          page: 'index',
          key: 'contact',
          props: {
            heading: 'Connect with Cedar Ring',
            note: 'No email address, phone number or street address is published in this proof site.'
          }
        }, {
          note: 'contactEmail is omitted, so the renderer emits the safe available-on-request placeholder.'
        }),
        homeServices: example({
          id: 'contact.contact-details',
          page: 'contact',
          key: 'contact',
          props: {
            heading: 'Contact the crew',
            note: 'No email address, phone number or street address is published in this proof site.'
          }
        }, {
          note: 'Last content module on the emitted contact page; no fake contact detail is invented.'
        })
      }
    }
  ];
}

export function buildModuleExamples() {
  const entries = variants().map(entry => {
    const descriptor = getWs9Descriptor(entry.moduleId);
    if (!descriptor) throw new Error('Missing WS9 descriptor for module example: ' + entry.moduleId);
    return Object.freeze({
      moduleId: entry.moduleId,
      library: WS9_LIBRARY_BY_ID[entry.moduleId],
      family: descriptor.family,
      variant: descriptor.variant,
      kind: descriptor.kind,
      shellSlot: descriptor.shellSlot,
      label: descriptor.label,
      description: descriptor.description,
      role: entry.summary,
      examples: Object.freeze({
        nonprofit: entry.examples.nonprofit,
        homeServices: entry.examples.homeServices
      })
    });
  });
  return Object.freeze({
    schema: WS9_MODULE_EXAMPLES_SCHEMA,
    version: WS9_MODULE_EXAMPLES_VERSION,
    variantCount: entries.length,
    variantIds: WS9_SUPPORTED_MODULE_IDS,
    notes: Object.freeze([
      'Examples are original fixture copy for the nonprofit and home-services proof contexts.',
      'WS7 shell/content variants derive props from the closed v2 spec fields; module-level props are refused for them.',
      'WS8 content variants accept closed module-level props validated by the shared WS5 typed schema.',
      'Proof sites omit testimonials.quote-grid and contactEmail so no fake contact detail or testimonial is rendered.',
      'All examples are offline, deterministic and free of remote assets.'
    ]),
    variants: Object.freeze(entries)
  });
}

function checkText(errors, value, path, { allowEmpty = false, maxChars = 650 } = {}) {
  if (typeof value !== 'string') {
    errors.push(makeError({
      code: 'example_text_invalid',
      message: 'Example text must be plain text',
      path,
      field: path
    }));
    return;
  }
  const checked = validateSafeText(value, { path, allowEmpty, maxChars });
  for (const entry of checked.errors) {
    errors.push(makeError({
      code: entry.code,
      message: entry.message,
      path,
      field: path
    }));
  }
}

function validateExample(errors, exampleValue, path, { omitAllowed = false } = {}) {
  if (!exampleValue || typeof exampleValue !== 'object' || Array.isArray(exampleValue)) {
    errors.push(makeError({
      code: 'invalid_module_example',
      message: 'Module example must be an object',
      path
    }));
    return;
  }
  const allowed = ['module', 'specBinding', 'note', 'omitted'];
  for (const key of Object.keys(exampleValue)) {
    if (!allowed.includes(key)) {
      errors.push(makeError({
        code: 'unknown_module_example_field',
        message: 'Unknown module example field: ' + safeLabel(key),
        path: path + '.' + key,
        field: key
      }));
    }
  }
  if (!exampleValue.module || typeof exampleValue.module !== 'object' || Array.isArray(exampleValue.module)) {
    errors.push(makeError({
      code: 'invalid_example_module',
      message: 'Module example requires a module entry object',
      path: path + '.module'
    }));
  } else {
    const keys = Object.keys(exampleValue.module);
    for (const key of keys) {
      if (!['id', 'page', 'key', 'props'].includes(key)) {
        errors.push(makeError({
          code: 'unknown_module_field',
          message: 'Unknown module example field: ' + safeLabel(key),
          path: path + '.module.' + key,
          field: key
        }));
      }
    }
    for (const finding of validateNoSecrets(exampleValue.module, { path: path + '.module' }).errors) {
      errors.push(makeError({
        code: finding.code,
        message: finding.message,
        path: finding.path,
        field: 'module'
      }));
    }
    if (typeof exampleValue.module.key === 'string') {
      checkText(errors, exampleValue.module.key, path + '.module.key', { maxChars: 32 });
    }
    if (exampleValue.module.props !== undefined) {
      const props = exampleValue.module.props;
      if (!props || typeof props !== 'object' || Array.isArray(props)) {
        errors.push(makeError({
          code: 'props_invalid_type',
          message: 'Module example props must be a closed object',
          path: path + '.module.props',
          field: 'props'
        }));
      } else {
        const walk = (value, localPath) => {
          if (typeof value === 'string') {
            checkText(errors, value, localPath, { allowEmpty: true, maxChars: 650 });
          } else if (Array.isArray(value)) {
            value.forEach((item, index) => walk(item, localPath + '[' + index + ']'));
          } else if (value && typeof value === 'object') {
            for (const [key, item] of Object.entries(value)) {
              walk(item, localPath + '.' + key);
            }
          }
        };
        walk(props, path + '.module.props');
      }
    }
  }
  if (exampleValue.specBinding !== undefined) {
    const walkBinding = (value, localPath) => {
      if (typeof value === 'string') checkText(errors, value, localPath, { maxChars: 650 });
      else if (Array.isArray(value)) value.forEach((item, index) => {
        if (typeof item === 'string') checkText(errors, item, localPath + '[' + index + ']', { maxChars: 85 });
      });
    };
    const binding = exampleValue.specBinding;
    if (!binding || typeof binding !== 'object' || Array.isArray(binding)) {
      errors.push(makeError({
        code: 'invalid_example_spec_binding',
        message: 'Example specBinding must be an object',
        path: path + '.specBinding'
      }));
    } else {
      for (const [key, value] of Object.entries(binding)) walkBinding(value, path + '.specBinding.' + key);
    }
  }
  if (exampleValue.note !== undefined) checkText(errors, exampleValue.note, path + '.note', { maxChars: 240 });
  if (exampleValue.omitted !== undefined && typeof exampleValue.omitted !== 'boolean') {
    errors.push(makeError({
      code: 'invalid_example_omitted_flag',
      message: 'Example omitted flag must be a boolean',
      path: path + '.omitted',
      field: 'omitted'
    }));
  }
  if (omitAllowed !== true && exampleValue.omitted === true) {
    errors.push(makeError({
      code: 'unexpected_omitted_example',
      message: 'Only testimonials.quote-grid examples may be marked omitted in proof contexts',
      path: path + '.omitted',
      field: 'omitted'
    }));
  }
}

export function validateWs9ModuleExamples(doc) {
  const errors = [];
  const push = (code, path, message) => errors.push(makeError({ code, path, message }));
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    push('invalid_module_examples', '', 'Module examples must be an object');
    return Object.freeze({ ok: false, errors: Object.freeze(errors), variantCount: 0 });
  }
  for (const key of Object.keys(doc)) {
    if (!['schema', 'version', 'variantCount', 'variantIds', 'notes', 'variants'].includes(key)) {
      push('unknown_module_examples_field', key, 'Unknown module examples field: ' + safeLabel(key));
    }
  }
  if (doc.schema !== WS9_MODULE_EXAMPLES_SCHEMA) push('invalid_module_examples_schema', 'schema', 'Invalid module examples schema');
  if (doc.version !== WS9_MODULE_EXAMPLES_VERSION) push('module_examples_version_unsupported', 'version', 'Unsupported module examples version');
  if (!Array.isArray(doc.variantIds) || doc.variantIds.join('|') !== WS9_SUPPORTED_MODULE_IDS.join('|')) {
    push('module_examples_variant_ids_mismatch', 'variantIds', 'Module examples must list the ten WS9 variants in order');
  }
  if (!Array.isArray(doc.variants) || doc.variants.length !== WS9_SUPPORTED_MODULE_IDS.length) {
    push('module_examples_variant_count_mismatch', 'variants', 'Module examples must contain ten variants');
  }
  if (doc.variantCount !== WS9_SUPPORTED_MODULE_IDS.length) {
    push('module_examples_variant_count_mismatch', 'variantCount', 'variantCount must equal 10');
  }
  const seen = new Set();
  (Array.isArray(doc.variants) ? doc.variants : []).forEach((entry, index) => {
    const path = 'variants[' + index + ']';
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      push('invalid_module_example_variant', path, 'Variant example must be an object');
      return;
    }
    if (!WS9_SUPPORTED_MODULE_SET.has(entry.moduleId)) {
      push('unknown_module_id', path + '.moduleId', 'Unknown WS9 module example id: ' + safeLabel(entry.moduleId));
      return;
    }
    if (seen.has(entry.moduleId)) push('duplicate_module_example', path + '.moduleId', 'Duplicate module example: ' + entry.moduleId);
    seen.add(entry.moduleId);
    const descriptor = getWs9Descriptor(entry.moduleId);
    if (!descriptor) return;
    if (entry.library !== WS9_LIBRARY_BY_ID[entry.moduleId]) {
      push('module_example_library_mismatch', path + '.library', 'Example library must match the source variant library');
    }
    if (entry.family !== descriptor.family || entry.variant !== descriptor.variant || entry.kind !== descriptor.kind) {
      push('module_example_identity_mismatch', path, 'Example identity must match the WS9 descriptor');
    }
    if (typeof entry.role !== 'string') {
      push('invalid_module_example_role', path + '.role', 'Example role summary must be plain text');
    } else {
      checkText(errors, entry.role, path + '.role', { maxChars: 300 });
    }
    if (!entry.examples || typeof entry.examples !== 'object' || Array.isArray(entry.examples)) {
      push('module_example_contexts_required', path + '.examples', 'Examples require nonprofit and homeServices contexts');
      return;
    }
    for (const context of ['nonprofit', 'homeServices']) {
      if (!entry.examples[context]) {
        push('module_example_context_missing', path + '.examples.' + context, 'Missing example for ' + context);
        continue;
      }
      validateExample(errors, entry.examples[context], path + '.examples.' + context, {
        omitAllowed: entry.moduleId === 'testimonials.quote-grid'
      });
      const exampleModule = entry.examples[context].module;
      if (exampleModule && typeof exampleModule === 'object') {
        if (exampleModule.id !== entry.moduleId) {
          push('module_example_id_mismatch', path + '.examples.' + context + '.module.id', 'Example module id must match its variant');
        }
        if (entry.library === 'ws7' && exampleModule.props !== undefined) {
          push('props_not_allowed_for_builtin', path + '.examples.' + context + '.module.props', 'WS7 examples derive props from spec fields, not module props');
        }
      }
    }
  });
  for (const id of WS9_SUPPORTED_MODULE_IDS) {
    if (!seen.has(id)) push('missing_module_example', 'variants', 'Missing module example for ' + id);
  }
  return Object.freeze({
    ok: errors.length === 0,
    errors: Object.freeze(errors),
    variantCount: Array.isArray(doc.variants) ? doc.variants.length : 0
  });
}
