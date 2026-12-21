const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const https = require('node:https');

const REDIRECT_CODES = new Set([301, 302, 303, 307, 308]);

function validateUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Enter a valid URL.');
  }

  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Only HTTP and HTTPS download links are supported.');
  }

  return url;
}

function filenameFromUrl(value) {
  const url = validateUrl(value);
  let filename;
  try {
    filename = decodeURIComponent(path.posix.basename(url.pathname));
  } catch {
    filename = path.posix.basename(url.pathname);
  }

  return sanitizeFilename(filename || 'download');
}

function filenameFromContentDisposition(value, fallback) {
  if (!value) return fallback;
  const encoded = value.match(/filename\*\s*=\s*UTF-8''([^;]+)/i)?.[1];
  if (encoded) {
    try {
      return sanitizeFilename(decodeURIComponent(encoded.replace(/^"|"$/g, '')));
    } catch {
      return fallback;
    }
  }
  const plain = value.match(/filename\s*=\s*(?:"([^"]+)"|([^;]+))/i);
  return plain ? sanitizeFilename((plain[1] || plain[2]).trim()) : fallback;
}

function sanitizeFilename(value) {
  const filename = value
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/g, '')
    .trim()
    .slice(0, 180);
  return filename && filename !== '.' && filename !== '..' ? filename : 'download';
}

function uniquePath(directory, filename) {
  const parsed = path.parse(filename);
  let candidate = path.join(directory, filename);
  let suffix = 1;
  while (fs.existsSync(candidate) || fs.existsSync(`${candidate}.part`)) {
    candidate = path.join(directory, `${parsed.name} (${suffix})${parsed.ext}`);
    suffix += 1;
  }
  return candidate;
}

class DownloadManager {
  constructor(onChange, defaultDirectory = require('node:os').homedir()) {
    this.onChange = onChange;
    this.defaultDirectory = defaultDirectory;
    this.jobs = new Map();
    this.maxConcurrent = 3;
    this.lastProgress = new Map();
  }

  list() {
    return [...this.jobs.values()].map((job) => this.snapshot(job));
  }

  add(value, directory) {
    const url = validateUrl(value);
    const targetDirectory = directory || this.defaultDirectory;
    if (!path.isAbsolute(targetDirectory)) throw new Error('Choose a valid download folder.');
    fs.mkdirSync(targetDirectory, { recursive: true });

    const filename = filenameFromUrl(url.href);
    const filePath = uniquePath(targetDirectory, filename);
    const job = {
      id: crypto.randomUUID(),
      url: url.href,
      filename: path.basename(filePath),
      filePath,
      partPath: `${filePath}.part`,
      receivedBytes: 0,
      totalBytes: null,
      status: 'queued',
      error: null,
      request: null,
      response: null,
      output: null,
      generation: 0
    };

    this.jobs.set(job.id, job);
    this.emit(job);
    this.pump();
    return this.snapshot(job);
  }

  pause(id) {
    const job = this.getJob(id);
    if (job.status !== 'queued' && job.status !== 'downloading') return this.snapshot(job);
    job.status = 'paused';
    job.generation += 1;
    job.request?.destroy();
    job.response?.destroy();
    job.output?.destroy();
    this.release(job);
    this.emit(job);
    this.pump();
    return this.snapshot(job);
  }

  resume(id) {
    const job = this.getJob(id);
    if (job.status !== 'paused' && job.status !== 'error') return this.snapshot(job);
    job.error = null;
    job.status = 'queued';
    this.emit(job);
    this.pump();
    return this.snapshot(job);
  }

  cancel(id) {
    const job = this.getJob(id);
    if (['complete', 'canceled'].includes(job.status)) return this.snapshot(job);
    job.status = 'canceled';
    job.generation += 1;
    job.request?.destroy();
    job.response?.destroy();
    job.output?.destroy();
    this.release(job);
    try {
      fs.rmSync(job.partPath, { force: true });
    } catch (error) {
      job.error = `Could not remove partial file: ${error.message}`;
    }
    this.emit(job);
    this.pump();
    return this.snapshot(job);
  }

  remove(id) {
    const job = this.getJob(id);
    if (job.status === 'downloading' || job.status === 'queued') {
      throw new Error('Pause or cancel this download before removing it.');
    }
    if (job.status !== 'complete') fs.rmSync(job.partPath, { force: true });
    this.jobs.delete(id);
    this.emit({ id, removed: true });
    return true;
  }

  completedPath(id) {
    const job = this.getJob(id);
    return job.status === 'complete' ? job.filePath : null;
  }

  getJob(id) {
    const job = this.jobs.get(id);
    if (!job) throw new Error('Download not found.');
    return job;
  }

  pump() {
    const activeCount = [...this.jobs.values()].filter((job) => job.status === 'downloading').length;
    const available = this.maxConcurrent - activeCount;
    if (available <= 0) return;
    const queued = [...this.jobs.values()].filter((job) => job.status === 'queued').slice(0, available);
    queued.forEach((job) => this.run(job));
  }

  run(job) {
    job.status = 'downloading';
    const generation = ++job.generation;
    const resumeBytes = fs.existsSync(job.partPath) ? fs.statSync(job.partPath).size : 0;
    job.receivedBytes = resumeBytes;
    this.emit(job);
    this.request(job, job.url, 0, generation, resumeBytes);
  }

  request(job, value, redirects, generation, resumeBytes) {
    if (!this.isCurrent(job, generation)) return;
    let url;
    try {
      url = validateUrl(value);
    } catch (error) {
      this.fail(job, generation, error);
      return;
    }
    const transport = url.protocol === 'https:' ? https : http;
    const options = resumeBytes ? { headers: { Range: `bytes=${resumeBytes}-` } } : {};
    const request = transport.get(url, options, (response) => {
      if (!this.isCurrent(job, generation)) {
        response.destroy();
        return;
      }

      if (REDIRECT_CODES.has(response.statusCode)) {
        const location = response.headers.location;
        response.resume();
        if (!location || redirects >= 10) {
          this.fail(job, generation, new Error('The server returned too many or invalid redirects.'));
          return;
        }
        try {
          this.request(job, new URL(location, url).href, redirects + 1, generation, resumeBytes);
        } catch {
          this.fail(job, generation, new Error('The server returned an invalid redirect.'));
        }
        return;
      }

      if (response.statusCode < 200 || response.statusCode >= 300) {
        this.fail(job, generation, new Error(`The server responded with HTTP ${response.statusCode}.`));
        response.resume();
        return;
      }

      const append = resumeBytes > 0 && response.statusCode === 206;
      const initialBytes = append ? resumeBytes : 0;
      if (!append) job.receivedBytes = 0;
      const contentRange = response.headers['content-range'];
      const rangeTotal = contentRange?.match(/\/(\d+)$/)?.[1];
      const contentLength = Number(response.headers['content-length']);
      job.totalBytes = rangeTotal ? Number(rangeTotal) :
        Number.isFinite(contentLength) && contentLength >= 0 ? initialBytes + contentLength : null;
      if (!resumeBytes) {
        const responseFilename = filenameFromContentDisposition(
          response.headers['content-disposition'],
          job.filename
        );
        if (responseFilename !== job.filename) {
          const preferredPath = path.join(path.dirname(job.filePath), responseFilename);
          job.filePath = fs.existsSync(preferredPath) || fs.existsSync(`${preferredPath}.part`)
            ? uniquePath(path.dirname(job.filePath), responseFilename)
            : preferredPath;
          job.partPath = `${job.filePath}.part`;
          job.filename = path.basename(job.filePath);
        }
      }
      const output = fs.createWriteStream(job.partPath, { flags: append ? 'a' : 'w' });
      job.request = request;
      job.response = response;
      job.output = output;

      response.on('data', (chunk) => {
        if (!this.isCurrent(job, generation)) return;
        job.receivedBytes += chunk.length;
        const now = Date.now();
        if (now - (this.lastProgress.get(job.id) || 0) >= 120) {
          this.lastProgress.set(job.id, now);
          this.emit(job);
        }
      });
      response.on('error', (error) => this.fail(job, generation, error));
      output.on('error', (error) => this.fail(job, generation, error));
      output.on('finish', () => {
        if (!this.isCurrent(job, generation)) return;
        try {
          fs.renameSync(job.partPath, job.filePath);
          job.status = 'complete';
          job.receivedBytes = fs.statSync(job.filePath).size;
          job.totalBytes = job.receivedBytes;
          this.release(job);
          this.emit(job);
          this.pump();
        } catch (error) {
          this.fail(job, generation, error);
        }
      });
      response.pipe(output);
      this.emit(job);
    });

    job.request = request;
    request.on('error', (error) => this.fail(job, generation, error));
  }

  isCurrent(job, generation) {
    return job.generation === generation && job.status === 'downloading';
  }

  fail(job, generation, error) {
    if (!this.isCurrent(job, generation)) return;
    job.status = 'error';
    job.error = error.message || 'Download failed.';
    job.generation += 1;
    job.response?.destroy();
    job.output?.destroy();
    this.release(job);
    this.emit(job);
    this.pump();
  }

  release(job) {
    job.request = null;
    job.response = null;
    job.output = null;
  }

  snapshot(job) {
    return {
      id: job.id,
      url: job.url,
      filename: job.filename,
      filePath: job.filePath,
      receivedBytes: job.receivedBytes,
      totalBytes: job.totalBytes,
      status: job.status,
      error: job.error
    };
  }

  emit(job) {
    this.onChange?.(job.removed ? job : this.snapshot(job));
  }
}

module.exports = {
  DownloadManager,
  filenameFromContentDisposition,
  filenameFromUrl,
  sanitizeFilename,
  validateUrl
};
