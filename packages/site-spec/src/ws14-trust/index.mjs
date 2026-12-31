import {
  DEFAULT_MODULE_REGISTRY, defineModuleDescriptor, extendModuleRegistry, validateSchemaValue
} from '../ws5-implement/index.mjs';
import { escapeHtml } from '../../../../src/ws3-define/index.mjs';
import { renderHeading, renderCopy, renderMedia, resolveInstanceId, generateScopedCss } from '../../design-system/index.mjs';

const optional = maxChars => ({ type: 'text', allowEmpty: true, maxChars });
const required = maxChars => ({ type: 'text', required: true, minChars: 1, maxChars });
const choice = (values, required = true) => ({ type: 'enum', required, values });

export const WS14_SCHEMAS = [
  {
    id: 'trust.logo-strip',
    label: 'Trust logo strip',
    summary: 'Responsive strip of supplied client or partner names with explicit permission and alt metadata.',
    fields: {
      heading: optional(120),
      items: {
        type: 'objectList', required: true, minItems: 1, maxItems: 8,
        itemCodePrefix: 'trust_logo',
        fields: {
          label: required(60),
          alt: required(120),
          rights: choice(["owned","licensed","permission-granted"])
        }
      }
    }
  },
  {
    id: 'trust.credentials',
    label: 'Credentials panel',
    summary: 'Responsive credential cards listing supplied title, issuer and optional year or note.',
    fields: {
      heading: optional(120),
      intro: optional(260),
      items: {
        type: 'objectList', required: true, minItems: 1, maxItems: 6,
        itemCodePrefix: 'credential',
        fields: {
          title: required(100),
          issuer: required(100),
          year: optional(20),
          note: optional(200),
          alt: optional(120),
          rights: choice(["owned","licensed","permission-granted"], false)
        }
      }
    }
  },
  {
    id: 'statistics.metrics-grid',
    label: 'Metrics grid',
    summary: 'Static metric grid showing supplied values, labels and optional source context without animated counters.',
    fields: {
      heading: optional(120),
      intro: optional(260),
      items: {
        type: 'objectList', required: true, minItems: 1, maxItems: 6,
        itemCodePrefix: 'metric',
        fields: {
          value: required(24),
          label: required(80),
          note: optional(140),
          source: optional(120)
        }
      }
    }
  },
  {
    id: 'gallery.project-showcase',
    label: 'Project showcase gallery',
    summary: 'Featured project showcase with one large CSS-only local frame above supporting frames, all with alt text and rights metadata.',
    fields: {
      heading: optional(120),
      items: {
        type: 'objectList', required: true, minItems: 2, maxItems: 6,
        itemCodePrefix: 'showcase_item',
        fields: {
          title: required(100),
          alt: required(120),
          label: optional(60),
          caption: optional(200),
          rights: choice(["owned","licensed","permission-granted"])
        }
      }
    }
  },
  {
    id: 'projects.project-grid',
    label: 'Project grid',
    summary: 'Grid of project cards with CSS-only local media frames, supplied status and summary.',
    fields: {
      heading: optional(120),
      intro: optional(260),
      items: {
        type: 'objectList', required: true, minItems: 1, maxItems: 6,
        itemCodePrefix: 'project',
        fields: {
          title: required(100),
          summary: required(240),
          alt: required(120),
          status: optional(60),
          rights: choice(["owned","licensed","permission-granted"])
        }
      }
    }
  },
  {
    id: 'projects.progress-cards',
    label: 'Progress cards',
    summary: 'Project progress cards showing supplied state and status label with an accurate static visual bar.',
    fields: {
      heading: optional(120),
      intro: optional(260),
      items: {
        type: 'objectList', required: true, minItems: 1, maxItems: 6,
        itemCodePrefix: 'progress_card',
        fields: {
          title: required(100),
          progressState: choice(["planned","in-progress","complete","paused"]),
          statusLabel: required(80),
          detail: optional(200),
          alt: optional(120),
          rights: choice(["owned","licensed","permission-granted"], false)
        }
      }
    }
  }
];
export const WS14_VARIANT_IDS = Object.freeze(WS14_SCHEMAS.map(plan => plan.id));
export const WS14_MODULE_DESCRIPTORS = Object.freeze(WS14_SCHEMAS.map(plan => defineModuleDescriptor({
  id: plan.id,
  family: plan.id.split('.')[0],
  variant: plan.id.split('.')[1],
  kind: 'content',
  label: plan.label,
  description: plan.summary,
  fields: plan.fields,
  bindings: Object.keys(plan.fields),
  order: null,
  defaultPage: 'index',
  presetSupport: ['fieldnote', 'signal'],
  version: 1,
  contractVersion: 1,
  schemaVersion: 1
})));

export const WS14_MODULE_REGISTRY = extendModuleRegistry(DEFAULT_MODULE_REGISTRY, WS14_MODULE_DESCRIPTORS, {
  id: 'launch-and-own/ws14-variant-registry'
});

// WS6 supplies the scoped, responsive token styles for these closed primitives.
const copy = text => text ? renderCopy({ text }) : '';
const title = (text, level = 3) => renderHeading({ text, level });
const card = html => '<article class="lo-card">' + html + '</article>';
const grid = items => '<div class="lo-grid">' + items.join('') + '</div>';

// Categorical labels convey state without implying a completion fraction or
// exposing raw glyph sequences as broken body text.
const stateLabels = {
  planned: 'Planned',
  'in-progress': 'In progress',
  paused: 'Paused',
  complete: 'Complete'
};

const layouts = {
  'trust.logo-strip': (items, media) => grid(items.map(({ label, alt }) => media({ label, alt }))),
  'trust.credentials': (items, media) => grid(items.map(item => card(
    title(item.title) + copy(item.issuer) + copy(item.year) + copy(item.note) +
    (item.alt ? media({ alt: item.alt }) : '')
  ))),
  'statistics.metrics-grid': items => grid(items.map(item => card(
    title(item.value) + copy(item.label) + copy(item.note) + copy(item.source)
  ))),
  'gallery.project-showcase': (items, media) => {
    const [feature, ...supporting] = items.map(({ title: name, alt, label, caption }) =>
      card(title(name) + media({ alt, label: label || undefined, caption: caption || undefined }))
    );
    return feature + grid(supporting);
  },
  'projects.project-grid': (items, media) => grid(items.map(item => card(
    media({ alt: item.alt }) + title(item.title) + copy(item.status) + copy(item.summary)
  ))),
  'projects.progress-cards': (items, media) => grid(items.map(item => card(
    title(item.title) +
    '<div class="lo-stack" role="status" aria-label="Progress state: ' + escapeHtml(item.progressState) + '">' +
    copy(stateLabels[item.progressState]) + copy(item.statusLabel) +
    '</div>' +
    copy(item.detail) + (item.alt ? media({ alt: item.alt }) : '')
  )))
};

export const WS14_RENDERERS = Object.freeze(Object.fromEntries(WS14_MODULE_DESCRIPTORS.map(descriptor => [
  descriptor.id,
  ({ props, media }) => {
    const checked = validateSchemaValue(descriptor.propSchema, props);
    if (!checked.ok) throw new TypeError('Invalid ' + descriptor.id + ' props');
    const { heading, intro, items } = checked.values;
    // WS5 fields cannot express pairing: a frame needs alt and rights, a text-only item neither.
    if (items.some(({ alt, rights }) => Boolean(alt?.trim()) !== Boolean(rights))) {
      throw new TypeError('Invalid ' + descriptor.id + ' media: alt and rights are required together');
    }
    return {
      tag: 'section',
      classes: ['lo-section', 'lo-stack'],
      html: (heading ? title(heading, 2) : '') + copy(intro) + layouts[descriptor.id](items, media)
    };
  }
])));

export function renderWs14Module({ id, props }, { scopeKey, slot, preset, colorMode }) {
  if (!Object.hasOwn(WS14_RENDERERS, id)) throw new TypeError('Unknown WS14 module');
  const instanceId = resolveInstanceId({ scopeKey, slot, moduleId: id });
  const result = WS14_RENDERERS[id]({ props, media: renderMedia });
  const html = '<section data-lo-scope="' + instanceId + '" class="' +
    result.classes.join(' ') + '">' + result.html + '</section>';
  return { html, css: generateScopedCss({ instanceId, preset, colorMode }), instanceId };
}
