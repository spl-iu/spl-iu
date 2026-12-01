const $ = (selector) => document.querySelector(selector);
const chooseFolderButton = $('#choose-folder');
const newFolderButton = $('#new-folder');
const rootName = $('#root-name');
const folderHint = $('#folder-hint');
const folderTree = $('#folder-tree');
const dropZone = $('#drop-zone');
const browseButton = $('#browse-files');
const filePicker = $('#file-picker');
const queueList = $('#queue-list');
const queueEmpty = $('#queue-empty');
const queueCount = $('#queue-count');
const appStatus = $('#app-status');
const importDialog = $('#import-dialog');
const importDrop = $('#import-drop');
const importBrowse = $('#import-browse');
const closeImport = $('#close-import');
const assignDialog = $('#assign-dialog');
const batchList = $('#batch-list');
const batchSummary = $('#batch-summary');
const selectAll = $('#select-all');
const destinationList = $('#destination-list');
const dialogError = $('#dialog-error');
const saveBatchButton = $('#save-batch');
const cancelBatchButton = $('#cancel-batch');
const closeAssign = $('#close-assign');

let rootPath = '';
let folders = [];
let queue = [];
let selectedDestination = '';
let isSaving = false;

function setStatus(message, error = false) {
  appStatus.textContent = message;
  appStatus.style.color = error ? '#b94d42' : '#277451';
}

function makeQueueItem(filePath, relativePath = filePath) {
  return { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, path: filePath, name: filePath.split(/[\\/]/).pop(), relativePath };
}

async function chooseFolder() {
  const result = await window.sortierplatz.chooseFolder();
  if (result.selected) {
    rootPath = result.selected;
  } else {
    rootPath = result.fallback;
    setStatus(`${result.reason}: ${rootPath}`);
  }
  rootName.textContent = rootPath;
  newFolderButton.disabled = false;
  await refreshFolders();
  if (queue.length) openAssignment();
}

async function refreshFolders() {
  if (!rootPath) return;
  folders = await window.sortierplatz.listFolders(rootPath);
  renderFolders();
  folderHint.textContent = `${Math.max(0, folders.length - 1)} Unterordner verfügbar.`;
}

function renderFolders() {
  folderTree.replaceChildren();
  destinationList.replaceChildren();
  for (const folder of folders) {
    const depth = folder.relative ? folder.relative.split(/[\\/]/).length : 0;

    const treeButton = document.createElement('button');
    treeButton.type = 'button';
    treeButton.className = 'folder-option';
    treeButton.style.setProperty('--depth', depth);
    treeButton.textContent = folder.relative || folder.name;
    treeButton.addEventListener('click', () => {
      selectedDestination = folder.path;
      renderFolders();
    });
    treeButton.addEventListener('dragover', (event) => {
      if (event.dataTransfer.types.includes('application/x-sortierplatz-item')) {
        event.preventDefault();
        treeButton.classList.add('drop-target');
      }
    });
    treeButton.addEventListener('dragleave', () => treeButton.classList.remove('drop-target'));
    treeButton.addEventListener('drop', async (event) => {
      event.preventDefault();
      treeButton.classList.remove('drop-target');
      const ids = event.dataTransfer.getData('application/x-sortierplatz-item').split(',').filter(Boolean);
      const items = queue.filter((item) => ids.includes(item.id));
      if (items.length) await saveItems(items, folder.path);
    });
    if (folder.path === selectedDestination) treeButton.classList.add('selected');
    folderTree.append(treeButton);

    const destinationButton = document.createElement('button');
    destinationButton.type = 'button';
    destinationButton.className = 'destination-option';
    destinationButton.style.setProperty('--depth', depth);
    destinationButton.textContent = folder.relative || folder.name;
    destinationButton.addEventListener('click', () => {
      selectedDestination = folder.path;
      renderFolders();
      updateSaveButton();
    });
    if (folder.path === selectedDestination) destinationButton.classList.add('selected');
    destinationList.append(destinationButton);
  }
}

function renderQueue() {
  queueCount.textContent = String(queue.length);
  queueEmpty.hidden = queue.length > 0;
  queueList.replaceChildren();

  for (const item of queue) {
    const row = document.createElement('li');
    row.className = 'queue-item';
    row.draggable = true;
    row.dataset.id = item.id;

    const details = document.createElement('div');
    details.className = 'queue-details';
    const name = document.createElement('strong');
    name.textContent = item.name;
    const path = document.createElement('span');
    path.textContent = item.relativePath;
    details.append(name, path);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'remove-queued';
    remove.textContent = '×';
    remove.addEventListener('click', () => {
      queue = queue.filter((entry) => entry.id !== item.id);
      renderQueue();
    });

    row.append(details, remove);
    row.addEventListener('dragstart', (event) => {
      const selectedRows = [...queueList.querySelectorAll('.queue-item.selected')];
      const selectedIds = selectedRows.length ? selectedRows.map((row) => row.dataset.id) : [item.id];
      event.dataTransfer.setData('application/x-sortierplatz-item', selectedIds.join(','));
      event.dataTransfer.effectAllowed = 'move';
    });
    row.addEventListener('click', (event) => {
      if (event.ctrlKey || event.metaKey) row.classList.toggle('selected');
    });
    queueList.append(row);
  }
}

function addToQueue(paths, relativePaths) {
  for (let index = 0; index < paths.length; index += 1) {
    const relativePath = relativePaths[index] || paths[index];
    const key = `${paths[index]}|${relativePath}`;
    if (!queue.some((item) => `${item.path}|${item.relativePath}` === key)) {
      queue.push(makeQueueItem(paths[index], relativePath));
    }
  }
  renderQueue();
  importDialog.close();
  setStatus(`${paths.length} Datei${paths.length === 1 ? '' : 'en'} wurde in die Warteschlange aufgenommen.`);
  if (rootPath) openAssignment();
  else setStatus('Wähle zuerst einen Zielordner aus.', true);
}

async function saveItems(items, destination) {
  if (isSaving || !items.length || !destination) return;
  isSaving = true;
  saveBatchButton.disabled = true;
  const sourcePaths = items.map((item) => item.path);
  const relativePaths = items.map((item) => item.relativePath);
  const result = await window.sortierplatz.saveFiles({ sourcePaths, destination, relativePaths });

  for (const savedPath of result.saved) {
    const item = items.find((entry) => entry.path && !queue.some((queued) => queued.id === entry.id) ? false : true);
  }

  const savedSources = new Set();
  for (let index = 0; index < sourcePaths.length; index += 1) {
    if (!result.failures.some((failure) => failure.source === sourcePaths[index])) {
      savedSources.add(sourcePaths[index]);
    }
  }
  queue = queue.filter((item) => !savedSources.has(item.path));
  renderQueue();

  if (assignDialog.open) {
    if (queue.length) {
      renderAssignment();
      dialogError.textContent = result.failures.map((failure) => failure.error).join(' · ');
    } else {
      assignDialog.close();
    }
  }

  await refreshFolders();
  isSaving = false;
  if (result.failures.length) setStatus(`${result.saved.length} Datei(en) gespeichert; ${result.failures.length} Fehler.`, true);
  else setStatus(`${result.saved.length} Datei(en) wurden gespeichert.`);
  updateSaveButton();
}

function updateSaveButton() {
  const checked = [...batchList.querySelectorAll('input[type="checkbox"]:checked')];
  saveBatchButton.disabled = isSaving || checked.length === 0 || !selectedDestination;
}

function renderAssignment() {
  batchList.replaceChildren();
  batchSummary.textContent = `${queue.length} Datei${queue.length === 1 ? '' : 'en'} warten auf ihre Zuordnung. Wähle mehrere Dateien und einen Zielordner.`;
  selectAll.checked = true;

  for (const item of queue) {
    const row = document.createElement('li');
    row.className = 'batch-item';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = true;
    checkbox.value = item.id;
    const label = document.createElement('span');
    label.textContent = item.name;
    row.append(checkbox, label);
    checkbox.addEventListener('change', updateSaveButton);
    batchList.append(row);
  }
  renderFolders();
  updateSaveButton();
}

function openAssignment() {
  if (!queue.length || !rootPath) return;
  dialogError.textContent = '';
  renderAssignment();
  assignDialog.showModal();
}

selectAll.addEventListener('change', () => {
  batchList.querySelectorAll('input[type="checkbox"]').forEach((checkbox) => { checkbox.checked = selectAll.checked; });
  updateSaveButton();
});

saveBatchButton.addEventListener('click', async () => {
  const ids = new Set([...batchList.querySelectorAll('input[type="checkbox"]:checked')].map((checkbox) => checkbox.value));
  await saveItems(queue.filter((item) => ids.has(item.id)), selectedDestination);
});

cancelBatchButton.addEventListener('click', () => assignDialog.close());
closeAssign.addEventListener('click', () => assignDialog.close());

chooseFolderButton.addEventListener('click', chooseFolder);

newFolderButton.addEventListener('click', async () => {
  const name = window.prompt('Name des neuen Unterordners:');
  if (!name) return;
  const parent = selectedDestination || rootPath;
  try {
    await window.sortierplatz.createFolder(parent, name);
    await refreshFolders();
    setStatus(`Ordner „${name}“ wurde erstellt.`);
  } catch (error) {
    setStatus(error.message, true);
  }
});

browseButton.addEventListener('click', () => importDialog.showModal());
importBrowse.addEventListener('click', () => filePicker.click());
closeImport.addEventListener('click', () => importDialog.close());
filePicker.addEventListener('change', () => {
  const paths = [...filePicker.files].map((file) => file.path);
  addToQueue(paths, paths.map((filePath) => filePath.split(/[\\/]/).pop()));
  filePicker.value = '';
});

dropZone.addEventListener('dragenter', (event) => { event.preventDefault(); dropZone.classList.add('drag-over'); });
dropZone.addEventListener('dragover', (event) => { event.preventDefault(); dropZone.classList.add('drag-over'); });
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
dropZone.addEventListener('drop', (event) => {
  event.preventDefault();
  dropZone.classList.remove('drag-over');
  const paths = [...event.dataTransfer.files].map((file) => file.path);
  if (paths.length) addToQueue(paths, paths.map((filePath) => filePath.split(/[\\/]/).pop()));
});

importDrop.addEventListener('dragover', (event) => { event.preventDefault(); importDrop.classList.add('drag-over'); });
importDrop.addEventListener('dragleave', () => importDrop.classList.remove('drag-over'));
importDrop.addEventListener('drop', (event) => {
  event.preventDefault();
  importDrop.classList.remove('drag-over');
  const paths = [...event.dataTransfer.files].map((file) => file.path);
  if (paths.length) addToQueue(paths, paths.map((filePath) => filePath.split(/[\\/]/).pop()));
});
