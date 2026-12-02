import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';

for (const variant of ['light', 'dark']) {
  test(`receipt-${variant}.svg is well formed and personalized`, async () => {
    const svg = await readFile(new URL(`../assets/receipt-${variant}.svg`, import.meta.url), 'utf8');
    assert.match(svg, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
    assert.match(svg, /<svg [\s\S]*role="img"/);
    assert.match(svg, /DYRAKARMY/);
    assert.match(svg, /github\.com\/biramentv-ux/);
    assert.match(svg, /RECEIPT GENERATOR/);
    assert.match(svg, /<\/svg>\s*$/);
    assert.doesNotMatch(svg, /ghp_|github_pat_|Bearer\s/);
    assert.ok(svg.length < 60_000, 'SVG should remain compact');
  });
}
