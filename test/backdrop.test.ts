import { expect, test } from 'vitest';
import { neighbours } from '../src/cli/backdrop.ts';

test('untouched files next to the work come before distant ones', () => {
  const files = ['vendor/deep/a/x.js', 'docs/a.md', 'src/cart/b.ts', 'src/ui/c.ts', 'src/cart/parts/d.ts'];
  expect(neighbours(files, ['src/cart/a.ts'])).toEqual(['src/cart/b.ts', 'src/cart/parts/d.ts', 'src/ui/c.ts', 'docs/a.md', 'vendor/deep/a/x.js']);
});
