import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { it } from 'node:test';

const app = await readFile(new URL('../js/app.js', import.meta.url), 'utf8');

it('initializes the waiver page count before the eager package preview runs', () => {
  const declaration = app.indexOf('const WAIVER_PAGE_COUNT = 6;');
  const startupPreview = app.indexOf('updatePackagePreview();');

  assert.notEqual(declaration, -1, 'waiver page count declaration exists');
  assert.notEqual(startupPreview, -1, 'startup package preview is initialized');
  assert.ok(declaration < startupPreview, 'the startup preview must not read the waiver page count in its temporal dead zone');
});
