// Paths under vendor/launch-and-own-site-editor. Used to load editor files from the
// onboard Worker's ASSETS binding instead of inlining ~2.2MB into the JS module graph.
export const SITE_EDITOR_ASSET_PATHS = Object.freeze([
  '/css/editor.css',
  '/index.html',
  '/js/assets.js',
  '/js/blocks-panel.js',
  '/js/blocks.js',
  '/js/canvas.js',
  '/js/dialog.js',
  '/js/diff.js',
  '/js/editor.js',
  '/js/file.js',
  '/js/git.js',
  '/js/keyboard.js',
  '/js/launch-own-host.js',
  '/js/mode-switch.js',
  '/js/properties.js',
  '/js/site.js',
  '/js/source.js',
  '/js/state.js',
  '/js/tree.js',
  '/js/version.js',
  '/lib/LIBS.json',
  '/lib/chunk-76A42BLM.js',
  '/lib/chunk-L5L3RCLM.js',
  '/lib/chunk-LPBDXIQP.js',
  '/lib/chunk-M5WQHSM6.js',
  '/lib/chunk-V5N4ZSBE.js',
  '/lib/codemirror-lang-html.js',
  '/lib/codemirror-state.js',
  '/lib/codemirror-theme-one-dark.js',
  '/lib/codemirror-view.js',
  '/lib/codemirror.js',
  '/lib/diff.js',
  '/lib/isomorphic-git.js',
  '/lib/lucide.min.js',
  '/sw.js'
]);

// Same types as scripts/bundle-site-editor-assets.mjs. Without one, Chrome downloads the editor instead of showing it.
const TYPES = Object.freeze({ html: 'text/html', css: 'text/css', js: 'text/javascript', json: 'application/json' });

/** Load editor files from ASSETS when bound; otherwise fall back to the generated module (tests). */
export async function loadSiteEditorAssets(env) {
  if (env?.ASSETS && typeof env.ASSETS.fetch === 'function') {
    const files = [];
    for (const path of SITE_EDITOR_ASSET_PATHS) {
      const response = await env.ASSETS.fetch(new Request('https://assets.local' + path));
      if (!response.ok) throw Error('site_editor_asset_missing:' + path);
      files.push({ path, text: await response.text(), contentType: TYPES[path.split('.').pop()] + '; charset=utf-8' });
    }
    return files;
  }
  const { SITE_EDITOR_ASSETS } = await import('./site-editor-assets-source.mjs');
  return SITE_EDITOR_ASSETS;
}
