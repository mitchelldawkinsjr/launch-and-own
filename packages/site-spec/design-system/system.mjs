// WS4 configurable design-system factory (hub #313, work thread #328).

import { DesignSystemError, resolveAppearance } from './tokens.mjs';
import { generateScopedCss } from './styles.mjs';
import { renderPreview } from './primitives.mjs';

function plainOptions(value) {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new DesignSystemError('invalid_options', 'Design-system options must be an object');
  }
  return value;
}

export function createDesignSystem(base = {}) {
  const baseOptions = plainOptions(base);
  const merge = (options = {}) => {
    const next = plainOptions(options);
    return {
      ...baseOptions,
      ...next,
      branding: next.branding ?? baseOptions.branding
    };
  };
  return Object.freeze({
    schema: 'launch-and-own/design-system-factory',
    version: 1,
    appearance(options = {}) {
      return resolveAppearance(merge(options));
    },
    scopedCss(options = {}) {
      const merged = merge(options);
      return generateScopedCss(merged);
    },
    preview(options = {}) {
      return renderPreview(merge(options));
    }
  });
}
