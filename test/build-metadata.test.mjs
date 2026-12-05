import test from 'node:test';
import assert from 'node:assert/strict';
import {sanitizeBuildMetadata} from '../lib/build-metadata.mjs';

test('published build provenance removes personal paths and retains package evidence', () => {
  const input = {source:{path:'/Users/local-builder/Library/Caches/Homebrew/input.json',url:'https://example.org/package.tar.gz',sha256:'abc123'},dependencies:[{path:'/home/local-builder/build/lib.so',version:'1.2.3'}],poured_from_bottle:true};
  const clean = sanitizeBuildMetadata(input);
  assert.equal(clean.source.path, '/Users/build/Library/Caches/Homebrew/input.json');
  assert.equal(clean.dependencies[0].path, '/home/build/build/lib.so');
  assert.equal(clean.source.url, input.source.url);
  assert.equal(clean.source.sha256, 'abc123');
  assert.equal(clean.dependencies[0].version, '1.2.3');
  assert.equal(clean.poured_from_bottle, true);
  assert.match(input.source.path, /local-builder/);
});
