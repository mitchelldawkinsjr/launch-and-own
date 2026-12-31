// WS19 site-document validation (M4 hub #313).
//
// Validates the owned multi-page/one-page document: layout and appearance,
// shell variants, services/articles collections, explicit opt-in sections
// through the WS17 reconciled module registry, deterministic route generation,
// collection-slug uniqueness, breadcrumb/anchor summary and contact-form
// dependencies. Reuses WS2/WS3/WS4/WS5/WS6/WS17 primitives without editing
// shared files. Pure ESM: no Node built-ins, DOM globals, network or callbacks.

import {
  COLOR_MODES,
  DENSITY_MODES,
  PRESETS,
  canonicalJson,
  sha256Hex
} from '../../../../src/ws2-define/index.mjs';
import {
  validateContactFormAttachment,
  validateEmailAddress,
  validateNoSecrets,
  validateSafeText
} from '../../../../src/ws3-define/index.mjs';
import {
  resolveAppearance,
  validateBranding
} from '../../design-system/index.mjs';
import {
  makeError,
  safeLabel
} from '../ws5-implement/index.mjs';
import {
  getWs17Descriptor,
  validateWs17ModuleProps
} from '../ws17-registry/index.mjs';
import {
  MULTI_PAGE_SPEC_SCHEMA,
  MULTI_PAGE_SPEC_VERSION,
  WS19_BASE_PAGE_TYPES,
  WS19_COLLECTION_DETAIL_MODULE,
  WS19_COLLECTION_INDEX_MODULE,
  WS19_DETAIL_PAGE_TYPES,
  WS19_LIMITS,
  WS19_PAGE_TYPES,
  WS19_SECTION_KEY_PATTERN,
  WS19_SHELL_SLOTS,
  WS19_VALIDATION_SCHEMA,
  WS19_VALIDATION_VERSION
} from './contract.mjs';
import {
  buildBreadcrumbs,
  buildWs19RoutePlan,
  validateWs19RoutePlan,
  validateWs19Slug
} from './routes.mjs';

const TOP_LEVEL_KEYS = Object.freeze(['schema', 'version', 'site', 'shell', 'collections', 'pages']);
const SITE_KEYS = Object.freeze([
  'name', 'tagline', 'about', 'contactEmail', 'preset', 'colorMode', 'density', 'branding', 'layout'
]);
const SHELL_KEYS = Object.freeze(['header', 'footer']);
const SHELL_SLOT_KEYS = Object.freeze(['module', 'props']);
const COLLECTION_KEYS = Object.freeze(['services', 'articles']);
const SERVICE_KEYS = Object.freeze(['slug', 'name', 'summary', 'body', 'highlights']);
const ARTICLE_KEYS = Object.freeze(['slug', 'title', 'summary', 'body', 'date', 'category', 'author', 'readTime']);
const BASE_PAGE_KEYS = Object.freeze(['title', 'description', 'heading', 'sections']);
const DETAIL_PAGE_KEYS = Object.freeze(['sections']);
const SECTION_KEYS = Object.freeze(['key', 'module', 'props']);
const COLLECTION_INDEX_KEYS = Object.freeze(['collection', 'heading', 'intro', 'layout']);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizeText(value) {
  return String(value).trim().replace(/\s+/g, ' ');
}

function moduleContextPage(pageKey) {
  if (pageKey === 'home' || pageKey === 'blog' || pageKey === 'service-detail' || pageKey === 'article-detail') {
    return 'index';
  }
  return pageKey;
}

function errorKey(entry) {
  return [
    entry.code,
    entry.path ?? '',
    entry.field ?? '',
    entry.page ?? '',
    entry.moduleIndex ?? '',
    entry.moduleId ?? ''
  ].join('|');
}

function createCollector() {
  const errors = [];
  const seen = new Set();
  return {
    errors,
    push(entry) {
      const normalized = makeError(entry);
      const key = errorKey(normalized);
      if (seen.has(key)) return;
      seen.add(key);
      errors.push(normalized);
    }
  };
}

function fieldFromPath(path) {
  if (typeof path !== 'string' || path.length === 0) return null;
  const clean = path.replace(/\[[0-9]+\]/g, '');
  const index = clean.lastIndexOf('.');
  return index >= 0 ? clean.slice(index + 1) : clean;
}

function createPush(collector, basePath) {
  return function push(code, path, message, {
    field = null,
    page = null,
    moduleIndex = null,
    moduleId = null,
    hint = null
  } = {}) {
    const relative = typeof path === 'string' && path.length > 0
      ? (path.startsWith('site.') || path.startsWith('shell.') || path.startsWith('collections.') ||
        path.startsWith('pages.') || path.startsWith('schema') || path.startsWith('version')
        ? path
        : path)
      : '';
    const fullPath = relative.length > 0 ? basePath + '.' + relative : basePath;
    collector.push({
      code,
      message,
      path: fullPath,
      field: field ?? fieldFromPath(relative),
      page,
      moduleIndex,
      moduleId,
      hint
    });
  };
}

function checkText(raw, {
  push,
  path,
  field,
  maxChars,
  required = false,
  allowEmpty = true,
  page = null
}) {
  if (raw === undefined || raw === null) {
    if (required) push('text_required', path, field + ' is required', { field, page });
    return { ok: !required, value: '' };
  }
  if (typeof raw !== 'string') {
    push('invalid_text_type', path, field + ' must be plain text', { field, page });
    return { ok: false, value: '' };
  }
  const normalized = normalizeText(raw);
  if (normalized.length > maxChars) {
    push('text_too_long', path, field + ' must be at most ' + maxChars + ' characters', { field, page });
  }
  if (required && normalized.length === 0) {
    push('text_required', path, field + ' is required', { field, page });
  }
  const checked = validateSafeText(raw, {
    path,
    minChars: required ? 1 : 0,
    maxChars,
    allowEmpty: required ? false : allowEmpty
  });
  for (const entry of checked.errors) {
    if (['text_required', 'text_too_short', 'text_too_long'].includes(entry.code)) continue;
    push(entry.code, path, field + ': ' + entry.message, { field, page });
  }
  return { ok: true, value: normalized };
}

function checkEnum(raw, { push, path, field, values, required = false, fallback = null, page = null }) {
  if (raw === undefined || raw === null) {
    if (required) {
      push('field_required', path, field + ' is required', { field, page });
      return { ok: false, value: null };
    }
    return { ok: true, value: fallback };
  }
  if (typeof raw !== 'string' || !values.includes(raw)) {
    push('invalid_enum_value', path, field + ' must be one of: ' + values.join(', '), { field, page });
    return { ok: false, value: null };
  }
  return { ok: true, value: raw };
}

function validateServiceEntry(entry, index, { push, collectionErrors, seenSlugs, pathPrefix }) {
  const path = pathPrefix + '[' + index + ']';
  if (!isPlainObject(entry)) {
    push('invalid_collection_entry', path, 'Service entry must be an object', { field: 'services' });
    return null;
  }
  for (const key of Object.keys(entry)) {
    if (!SERVICE_KEYS.includes(key)) {
      push('unknown_field', path + '.' + key, 'Unknown service field: ' + safeLabel(key), { field: key });
      collectionErrors.push(key);
    }
  }
  const slugCheck = validateWs19Slug(entry.slug, { path: path + '.slug', field: 'slug' });
  let slug = null;
  if (!slugCheck.ok) {
    for (const item of slugCheck.errors) push(item.code, path + '.slug', item.message, { field: 'slug' });
    collectionErrors.push('slug');
  } else {
    slug = slugCheck.slug;
    if (seenSlugs.has(slug)) {
      push('duplicate_slug', path + '.slug', 'Service slug must be unique: ' + safeLabel(slug), { field: 'slug' });
      collectionErrors.push('slug');
    } else {
      seenSlugs.add(slug);
    }
  }
  const name = checkText(entry.name, { push, path: path + '.name', field: 'name', maxChars: 80, required: true });
  const summary = checkText(entry.summary, { push, path: path + '.summary', field: 'summary', maxChars: 220, required: true });
  const body = checkText(entry.body, { push, path: path + '.body', field: 'body', maxChars: 650, required: true });
  let highlights = [];
  if (entry.highlights !== undefined) {
    if (!Array.isArray(entry.highlights)) {
      push('invalid_highlights', path + '.highlights', 'Service highlights must be an array of text', { field: 'highlights' });
      collectionErrors.push('highlights');
    } else if (entry.highlights.length > 5) {
      push('too_many_highlights', path + '.highlights', 'A service may have at most five highlights', { field: 'highlights' });
      collectionErrors.push('highlights');
    } else {
      entry.highlights.forEach((item, itemIndex) => {
        const checked = checkText(item, {
          push,
          path: path + '.highlights[' + itemIndex + ']',
          field: 'highlights',
          maxChars: 100,
          required: true
        });
        highlights.push(checked.value);
      });
    }
  }
  return {
    slug,
    name: name.value,
    summary: summary.value,
    body: body.value,
    highlights: Object.freeze(highlights)
  };
}

function validateArticleEntry(entry, index, { push, collectionErrors, seenSlugs, pathPrefix }) {
  const path = pathPrefix + '[' + index + ']';
  if (!isPlainObject(entry)) {
    push('invalid_collection_entry', path, 'Article entry must be an object', { field: 'articles' });
    return null;
  }
  for (const key of Object.keys(entry)) {
    if (!ARTICLE_KEYS.includes(key)) {
      push('unknown_field', path + '.' + key, 'Unknown article field: ' + safeLabel(key), { field: key });
      collectionErrors.push(key);
    }
  }
  const slugCheck = validateWs19Slug(entry.slug, { path: path + '.slug', field: 'slug' });
  let slug = null;
  if (!slugCheck.ok) {
    for (const item of slugCheck.errors) push(item.code, path + '.slug', item.message, { field: 'slug' });
    collectionErrors.push('slug');
  } else {
    slug = slugCheck.slug;
    if (seenSlugs.has(slug)) {
      push('duplicate_slug', path + '.slug', 'Article slug must be unique: ' + safeLabel(slug), { field: 'slug' });
      collectionErrors.push('slug');
    } else {
      seenSlugs.add(slug);
    }
  }
  const title = checkText(entry.title, { push, path: path + '.title', field: 'title', maxChars: 120, required: true });
  const summary = checkText(entry.summary, { push, path: path + '.summary', field: 'summary', maxChars: 260, required: true });
  const body = checkText(entry.body, { push, path: path + '.body', field: 'body', maxChars: 650, required: true });
  const date = checkText(entry.date, { push, path: path + '.date', field: 'date', maxChars: 40, required: false, allowEmpty: true });
  const category = checkText(entry.category, { push, path: path + '.category', field: 'category', maxChars: 60, required: false, allowEmpty: true });
  const author = checkText(entry.author, { push, path: path + '.author', field: 'author', maxChars: 80, required: false, allowEmpty: true });
  const readTime = checkText(entry.readTime, { push, path: path + '.readTime', field: 'readTime', maxChars: 40, required: false, allowEmpty: true });
  return {
    slug,
    title: title.value,
    summary: summary.value,
    body: body.value,
    date: date.value,
    category: category.value,
    author: author.value,
    readTime: readTime.value
  };
}

function sourceFromSite(fieldSource, site, services) {
  if (typeof fieldSource !== 'string' || !fieldSource.startsWith('spec.')) return undefined;
  const sourceName = fieldSource.slice('spec.'.length);
  if (sourceName === 'name') return site.name || undefined;
  if (sourceName === 'tagline') return site.tagline ? site.tagline : undefined;
  if (sourceName === 'about') return site.about ? site.about : undefined;
  if (sourceName === 'contactEmail') return site.contactEmail ? site.contactEmail : undefined;
  if (sourceName === 'services') {
    const names = services.map(entry => entry.name).filter(name => typeof name === 'string' && name.length > 0);
    return names.length > 0 ? names : undefined;
  }
  return undefined;
}

function validateCollectionIndexSection(rawProps, { push, path, pageKey, moduleIndex }) {
  const props = rawProps === undefined ? {} : rawProps;
  if (!isPlainObject(props)) {
    push('props_invalid_type', path + '.props', 'Module props for ' + WS19_COLLECTION_INDEX_MODULE + ' must be a closed object', {
      field: 'props',
      page: pageKey,
      moduleIndex,
      moduleId: WS19_COLLECTION_INDEX_MODULE
    });
    return null;
  }
  for (const key of Object.keys(props)) {
    if (!COLLECTION_INDEX_KEYS.includes(key)) {
      push('unknown_field', path + '.props.' + key, 'Unknown collection-index prop: ' + safeLabel(key), {
        field: key,
        page: pageKey,
        moduleIndex,
        moduleId: WS19_COLLECTION_INDEX_MODULE
      });
    }
  }
  const collection = checkEnum(props.collection, {
    push,
    path: path + '.props.collection',
    field: 'collection',
    values: ['services', 'articles'],
    required: true,
    page: pageKey
  });
  const heading = checkText(props.heading, {
    push,
    path: path + '.props.heading',
    field: 'heading',
    maxChars: 120,
    required: false,
    allowEmpty: true,
    page: pageKey
  });
  const intro = checkText(props.intro, {
    push,
    path: path + '.props.intro',
    field: 'intro',
    maxChars: 260,
    required: false,
    allowEmpty: true,
    page: pageKey
  });
  const layout = checkEnum(props.layout, {
    push,
    path: path + '.props.layout',
    field: 'layout',
    values: ['grid', 'list'],
    required: false,
    fallback: 'grid',
    page: pageKey
  });
  return Object.freeze({
    collection: collection.value ?? 'services',
    heading: heading.value,
    intro: intro.value,
    layout: layout.value ?? 'grid'
  });
}

function validateSections(rawSections, {
  push,
  pathPrefix,
  pageKey,
  layout,
  preset,
  site,
  services,
  state
}) {
  const errorsBefore = push.errors.length;
  if (!Array.isArray(rawSections)) {
    push('sections_required', pathPrefix + '.sections', 'Page sections must be an explicit opt-in array', {
      field: 'sections',
      page: pageKey
    });
    return { sections: [], sectionErrors: true };
  }
  const isDetail = WS19_DETAIL_PAGE_TYPES.includes(pageKey);
  const maxSections = isDetail ? WS19_LIMITS.maxDetailTemplateSections : WS19_LIMITS.maxSectionsPerPage;
  if (rawSections.length > maxSections) {
    push('too_many_sections', pathPrefix + '.sections', 'Page has more than ' + maxSections + ' sections', {
      field: 'sections',
      page: pageKey
    });
  }
  const normalized = [];
  const seenKeys = new Set();
  rawSections.forEach((section, index) => {
    const sectionPath = pathPrefix + '.sections[' + index + ']';
    if (!isPlainObject(section)) {
      push('invalid_section', sectionPath, 'Section must be an object with module and optional props', {
        field: 'sections',
        page: pageKey,
        moduleIndex: index
      });
      return;
    }
    for (const key of Object.keys(section)) {
      if (!SECTION_KEYS.includes(key)) {
        push('unknown_field', sectionPath + '.' + key, 'Unknown section field: ' + safeLabel(key), {
          field: key,
          page: pageKey,
          moduleIndex: index
        });
      }
    }
    const keyValue = section.key === undefined ? 'section-' + (index + 1) : section.key;
    if (typeof keyValue !== 'string' || !WS19_SECTION_KEY_PATTERN.test(keyValue)) {
      push('invalid_section_key', sectionPath + '.key', 'Section key must be a bounded lowercase identifier', {
        field: 'key',
        page: pageKey,
        moduleIndex: index
      });
    } else if (seenKeys.has(keyValue)) {
      push('duplicate_section_key', sectionPath + '.key', 'Duplicate section key on page: ' + safeLabel(keyValue), {
        field: 'key',
        page: pageKey,
        moduleIndex: index
      });
    } else {
      seenKeys.add(keyValue);
    }
    const moduleId = section.module;
    if (typeof moduleId !== 'string' || moduleId.length === 0) {
      push('unknown_module_id', sectionPath + '.module', 'Section module id is required', {
        field: 'module',
        page: pageKey,
        moduleIndex: index
      });
      return;
    }
    if (moduleId.startsWith('ws19.')) {
      if (moduleId !== WS19_COLLECTION_INDEX_MODULE) {
        push('unknown_module_id', sectionPath + '.module', 'Unknown WS19 section module: ' + safeLabel(moduleId), {
          field: 'module',
          page: pageKey,
          moduleIndex: index,
          moduleId
        });
        return;
      }
      const value = validateCollectionIndexSection(section.props, {
        push,
        path: sectionPath,
        pageKey,
        moduleIndex: index
      });
      normalized.push({
        key: keyValue,
        module: moduleId,
        family: 'collection',
        variant: 'index',
        kind: 'ws19',
        index,
        props: value ?? Object.freeze({ collection: 'services', heading: '', intro: '', layout: 'grid' })
      });
      return;
    }
    const descriptor = getWs17Descriptor(moduleId);
    if (!descriptor) {
      push('unknown_module_id', sectionPath + '.module', 'Unknown module id: ' + safeLabel(moduleId), {
        field: 'module',
        page: pageKey,
        moduleIndex: index,
        moduleId
      });
      return;
    }
    if (descriptor.kind !== 'content') {
      push('module_not_allowed_as_section', sectionPath + '.module', 'Shell module must be configured in shell.header or shell.footer, not as a section', {
        field: 'module',
        page: pageKey,
        moduleIndex: index,
        moduleId
      });
      return;
    }
    if (!Array.isArray(descriptor.presetSupport) || !descriptor.presetSupport.includes(preset)) {
      push('module_not_supported_by_preset', sectionPath + '.module', 'Module is not supported by the selected preset', {
        field: 'module',
        page: pageKey,
        moduleIndex: index,
        moduleId
      });
      return;
    }
    if (section.props !== undefined && !isPlainObject(section.props)) {
      push('props_invalid_type', sectionPath + '.props', 'Module props for ' + safeLabel(moduleId) + ' must be a closed object', {
        field: 'props',
        page: pageKey,
        moduleIndex: index,
        moduleId
      });
      return;
    }
    const rawProps = section.props === undefined ? {} : { ...section.props };
    for (const [fieldName, fieldDefinition] of Object.entries(descriptor.propSchema?.fields ?? {})) {
      if (rawProps[fieldName] !== undefined) continue;
      if (typeof fieldDefinition.source !== 'string' || !fieldDefinition.source.startsWith('spec.')) continue;
      const derived = sourceFromSite(fieldDefinition.source, site, services);
      if (derived !== undefined) rawProps[fieldName] = derived;
    }
    const checked = validateWs17ModuleProps(moduleId, rawProps, {
      path: sectionPath + '.props',
      context: { page: moduleContextPage(pageKey), layout, moduleIndex: index, moduleId }
    });
    if (!checked.ok) {
      for (const entry of checked.errors) {
        push(entry.code, sectionPath + '.props', 'Module props failed validation for ' + safeLabel(moduleId), {
          field: 'props',
          page: pageKey,
          moduleIndex: index,
          moduleId
        });
      }
      return;
    }
    const props = checked.values;
    for (const contentField of descriptor.requires?.contentFields ?? []) {
      const supplied = props[contentField];
      const present = Array.isArray(supplied) ? supplied.length > 0 : typeof supplied === 'string' && supplied.trim().length > 0;
      if (!present) {
        push('missing_content_dependency', sectionPath + '.props.' + contentField, 'Module requires a non-empty ' + contentField + ' content field', {
          field: contentField,
          page: pageKey,
          moduleIndex: index,
          moduleId
        });
      }
    }
    if (descriptor.requires?.attachment === 'contactForm') state.usesContactForm = true;
    normalized.push({
      key: keyValue,
      module: moduleId,
      family: descriptor.family,
      variant: descriptor.variant,
      kind: 'content',
      index,
      props
    });
  });

  const heroPositions = normalized
    .map((section, position) => section.family === 'hero' ? position : -1)
    .filter(position => position >= 0);
  if (heroPositions.length > 1) {
    push('duplicate_hero_on_page', pathPrefix + '.sections', 'At most one hero section is allowed per page', {
      field: 'sections',
      page: pageKey
    });
  }
  if (heroPositions.length === 1 && heroPositions[0] !== 0) {
    push('hero_must_be_first_content', pathPrefix + '.sections[' + (normalized[heroPositions[0]]?.index ?? 0) + ']', 'Hero must be the first content section on the page', {
      field: 'sections',
      page: pageKey,
      moduleId: normalized[heroPositions[0]]?.module ?? null
    });
  }
  if (isDetail && heroPositions.length > 0) {
    push('hero_not_allowed_on_detail_template', pathPrefix + '.sections', 'Collection detail templates cannot contain a hero section because the detail entry owns the page h1', {
      field: 'sections',
      page: pageKey
    });
  }
  const contactPositions = normalized
    .map((section, position) => section.family === 'contact' ? position : -1)
    .filter(position => position >= 0);
  if (contactPositions.length > 1) {
    push('duplicate_contact_on_page', pathPrefix + '.sections', 'At most one contact section is allowed per page', {
      field: 'sections',
      page: pageKey
    });
  }
  if (contactPositions.length === 1 && contactPositions[0] !== normalized.length - 1) {
    push('contact_must_be_last_content', pathPrefix + '.sections', 'Contact section must be the last section on the page', {
      field: 'sections',
      page: pageKey
    });
  }
  return {
    sections: Object.freeze(normalized),
    sectionErrors: push.errors.length > errorsBefore
  };
}

export function ws19SpecDigest(model) {
  const source = isPlainObject(model)
    ? {
      schema: MULTI_PAGE_SPEC_SCHEMA,
      version: MULTI_PAGE_SPEC_VERSION,
      site: model.site,
      shell: model.shell,
      collections: model.collections,
      pages: model.pages
    }
    : model;
  return sha256Hex(canonicalJson(source));
}

export function validateWs19Spec(input, options = {}) {
  if (options !== undefined && !isPlainObject(options)) {
    throw new TypeError('validateWs19Spec options must be an object');
  }
  const opts = options ?? {};
  for (const key of Object.keys(opts)) {
    if (!['contactForm', 'path'].includes(key)) {
      throw new TypeError('Unknown validateWs19Spec option: ' + safeLabel(key));
    }
  }
  const basePath = typeof opts.path === 'string' && opts.path.length > 0 ? opts.path : 'spec';
  const collector = createCollector();
  const push = createPush(collector, basePath);
  push.errors = collector.errors;

  if (!isPlainObject(input)) {
    push('invalid_site_spec', '', 'WS19 site document must be an object');
    return Object.freeze({
      schema: WS19_VALIDATION_SCHEMA,
      version: WS19_VALIDATION_VERSION,
      ok: false,
      errors: Object.freeze(collector.errors),
      normalized: null,
      routePlan: null,
      breadcrumbs: Object.freeze({}),
      summary: Object.freeze({
        layout: null,
        routeCount: 0,
        pageCount: 0,
        collectionRouteCount: 0,
        serviceCount: 0,
        articleCount: 0,
        sectionCount: 0,
        moduleCounts: Object.freeze({}),
        repeatedModulesOnPage: Object.freeze([]),
        repeatedModulesAcrossPages: Object.freeze([]),
        usedModules: Object.freeze([]),
        generatedBreadcrumbCount: 0,
        specDigest: null
      })
    });
  }

  for (const finding of validateNoSecrets(input, { path: basePath }).errors) {
    const relative = finding.path === basePath
      ? ''
      : finding.path.startsWith(basePath + '.') ? finding.path.slice(basePath.length + 1) : finding.path;
    push(finding.code, relative, 'Secret-like value is not allowed in the WS19 site document');
  }
  for (const key of Object.keys(input)) {
    if (!TOP_LEVEL_KEYS.includes(key)) {
      push('unknown_field', key, 'Unknown WS19 site document field: ' + safeLabel(key), { field: key });
    }
  }
  if (input.schema !== MULTI_PAGE_SPEC_SCHEMA) {
    push('invalid_schema', 'schema', 'WS19 site document requires schema ' + MULTI_PAGE_SPEC_SCHEMA, { field: 'schema' });
  }
  if (input.version !== MULTI_PAGE_SPEC_VERSION) {
    push('unsupported_version', 'version', 'WS19 site document requires version ' + MULTI_PAGE_SPEC_VERSION, { field: 'version' });
  }

  // Site / appearance ------------------------------------------------------
  const rawSite = isPlainObject(input.site) ? input.site : null;
  if (!rawSite) {
    push('site_required', 'site', 'site must be an object with name, preset and layout', { field: 'site' });
  } else {
    for (const key of Object.keys(rawSite)) {
      if (!SITE_KEYS.includes(key)) {
        push('unknown_field', 'site.' + key, 'Unknown site field: ' + safeLabel(key), { field: key });
      }
    }
  }
  const siteSource = rawSite ?? {};
  const name = checkText(siteSource.name, { push, path: 'site.name', field: 'name', maxChars: 80, required: true });
  const tagline = checkText(siteSource.tagline, { push, path: 'site.tagline', field: 'tagline', maxChars: 140, required: false, allowEmpty: true });
  const about = checkText(siteSource.about, { push, path: 'site.about', field: 'about', maxChars: 650, required: false, allowEmpty: true });
  let contactEmail = '';
  if (siteSource.contactEmail !== undefined) {
    if (typeof siteSource.contactEmail !== 'string') {
      push('contact_email_invalid_type', 'site.contactEmail', 'contactEmail must be plain text', { field: 'contactEmail' });
    } else {
      const checked = validateEmailAddress(siteSource.contactEmail, {
        path: 'site.contactEmail',
        maxChars: 254,
        allowEmpty: true
      });
      for (const entry of checked.errors) {
        if (['email_too_long', 'email_required'].includes(entry.code)) continue;
        push(entry.code === 'invalid_email' ? 'contact_email_invalid' : entry.code, 'site.contactEmail', 'contactEmail: ' + entry.message, { field: 'contactEmail' });
      }
      contactEmail = normalizeText(siteSource.contactEmail);
    }
  }
  const preset = checkEnum(siteSource.preset, {
    push,
    path: 'site.preset',
    field: 'preset',
    values: Object.keys(PRESETS),
    required: true
  });
  const presetDefaultColor = preset.ok && preset.value ? PRESETS[preset.value].defaultColorMode : null;
  const presetDefaultDensity = preset.ok && preset.value ? PRESETS[preset.value].defaultDensity : null;
  const colorMode = checkEnum(siteSource.colorMode, {
    push,
    path: 'site.colorMode',
    field: 'colorMode',
    values: [...COLOR_MODES],
    required: false,
    fallback: presetDefaultColor
  });
  const density = checkEnum(siteSource.density, {
    push,
    path: 'site.density',
    field: 'density',
    values: [...DENSITY_MODES],
    required: false,
    fallback: presetDefaultDensity
  });
  const layout = checkEnum(siteSource.layout, {
    push,
    path: 'site.layout',
    field: 'layout',
    values: ['single-page', 'multi-page'],
    required: true
  });
  let brandingValue = Object.freeze({});
  if (siteSource.branding !== undefined) {
    const brandingCheck = validateBranding(siteSource.branding, { path: 'site.branding' });
    if (!brandingCheck.ok) {
      for (const entry of brandingCheck.errors) {
        push(entry.code, entry.path.startsWith('site.') ? entry.path.slice('site.'.length) : entry.path, entry.message, { field: 'branding' });
      }
    } else {
      brandingValue = brandingCheck.value;
    }
  }
  let appearance = null;
  if (name.ok && preset.ok && preset.value && colorMode.ok && colorMode.value && density.ok && density.value) {
    try {
      appearance = resolveAppearance({
        preset: preset.value,
        colorMode: colorMode.value,
        density: density.value,
        branding: brandingValue
      });
    } catch (error) {
      const details = Array.isArray(error?.errors) && error.errors.length > 0
        ? error.errors
        : [{ code: typeof error?.code === 'string' ? error.code : 'invalid_appearance', path: 'site.branding', message: 'Appearance configuration is invalid' }];
      for (const entry of details) {
        const rawPath = typeof entry.path === 'string' && entry.path.length > 0 ? entry.path : 'branding';
        const relativePath = rawPath.startsWith('branding') ? 'site.' + rawPath : 'site.' + rawPath.replace(/^site\./, '');
        push(entry.code ?? 'invalid_appearance', relativePath, typeof entry.message === 'string' ? entry.message : 'Appearance configuration is invalid', {
          field: fieldFromPath(relativePath)
        });
      }
    }
  }
  const normalizedSite = Object.freeze({
    name: name.value,
    tagline: tagline.value,
    about: about.value,
    contactEmail,
    preset: preset.value ?? '',
    colorMode: colorMode.value ?? '',
    density: density.value ?? '',
    layout: layout.value ?? '',
    branding: brandingValue
  });

  // Shell ------------------------------------------------------------------
  const rawShell = isPlainObject(input.shell) ? input.shell : null;
  if (!rawShell) {
    push('shell_required', 'shell', 'shell must define one header and one footer module', { field: 'shell' });
  } else {
    for (const key of Object.keys(rawShell)) {
      if (!SHELL_KEYS.includes(key)) {
        push('unknown_field', 'shell.' + key, 'Unknown shell field: ' + safeLabel(key), { field: key });
      }
    }
  }
  const validateShellSlot = (slotName) => {
    const slotRaw = rawShell ? rawShell[slotName] : undefined;
    const slotPath = 'shell.' + slotName;
    if (!isPlainObject(slotRaw)) {
      push('shell_slot_required', slotPath, 'shell.' + slotName + ' must specify a module', { field: slotName });
      return Object.freeze({ module: null, props: Object.freeze({}) });
    }
    for (const key of Object.keys(slotRaw)) {
      if (!SHELL_SLOT_KEYS.includes(key)) {
        push('unknown_field', slotPath + '.' + key, 'Unknown shell slot field: ' + safeLabel(key), { field: key });
      }
    }
    const moduleId = slotRaw.module;
    const descriptor = typeof moduleId === 'string' ? getWs17Descriptor(moduleId) : null;
    if (!descriptor || descriptor.kind !== 'shell') {
      push('unknown_shell_module', slotPath + '.module', 'Shell module must be a registered WS17 navigation.* or footer.* variant', {
        field: 'module',
        moduleId: typeof moduleId === 'string' ? moduleId : null
      });
      return Object.freeze({ module: typeof moduleId === 'string' ? moduleId : null, props: Object.freeze({}) });
    }
    if (descriptor.shellSlot !== slotName || !WS19_SHELL_SLOTS[slotName].includes(moduleId)) {
      push('shell_module_slot_mismatch', slotPath + '.module', 'Shell module is not valid for shell.' + slotName, {
        field: 'module',
        moduleId
      });
    }
    if (preset.ok && preset.value && !descriptor.presetSupport.includes(preset.value)) {
      push('module_not_supported_by_preset', slotPath + '.module', 'Shell module is not supported by the selected preset', {
        field: 'module',
        moduleId
      });
    }
    if (slotRaw.props !== undefined && !isPlainObject(slotRaw.props)) {
      push('props_invalid_type', slotPath + '.props', 'Shell module props must be a closed object', { field: 'props', moduleId });
      return Object.freeze({ module: moduleId, props: Object.freeze({}) });
    }
    const rawProps = slotRaw.props === undefined ? {} : { ...slotRaw.props };
    for (const [fieldName, fieldDefinition] of Object.entries(descriptor.propSchema?.fields ?? {})) {
      if (rawProps[fieldName] !== undefined) continue;
      if (typeof fieldDefinition.source === 'string' && fieldDefinition.source.startsWith('spec.')) {
        const derived = sourceFromSite(fieldDefinition.source, normalizedSite, []);
        if (derived !== undefined) rawProps[fieldName] = derived;
      }
    }
    const checked = validateWs17ModuleProps(moduleId, rawProps, {
      path: slotPath + '.props',
      context: { page: 'all', layout: layout.value ?? 'multi-page', moduleId }
    });
    if (!checked.ok) {
      for (const entry of checked.errors) {
        push(entry.code, slotPath + '.props', 'Shell props failed validation for ' + safeLabel(moduleId), {
          field: 'props',
          moduleId
        });
      }
      return Object.freeze({ module: moduleId, props: Object.freeze({}) });
    }
    return Object.freeze({ module: moduleId, props: checked.values });
  };
  const header = validateShellSlot('header');
  const footer = validateShellSlot('footer');
  const normalizedShell = Object.freeze({ header, footer });

  // Collections ------------------------------------------------------------
  const state = { usesContactForm: false };
  let rawCollections = input.collections;
  if (rawCollections === undefined) {
    rawCollections = {};
  }
  if (!isPlainObject(rawCollections)) {
    push('invalid_collections', 'collections', 'collections must be an object with services and articles arrays', { field: 'collections' });
    rawCollections = {};
  } else {
    for (const key of Object.keys(rawCollections)) {
      if (!COLLECTION_KEYS.includes(key)) {
        push('unknown_field', 'collections.' + key, 'Unknown collection: ' + safeLabel(key), { field: key });
      }
    }
  }
  const isMulti = layout.value === 'multi-page';
  const validateCollectionArray = (collectionKey, maxItems, validateEntry) => {
    const path = 'collections.' + collectionKey;
    const raw = rawCollections[collectionKey];
    if (raw === undefined) {
      if (isMulti) {
        push('collection_required', path, 'Multi-page layouts require a non-empty ' + collectionKey + ' collection for generated detail routes', {
          field: collectionKey
        });
      }
      return Object.freeze([]);
    }
    if (!Array.isArray(raw)) {
      push('invalid_collection', path, 'collections.' + collectionKey + ' must be an array', { field: collectionKey });
      return Object.freeze([]);
    }
    if (raw.length > maxItems) {
      push('too_many_collection_entries', path, 'At most ' + maxItems + ' ' + collectionKey + ' entries are allowed', { field: collectionKey });
    }
    if (isMulti && raw.length === 0) {
      push('collection_empty', path, 'Multi-page layouts require at least one ' + collectionKey + ' entry', { field: collectionKey });
    }
    const seenSlugs = new Set();
    const collectionErrors = [];
    const entries = [];
    raw.forEach((entry, index) => {
      const value = validateEntry(entry, index, {
        push,
        collectionErrors,
        seenSlugs,
        pathPrefix: path
      });
      if (value) entries.push(value);
    });
    return Object.freeze(entries);
  };
  const services = validateCollectionArray('services', WS19_LIMITS.maxServices, validateServiceEntry);
  const articles = validateCollectionArray('articles', WS19_LIMITS.maxArticles, validateArticleEntry);
  const normalizedCollections = Object.freeze({ services, articles });

  // Pages ------------------------------------------------------------------
  const rawPages = isPlainObject(input.pages) ? input.pages : null;
  if (!rawPages) {
    push('pages_required', 'pages', 'pages must define the opt-in sections for each page', { field: 'pages' });
  }
  const requiredPages = isMulti ? [...WS19_PAGE_TYPES] : ['home'];
  const pagesSource = rawPages ?? {};
  for (const key of Object.keys(pagesSource)) {
    if (!WS19_PAGE_TYPES.includes(key)) {
      push('unknown_page', 'pages.' + key, 'Unknown page definition: ' + safeLabel(key), { field: key, page: key });
    } else if (!requiredPages.includes(key)) {
      push('page_not_available_in_single_page', 'pages.' + key, 'Single-page layout emits only pages.home; other page definitions are not used', { field: key, page: key });
    }
  }
  const normalizedPages = {};
  for (const pageKey of requiredPages) {
    const pathPrefix = 'pages.' + pageKey;
    const rawPage = pagesSource[pageKey];
    if (rawPage === undefined) {
      push('missing_page_definition', pathPrefix, 'Missing page definition for ' + pageKey, { field: 'pages', page: pageKey });
      continue;
    }
    if (!isPlainObject(rawPage)) {
      push('invalid_page_definition', pathPrefix, 'Page definition must be an object with sections', { field: 'pages', page: pageKey });
      continue;
    }
    const isDetail = WS19_DETAIL_PAGE_TYPES.includes(pageKey);
    const allowedKeys = isDetail ? DETAIL_PAGE_KEYS : BASE_PAGE_KEYS;
    for (const key of Object.keys(rawPage)) {
      if (allowedKeys.includes(key)) continue;
      if (isDetail) {
        push('detail_page_field_not_allowed', pathPrefix + '.' + key, 'Detail page templates own their heading/title from each collection entry; only sections is allowed', {
          field: key,
          page: pageKey
        });
      } else {
        push('unknown_field', pathPrefix + '.' + key, 'Unknown page field: ' + safeLabel(key), { field: key, page: pageKey });
      }
    }
    let pageTitle;
    let pageDescription;
    let pageHeading;
    if (!isDetail) {
      const title = checkText(rawPage.title, { push, path: pathPrefix + '.title', field: 'title', maxChars: 120, required: false, allowEmpty: true, page: pageKey });
      const description = checkText(rawPage.description, { push, path: pathPrefix + '.description', field: 'description', maxChars: 200, required: false, allowEmpty: true, page: pageKey });
      const heading = checkText(rawPage.heading, { push, path: pathPrefix + '.heading', field: 'heading', maxChars: 120, required: false, allowEmpty: true, page: pageKey });
      pageTitle = title.value;
      pageDescription = description.value;
      pageHeading = heading.value;
    }
    const result = validateSections(rawPage.sections, {
      push,
      pathPrefix,
      pageKey,
      layout: layout.value ?? 'multi-page',
      preset: preset.value ?? 'fieldnote',
      site: normalizedSite,
      services,
      state
    });
    normalizedPages[pageKey] = Object.freeze({
      ...(isDetail ? {} : { title: pageTitle, description: pageDescription, heading: pageHeading }),
      sections: result.sections
    });
  }
  const normalizedPagesObject = Object.freeze(normalizedPages);

  // Contact form attachment ------------------------------------------------
  let validatedContactForm = null;
  if (opts.contactForm !== undefined) {
    const attachment = validateContactFormAttachment(opts.contactForm, { path: 'contactForm' });
    if (!attachment.ok) {
      for (const entry of attachment.errors) {
        collector.push(makeError({
          code: entry.code,
          message: entry.message,
          path: entry.path,
          field: fieldFromPath(entry.path)
        }));
      }
    } else {
      validatedContactForm = attachment.value;
    }
  }
  if (state.usesContactForm && opts.contactForm === undefined) {
    // WS15 contact.split-form renders its honest unavailable notice when no
    // validated adapter is supplied; no fake success or form is emitted.
  }

  // Route plan -------------------------------------------------------------
  let routePlan = null;
  if (layout.ok && layout.value) {
    try {
      routePlan = buildWs19RoutePlan({
        layout: layout.value,
        services: layout.value === 'multi-page' ? services : [],
        articles: layout.value === 'multi-page' ? articles : []
      });
    } catch {
      routePlan = null;
    }
  }
  if (routePlan) {
    const routeCheck = validateWs19RoutePlan(routePlan, {
      layout: layout.value,
      services: layout.value === 'multi-page' ? services : [],
      articles: layout.value === 'multi-page' ? articles : [],
      path: 'routePlan'
    });
    for (const entry of routeCheck.errors) collector.push(entry);
  }

  // Summary ----------------------------------------------------------------
  const moduleCounts = {};
  const repeatedOnPage = [];
  const modulePages = new Map();
  let sectionCount = 0;
  const breadcrumbs = {};
  const labelsByPageId = {};
  if (routePlan) {
    for (const route of routePlan.routes) {
      const metaHeading = typeof route.label === 'string' ? route.label : '';
      labelsByPageId[route.pageId] = route.pageType === 'home' ? 'Home' : metaHeading;
    }
    for (const route of routePlan.routes) {
      const template = normalizedPagesObject[route.pageType];
      const authored = Array.isArray(template?.sections) ? template.sections : [];
      const sections = route.collection
        ? [{ module: WS19_COLLECTION_DETAIL_MODULE, family: 'collection-detail' }, ...authored]
        : authored;
      sectionCount += authored.length;
      const perPageCounts = new Map();
      for (const section of authored) {
        moduleCounts[section.module] = (moduleCounts[section.module] ?? 0) + 1;
        perPageCounts.set(section.module, (perPageCounts.get(section.module) ?? 0) + 1);
        const pages = modulePages.get(section.module) ?? new Set();
        pages.add(route.pageId);
        modulePages.set(section.module, pages);
      }
      for (const [moduleId, count] of perPageCounts) {
        if (count > 1) {
          repeatedOnPage.push(Object.freeze({
            moduleId,
            pageId: route.pageId,
            count
          }));
        }
      }
      breadcrumbs[route.pageId] = buildBreadcrumbs({
        route,
        routes: routePlan.routes,
        labelsByPageId
      });
    }
  }
  const repeatedAcrossPages = [...modulePages.entries()]
    .filter(([, pages]) => pages.size > 1)
    .map(([moduleId, pages]) => Object.freeze({
      moduleId,
      pageIds: Object.freeze([...pages]),
      pageCount: pages.size
    }));
  const usedModules = Object.freeze(Object.keys(moduleCounts));

  const summary = Object.freeze({
    layout: layout.value ?? null,
    preset: preset.value ?? null,
    colorMode: colorMode.value ?? null,
    density: density.value ?? null,
    routeCount: routePlan ? routePlan.routes.length : 0,
    pageCount: routePlan ? routePlan.routes.length : 0,
    collectionRouteCount: routePlan ? routePlan.routes.filter(route => route.collection).length : 0,
    serviceCount: services.length,
    articleCount: articles.length,
    sectionCount,
    moduleCounts: Object.freeze(moduleCounts),
    repeatedModulesOnPage: Object.freeze(repeatedOnPage),
    repeatedModulesAcrossPages: Object.freeze(repeatedAcrossPages),
    usedModules,
    generatedBreadcrumbCount: routePlan
      ? routePlan.routes.filter(route => route.pageType !== 'home').length
      : 0,
    collectedRoutes: routePlan ? Object.freeze(routePlan.routes.map(route => route.urlPath)) : Object.freeze([]),
    specDigest: null
  });

  const ok = collector.errors.length === 0;
  const normalized = ok
    ? Object.freeze({
      schema: MULTI_PAGE_SPEC_SCHEMA,
      version: MULTI_PAGE_SPEC_VERSION,
      site: normalizedSite,
      shell: normalizedShell,
      collections: normalizedCollections,
      pages: normalizedPagesObject,
      appearance: Object.freeze({
        preset: appearance.preset,
        colorMode: appearance.colorMode,
        density: appearance.density,
        branding: appearance.branding,
        contrastPasses: appearance.contrast.passes
      }),
      contactForm: validatedContactForm
    })
    : null;

  const specDigest = normalized ? ws19SpecDigest(normalized) : null;
  const finalSummary = Object.freeze({ ...summary, specDigest });

  return Object.freeze({
    schema: WS19_VALIDATION_SCHEMA,
    version: WS19_VALIDATION_VERSION,
    ok,
    errors: Object.freeze(collector.errors),
    normalized,
    routePlan: ok ? routePlan : routePlan,
    breadcrumbs: ok ? Object.freeze(breadcrumbs) : Object.freeze(breadcrumbs),
    summary: finalSummary
  });
}

export function validateWs19CollectionRouteInputs(plan, collections) {
  const services = collections?.services ?? [];
  const articles = collections?.articles ?? [];
  return validateWs19RoutePlan(plan, { layout: plan?.layout, services, articles });
}
