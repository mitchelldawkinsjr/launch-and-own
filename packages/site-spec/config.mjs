// Site-spec package configuration (M2 scaffold, hub #313).
//
// Declares the package boundary and the empty area registry that feature slices
// fill as src/<area>/ and test/<area>/. The scaffold implements no features.

export const PACKAGE_CONFIG_SCHEMA = 'launch-and-own/site-spec-package-config';
export const PACKAGE_CONFIG_VERSION = 1;
export const AREA_CONVENTION = 'src/<area>/ and test/<area>/';

export const PACKAGE_CONFIG = Object.freeze({
  schema: PACKAGE_CONFIG_SCHEMA,
  version: PACKAGE_CONFIG_VERSION,
  name: '@launch-and-own/site-spec',
  entryPoint: './index.mjs',
  sourceDirectory: './src',
  testDirectory: './test',
  areaConvention: AREA_CONVENTION,
  areas: Object.freeze([])
});

export default PACKAGE_CONFIG;
