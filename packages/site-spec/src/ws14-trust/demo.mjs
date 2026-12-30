import { renderWs14Module } from './index.mjs';
import { appearances, modules } from './fixtures.mjs';

for (const appearance of appearances) {
  for (const module of modules) {
    const { html, css } = renderWs14Module(module, { ...appearance, scopeKey: 'site:ws14-demo' });
    console.log(appearance.preset, module.id, html.length, 'HTML chars', css.length, 'CSS chars');
  }
}
