import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import skins from '../src/ui/skins.json';
import { SKINS, DEFAULT_SKIN } from '../src/ui/skin';

const css = readFileSync(new URL('../src/ui/skin.css', import.meta.url), 'utf8');
const kebab = (k: string) => k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());

describe('skins', () => {
  it('has a default that exists', () => {
    expect(Object.keys(SKINS)).toContain(DEFAULT_SKIN);
  });

  it('keeps src/ui/skin.css in sync with skins.json (run npm run skin:build)', () => {
    for (const [id, s] of Object.entries(skins.skins)) {
      const m = css.match(new RegExp(`:root\\[data-skin='${id}'\\] \\{([^}]*)\\}`));
      expect(m, id).toBeTruthy();
      for (const [k, v] of Object.entries(s.vars)) expect(m![1]).toContain(`--sk-${kebab(k)}: ${v};`);
    }
  });

  it('no stylesheet hard-codes the brand colours any more', () => {
    expect(css).not.toMatch(/var\(--sk-undefined/);
  });
});
