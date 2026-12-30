// WS11 planned variant design specs and 35-variant / 18-family completion
// matrix tests (hub #313).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  WS11_APPEARANCE_DIRECTION,
  WS11_MATRIX_SCHEMA,
  WS11_MATRIX_VERSION,
  WS11_PLANNED_VARIANTS,
  WS11_PLANNED_VARIANTS_BY_ID,
  WS11_PLANNED_VARIANT_IDS,
  WS11_STREAM_VARIANT_IDS,
  buildCatalogCompletionMatrix,
  buildM2BaselineReport,
  buildStreamPlan,
  validateCatalogCompletionMatrix,
  validatePlannedVariantDesignSpecs,
  validateVariantDesignSpec,
  validateStreamPathAssignments
} from '../../src/ws11-confirm/index.mjs';

const clone = value => JSON.parse(JSON.stringify(value));

test('all 25 planned variant design specs validate with typed fields and nonoverlapping stream ownership', () => {
  const validation = validatePlannedVariantDesignSpecs();
  assert.equal(validation.ok, true, JSON.stringify(validation.errors));
  assert.deepEqual(validation.countsByStream, { WS12: 5, WS13: 5, WS14: 6, WS15: 4, WS16: 5, WS17: 0 });
  assert.equal(WS11_PLANNED_VARIANTS.length, 25);
  assert.equal(new Set(WS11_PLANNED_VARIANT_IDS).size, 25);
  for (const variant of WS11_PLANNED_VARIANTS) {
    assert.equal(WS11_PLANNED_VARIANTS_BY_ID[variant.id], variant);
    assert.equal(validateVariantDesignSpec(variant).ok, true, variant.id);
    assert.ok(variant.layout.length > 30, variant.id + ' layout');
    assert.ok(variant.behavior.length > 30, variant.id + ' behavior');
    assert.ok(variant.accessibility.length > 30, variant.id + ' accessibility');
    assert.ok(variant.appearance.fieldnote.length > 20, variant.id + ' fieldnote direction');
    assert.ok(variant.appearance.signal.length > 20, variant.id + ' signal direction');
    assert.ok(variant.tests.length >= 3, variant.id + ' test obligations');
    assert.ok(variant.prohibited.length >= 3, variant.id + ' prohibited patterns');
    assert.ok(variant.bindings.length >= 1, variant.id + ' bindings');
    assert.ok(Object.keys(variant.fields).length >= 1, variant.id + ' typed fields');
    assert.ok(WS11_STREAM_VARIANT_IDS[variant.streamId].includes(variant.id));
  }
  assert.equal(validateStreamPathAssignments().ok, true);
  const streams = buildStreamPlan();
  const specified = streams.flatMap(stream => stream.designSpecs.map(spec => spec.id));
  assert.equal(specified.length, 25);
  assert.deepEqual([...specified].sort(), [...WS11_PLANNED_VARIANT_IDS].sort());
});

test('critical typed and accessibility requirements are encoded in the 25 design specs', () => {
  const byId = WS11_PLANNED_VARIANTS_BY_ID;

  assert.equal(byId['navigation.centered'].kind, 'shell');
  assert.equal(byId['navigation.centered'].shellSlot, 'header');
  assert.match(byId['navigation.centered'].behavior, /Mobile uses a native details\/summary disclosure/);
  assert.match(byId['navigation.overlay'].behavior, /does not trap focus/);
  assert.equal(byId['footer.multi-column'].shellSlot, 'footer');
  assert.equal(byId['footer.multi-column'].order, 'last');
  assert.equal(byId['hero.centered'].order, 'first-content');
  assert.match(byId['hero.slider'].behavior, /never autoplays/);
  assert.match(byId['hero.slider'].requirements.join(' '), /no fake pause control/);
  assert.equal(byId['hero.slider'].fields.slides.type, 'objectList');
  assert.equal(byId['hero.slider'].fields.slides.minItems, 2);
  assert.equal(byId['hero.slider'].fields.slides.maxItems, 4);
  assert.equal(byId['hero.slider'].fields.slides.fields.alt.required, true);

  assert.match(byId['about.editorial'].prohibited.join(' '), /Fabricated quotes/);
  assert.deepEqual(byId['services.image-grid'].requiredContentFields, ['services']);
  assert.deepEqual(byId['services.list'].requiredContentFields, ['services']);
  assert.equal(byId['features.card-grid'].fields.items.type, 'objectList');
  assert.equal(byId['features.alternating'].fields.items.fields.alt.required, true);
  assert.match(byId['features.alternating'].behavior, /never reversed/);

  assert.equal(byId['trust.logo-strip'].media.rightsMetadata, true);
  assert.deepEqual(byId['trust.logo-strip'].fields.items.fields.rights.values, ['owned', 'licensed', 'permission-granted']);
  assert.equal(byId['trust.credentials'].fields.items.fields.alt.required, undefined);
  assert.equal(byId['trust.credentials'].media.altRequired, true);
  assert.match(byId['statistics.metrics-grid'].prohibited.join(' '), /Animated count-up/);
  assert.equal(byId['gallery.project-showcase'].media.rightsMetadata, true);
  assert.equal(byId['projects.project-grid'].media.altRequired, true);
  assert.deepEqual(byId['projects.progress-cards'].fields.items.fields.progressState.values, [
    'planned', 'in-progress', 'complete', 'paused'
  ]);
  assert.match(byId['projects.progress-cards'].behavior, /no arbitrary percentages/);

  assert.match(byId['testimonials.carousel'].behavior, /never autoplays/);
  assert.match(byId['testimonials.carousel'].requirements.join(' '), /no forced motion or autoplay/);
  assert.equal(byId['cta.split'].order, 'after-hero-before-contact');
  assert.match(byId['cta.split'].behavior, /omitted rather than invented/);
  assert.match(byId['pricing.plan-grid'].fields.plans.fields.price.type, /text/);
  assert.equal(byId['pricing.plan-grid'].fields.plans.fields.price.required, true);
  assert.equal(byId['pricing.plan-grid'].fields.plans.fields.billingPeriod.required, true);
  assert.equal(byId['pricing.plan-grid'].fields.plans.fields.terms.required, true);
  assert.equal(byId['pricing.plan-grid'].fields.plans.fields.features.type, 'textArray');
  assert.match(byId['pricing.plan-grid'].requirements.join(' '), /Validated pricing and terms display/);
  assert.equal(byId['contact.split-form'].order, 'last-content');
  assert.match(byId['contact.split-form'].requirements.join(' '), /declared approved adapter/);
  assert.match(byId['contact.split-form'].prohibited.join(' '), /Fake success message/);
  assert.match(byId['contact.split-form'].behavior, /never emits a fake success message/i);

  assert.equal(byId['team.people-grid'].fields.items.fields.alt.required, true);
  assert.equal(byId['team.featured-person'].fields.alt.required, true);
  assert.equal(byId['blog.article-grid'].fields.items.fields.alt.required, true);
  assert.equal(byId['blog.article-grid'].fields.items.fields.href.validation, 'route-or-fragment');
  assert.match(byId['blog.article-grid'].behavior, /No external URLs/);
  assert.equal(byId['blog.article-list'].media.strategy, 'none');
  assert.equal(byId['blog.article-list'].fields.items.fields.href.validation, 'route-or-fragment');
  assert.match(byId['page-introduction.breadcrumb-banner'].behavior, /exactly one h1/);
  assert.equal(byId['page-introduction.breadcrumb-banner'].fields.bannerAlt.type, 'text');
});

test('catalog completion matrix records 35 variants, 18 families, 10 accepted and 25 planned with stream counts', () => {
  const baseline = buildM2BaselineReport();
  const matrix = buildCatalogCompletionMatrix({ foundationVariants: baseline.foundationVariants });
  assert.equal(matrix.schema, WS11_MATRIX_SCHEMA);
  assert.equal(matrix.version, WS11_MATRIX_VERSION);
  assert.equal(matrix.validation.ok, true);
  assert.equal(matrix.totalVariants, 35);
  assert.equal(matrix.totalFamilies, 18);
  assert.equal(matrix.acceptedCount, 10);
  assert.equal(matrix.plannedCount, 25);
  assert.equal(matrix.pendingCount, 25);
  assert.deepEqual(matrix.streamCounts, { M2: 10, WS12: 5, WS13: 5, WS14: 6, WS15: 4, WS16: 5 });
  assert.equal(matrix.rows.length, 35);
  assert.equal(new Set(matrix.rows.map(row => row.id)).size, 35);
  assert.equal(matrix.families.length, 18);
  assert.equal(matrix.familyMatrix.length, 18);
  const expectedFamilies = {
    navigation: 3, footer: 2, hero: 3, about: 2, services: 3, cta: 2, faq: 1, testimonials: 2,
    gallery: 2, contact: 2, features: 2, trust: 2, statistics: 1, projects: 2, pricing: 1,
    team: 2, blog: 2, 'page-introduction': 1
  };
  for (const [family, count] of Object.entries(expectedFamilies)) {
    const entry = matrix.families.find(item => item.family === family);
    assert.ok(entry, 'missing family ' + family);
    assert.equal(entry.total, count, family + ' count');
    assert.equal(entry.direction, WS11_APPEARANCE_DIRECTION.familyDirections[family]);
  }
  assert.equal(matrix.families.reduce((sum, family) => sum + family.total, 0), 35);
  assert.equal(matrix.rows.filter(row => row.status === 'accepted-m2').length, 10);
  assert.equal(matrix.rows.filter(row => row.status === 'planned').length, 25);
  assert.equal(matrix.rows.filter(row => row.status === 'planned').every(row => row.designSpec && row.sourceDir && row.testDir), true);
  assert.equal(new Set(matrix.rows.filter(row => row.status === 'planned').map(row => row.sourceDir)).size, 5);
  assert.equal(JSON.stringify(matrix), JSON.stringify(buildCatalogCompletionMatrix({ foundationVariants: baseline.foundationVariants })));
});

test('matrix and design-spec validation refuse tampered rows, counts, families and unsafe schema specs', () => {
  const baseline = buildM2BaselineReport();
  const matrix = buildCatalogCompletionMatrix({ foundationVariants: baseline.foundationVariants });

  const missingRow = clone(matrix);
  missingRow.rows.pop();
  assert.equal(validateCatalogCompletionMatrix(missingRow).ok, false);
  assert.ok(validateCatalogCompletionMatrix(missingRow).errors.some(error => error.code === 'variant_total_mismatch'));
  assert.ok(validateCatalogCompletionMatrix(missingRow).errors.some(error => error.code === 'missing_planned_row'));

  const duplicateRow = clone(matrix);
  duplicateRow.rows[1] = { ...duplicateRow.rows[0] };
  const duplicateResult = validateCatalogCompletionMatrix(duplicateRow);
  assert.equal(duplicateResult.ok, false);
  assert.ok(duplicateResult.errors.some(error => error.code === 'duplicate_matrix_row'));

  const wrongFamilies = clone(matrix);
  wrongFamilies.totalFamilies = 17;
  assert.ok(validateCatalogCompletionMatrix(wrongFamilies).errors.some(error => error.code === 'family_total_mismatch'));

  const wrongStatus = clone(matrix);
  wrongStatus.rows[0].status = 'unknown';
  assert.equal(validateCatalogCompletionMatrix(wrongStatus).ok, false);

  const wrongCounts = clone(matrix);
  wrongCounts.acceptedCount = 9;
  assert.ok(validateCatalogCompletionMatrix(wrongCounts).errors.some(error => error.code === 'matrix_status_counts_mismatch'));

  const invalidVariant = clone(WS11_PLANNED_VARIANTS_BY_ID['features.card-grid']);
  invalidVariant.fields.items.fields.title.type = 'html';
  assert.ok(validateVariantDesignSpec(invalidVariant).errors.some(error => error.code === 'invalid_field_type'));

  const missingAlt = clone(WS11_PLANNED_VARIANTS_BY_ID['gallery.project-showcase']);
  missingAlt.media.altRequired = false;
  assert.ok(validateVariantDesignSpec(missingAlt).errors.some(error => error.code === 'missing_alt_requirement'));

  const missingSummary = clone(WS11_PLANNED_VARIANTS_BY_ID['hero.centered']);
  missingSummary.summary = '';
  assert.ok(validateVariantDesignSpec(missingSummary).errors.some(error => error.code === 'missing_design_spec_text'));

  const missingAppearance = clone(WS11_PLANNED_VARIANTS_BY_ID['hero.centered']);
  missingAppearance.appearance = { fieldnote: 'warm' };
  assert.ok(validateVariantDesignSpec(missingAppearance).errors.some(error => error.code === 'missing_appearance_direction'));

  const wrongStream = clone(WS11_PLANNED_VARIANTS_BY_ID['pricing.plan-grid']);
  wrongStream.streamId = 'WS17';
  assert.ok(validateVariantDesignSpec(wrongStream).errors.some(error => error.code === 'invalid_stream_assignment'));

  const duplicatePlanned = clone(WS11_PLANNED_VARIANTS);
  duplicatePlanned[1] = clone(duplicatePlanned[0]);
  const duplicatePlannedResult = validatePlannedVariantDesignSpecs(duplicatePlanned);
  assert.equal(duplicatePlannedResult.ok, false);
  assert.ok(duplicatePlannedResult.errors.some(error => error.code === 'duplicate_variant_id'));

  const missingBinding = clone(WS11_PLANNED_VARIANTS_BY_ID['hero.slider']);
  missingBinding.bindings.push('nonexistentField');
  assert.ok(validateVariantDesignSpec(missingBinding).errors.some(error => error.code === 'unknown_binding'));
});
