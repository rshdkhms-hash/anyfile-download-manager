const test = require('node:test');
const assert = require('node:assert/strict');
const {
  filenameFromContentDisposition,
  filenameFromUrl,
  sanitizeFilename,
  validateUrl
} = require('../src/download-manager.cjs');

test('accepts HTTP and HTTPS links for any filename extension', () => {
  assert.equal(validateUrl('https://example.com/archive.7z').protocol, 'https:');
  assert.equal(filenameFromUrl('http://example.com/file.unknown-format'), 'file.unknown-format');
});

test('rejects invalid URLs and non-web protocols', () => {
  assert.throws(() => validateUrl('not a url'), /valid URL/);
  assert.throws(() => validateUrl('file:///etc/passwd'), /Only HTTP and HTTPS/);
});

test('creates safe filenames from URL paths', () => {
  assert.equal(filenameFromUrl('https://example.com/path/a%20file.tar.gz'), 'a file.tar.gz');
  assert.equal(sanitizeFilename('../bad:name?.zip'), '.._bad_name_.zip');
  assert.equal(filenameFromUrl('https://example.com/'), 'download');
});

test('uses safe server-provided names, including UTF-8 names', () => {
  assert.equal(filenameFromContentDisposition('attachment; filename="bundle.bin"', 'download'), 'bundle.bin');
  assert.equal(filenameFromContentDisposition("attachment; filename*=UTF-8''caf%C3%A9.zip", 'download'), 'café.zip');
  assert.equal(filenameFromContentDisposition('inline', 'download'), 'download');
});
