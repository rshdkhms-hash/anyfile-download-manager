const jobs = new Map();
let activeFilter = 'all';
let downloadDirectory = null;

const list = document.querySelector('#download-list');
const emptyState = document.querySelector('#empty-state');
const form = document.querySelector('#download-form');
const urlInput = document.querySelector('#url-input');
const errorMessage = document.querySelector('#form-error');

function formatBytes(bytes) {
  if (bytes == null || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let size = bytes / 1024;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(size < 10 ? 1 : 0)} ${units[unit]}`;
}

function statusLabel(status) {
  return status === 'downloading' ? 'Downloading' : status;
}

function visibleJobs() {
  const all = [...jobs.values()].reverse();
  if (activeFilter === 'all') return all;
  if (activeFilter === 'downloading') return all.filter((job) => ['downloading', 'queued'].includes(job.status));
  if (activeFilter === 'complete') return all.filter((job) => job.status === 'complete');
  return all.filter((job) => job.status === 'paused');
}

function createButton(label, title, action, id) {
  const button = document.createElement('button');
  button.className = 'icon-button';
  button.type = 'button';
  button.textContent = label;
  button.title = title;
  button.setAttribute('aria-label', title);
  button.addEventListener('click', async () => {
    errorMessage.textContent = '';
    try {
      await action(id);
    } catch (error) {
      errorMessage.textContent = error.message;
    }
  });
  return button;
}

function renderJob(job) {
  const card = document.createElement('article');
  card.className = 'download-card';

  const icon = document.createElement('div');
  icon.className = 'file-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = '▤';

  const info = document.createElement('div');
  info.className = 'file-info';
  const topline = document.createElement('div');
  topline.className = 'file-topline';
  const name = document.createElement('div');
  name.className = 'file-name';
  name.textContent = job.filename;
  name.title = job.filename;
  const status = document.createElement('span');
  status.className = `file-status ${job.status}`;
  status.textContent = statusLabel(job.status);
  topline.append(name, status);

  const source = document.createElement('div');
  source.className = 'file-url';
  source.textContent = job.url;
  source.title = job.url;

  const total = job.totalBytes;
  const percent = total > 0 ? Math.min(100, Math.round(job.receivedBytes / total * 100)) : 0;
  if (['downloading', 'queued', 'paused'].includes(job.status)) {
    const track = document.createElement('div');
    track.className = 'progress-track';
    const fill = document.createElement('div');
    fill.className = 'progress-fill';
    fill.style.width = `${percent}%`;
    track.append(fill);
    const meta = document.createElement('div');
    meta.className = 'file-meta';
    const transferred = document.createElement('span');
    transferred.textContent = total ? `${formatBytes(job.receivedBytes)} of ${formatBytes(total)}` : `${formatBytes(job.receivedBytes)} downloaded`;
    const percentage = document.createElement('span');
    percentage.textContent = total ? `${percent}%` : '';
    meta.append(transferred, percentage);
    info.append(topline, source, track, meta);
  } else {
    const meta = document.createElement('div');
    meta.className = 'file-meta';
    const detail = document.createElement('span');
    detail.textContent = job.error || (job.status === 'complete' ? formatBytes(job.receivedBytes) : job.status === 'canceled' ? 'Partial file removed' : '');
    meta.append(detail);
    info.append(topline, source, meta);
  }

  const actions = document.createElement('div');
  actions.className = 'file-actions';
  if (job.status === 'downloading' || job.status === 'queued') {
    actions.append(createButton('Ⅱ', 'Pause download', (id) => window.downloads.pause(id), job.id));
    actions.append(createButton('×', 'Cancel download', (id) => window.downloads.cancel(id), job.id));
  } else if (job.status === 'paused' || job.status === 'error') {
    actions.append(createButton('▶', 'Resume download', (id) => window.downloads.resume(id), job.id));
    actions.append(createButton('×', 'Remove from list', (id) => window.downloads.remove(id), job.id));
  } else if (job.status === 'complete') {
    actions.append(createButton('↗', 'Show in folder', (id) => window.downloads.showFile(id), job.id));
    actions.append(createButton('×', 'Remove from list', (id) => window.downloads.remove(id), job.id));
  } else {
    actions.append(createButton('×', 'Remove from list', (id) => window.downloads.remove(id), job.id));
  }

  card.append(icon, info, actions);
  return card;
}

function render() {
  const shown = visibleJobs();
  list.replaceChildren(...shown.map(renderJob));
  emptyState.classList.toggle('visible', shown.length === 0);

  const all = [...jobs.values()];
  document.querySelector('#count-all').textContent = all.length;
  document.querySelector('#count-active').textContent = all.filter((job) => ['downloading', 'queued'].includes(job.status)).length;
  document.querySelector('#count-complete').textContent = all.filter((job) => job.status === 'complete').length;

  const titles = { all: 'All downloads', downloading: 'In progress', complete: 'Finished', paused: 'Paused' };
  document.querySelector('#list-title').textContent = titles[activeFilter];
  document.querySelector('#list-subtitle').textContent = shown.length ? `${shown.length} ${shown.length === 1 ? 'file' : 'files'}` : 'Your recent files will appear here.';
}

document.querySelectorAll('.filter').forEach((button) => {
  button.addEventListener('click', () => {
    activeFilter = button.dataset.filter;
    document.querySelectorAll('.filter').forEach((item) => item.classList.toggle('active', item === button));
    render();
  });
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorMessage.textContent = '';
  try {
    await window.downloads.add(urlInput.value.trim(), downloadDirectory);
    urlInput.value = '';
    urlInput.focus();
  } catch (error) {
    errorMessage.textContent = error.message;
  }
});

document.querySelector('#choose-folder').addEventListener('click', async () => {
  try {
    const directory = await window.downloads.chooseDirectory();
    if (directory) {
      downloadDirectory = directory;
      document.querySelector('#folder-label').textContent = directory;
    }
  } catch (error) {
    errorMessage.textContent = error.message;
  }
});

document.querySelector('#clear-finished').addEventListener('click', async () => {
  const finished = [...jobs.values()].filter((job) => job.status === 'complete');
  try {
    await Promise.all(finished.map((job) => window.downloads.remove(job.id)));
  } catch (error) {
    errorMessage.textContent = error.message;
  }
});

window.downloads.onChange((job) => {
  if (job.removed) jobs.delete(job.id);
  else jobs.set(job.id, job);
  render();
});

window.downloads.list().then((items) => {
  items.forEach((job) => jobs.set(job.id, job));
  render();
}).catch((error) => {
  errorMessage.textContent = error.message;
});
