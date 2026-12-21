const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { DownloadManager } = require('../src/download-manager.cjs');

test('downloads an arbitrary file and honors the server-provided filename', async (t) => {
  const contents = Buffer.from([0, 1, 2, 255, 10, 13]);
  const server = http.createServer((request, response) => {
    if (request.url === '/redirect') {
      response.writeHead(302, { Location: '/download' });
      response.end();
      return;
    }
    response.writeHead(200, {
      'Content-Length': contents.length,
      'Content-Disposition': 'attachment; filename="payload.custom"'
    });
    response.end(contents);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'anyfile-download-'));
  t.after(() => {
    server.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  let manager;
  const finished = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Download did not finish in time.')), 5000);
    manager = new DownloadManager((job) => {
      if (job.status === 'complete') {
        clearTimeout(timeout);
        resolve(job);
      } else if (job.status === 'error') {
        clearTimeout(timeout);
        reject(new Error(job.error));
      }
    }, directory);
  });

  manager.add(`http://127.0.0.1:${server.address().port}/redirect`);
  const job = await finished;
  assert.equal(job.filename, 'payload.custom');
  assert.deepEqual(fs.readFileSync(job.filePath), contents);
});
