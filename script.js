(() => {
  const chooseFolderButton = document.querySelector('#choose-folder');
  const newFolderButton = document.querySelector('#new-folder');
  const rootName = document.querySelector('#root-name');
  const folderHint = document.querySelector('#folder-hint');
  const folderTree = document.querySelector('#folder-tree');
  const dropZone = document.querySelector('#drop-zone');
  const browseButton = document.querySelector('#browse-files');
  const filePicker = document.querySelector('#file-picker');
  const queueList = document.querySelector('#queue-list');
  const queueEmpty = document.querySelector('#queue-empty');
  const queueCount = document.querySelector('#queue-count');
  const appStatus = document.querySelector('#app-status');
  const dialog = document.querySelector('#assign-dialog');
  const batchList = document.querySelector('#batch-list');
  const batchSummary = document.querySelector('#batch-summary');
  const selectAll = document.querySelector('#select-all');
  const selectedCount = document.querySelector('#selected-count');
  const destinationList = document.querySelector('#destination-list');
  const destinationHint = document.querySelector('#destination-hint');
  const dialogError = document.querySelector('#dialog-error');
  const saveBatchButton = document.querySelector('#save-batch');
  const cancelBatchButton = document.querySelector('#cancel-batch');

  let rootHandle = null;
  let folders = [];
  let queue = [];
  let activeBatch = [];
  let selectedDestination = '';
  let isSaving = false;

  const hasDirectoryPicker = typeof window.showDirectoryPicker === 'function';

  function setStatus(message, isError = false) {
    appStatus.textContent = message;
    appStatus.classList.toggle('error', isError);
  }

  function humanSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let value = bytes / 1024;
    let index = 0;
    while (value >= 1024 && index < units.length - 1) { value /= 1024; index += 1; }
    return `${value.toFixed(1)} ${units[index]}`;
  }

  function safeRelativePath(value) {
    return String(value || '').replace(/\\/g, '/').split('/')
      .filter((part) => part && part !== '.' && part !== '..')
      .map((part) => part.replace(/[\\/:*?"<>|]/g, '_'));
  }

  function makeQueueItem(file, relativePath = file.webkitRelativePath || file.name) {
    return { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, file, relativePath, name: file.name };
  }

  function addToQueue(items) {
    const existing = new Set(queue.map((item) => `${item.file.name}|${item.file.size}|${item.file.lastModified}|${item.relativePath}`));
    const fresh = items.filter((item) => {
      const key = `${item.file.name}|${item.file.size}|${item.file.lastModified}|${item.relativePath}`;
      if (existing.has(key)) return false;
      existing.add(key);
      return true;
    });
    if (!fresh.length) {
      setStatus('Diese Dateien befinden sich bereits in der Warteschlange.');
      return;
    }
    queue.push(...fresh);
    renderQueue();
    setStatus(`${fresh.length} Datei${fresh.length === 1 ? '' : 'en'} zur Warteschlange hinzugefügt.`);
    if (rootHandle) openAssignment();
    else setStatus('Dateien liegen bereit. Wähle zuerst den Zielordner aus.');
  }

  function renderQueue() {
    queueCount.textContent = String(queue.length);
    queueEmpty.hidden = queue.length > 0;
    queueList.replaceChildren();
    for (const item of queue) {
      const row = document.createElement('li');
      row.className = 'queue-item';
      row.draggable = Boolean(rootHandle);
      row.dataset.queueId = item.id;
      const grip = document.createElement('span');
      grip.className = 'queue-grip';
      grip.textContent = '⠿';
      grip.setAttribute('aria-hidden', 'true');
      const details = document.createElement('div');
      details.className = 'queue-details';
      const name = document.createElement('strong');
      name.textContent = item.name;
      const path = document.createElement('span');
      path.textContent = item.relativePath === item.name ? humanSize(item.file.size) : item.relativePath;
      details.append(name, path);
      const remove = document.createElement('button');
      remove.className = 'remove-queued';
      remove.type = 'button';
      remove.textContent = '×';
      remove.setAttribute('aria-label', `${item.name} aus Warteschlange entfernen`);
      remove.addEventListener('click', () => {
        queue = queue.filter((entry) => entry.id !== item.id);
        renderQueue();
      });
      row.append(grip, details, remove);
      row.addEventListener('dragstart', (event) => {
        event.dataTransfer.setData('application/x-sortierplatz-queue-id', item.id);
        event.dataTransfer.effectAllowed = 'move';
        row.classList.add('dragging');
      });
      row.addEventListener('dragend', () => row.classList.remove('dragging'));
      queueList.append(row);
    }
  }

  async function walkFolders(handle, path = '') {
    const result = [{ path, name: path ? path.split('/').at(-1) : handle.name, handle }];
    const childFolders = [];
    for await (const [name, child] of handle.entries()) {
      if (child.kind === 'directory') childFolders.push([name, child]);
    }
    childFolders.sort(([a], [b]) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    for (const [name, child] of childFolders) {
      result.push(...await walkFolders(child, path ? `${path}/${name}` : name));
    }
    return result;
  }

  async function refreshFolders() {
    if (!rootHandle) return;
    folderHint.textContent = 'Ordnerstruktur wird gelesen …';
    try {
      folders = await walkFolders(rootHandle);
      renderFolderTree();
      folderHint.textContent = `${folders.length - 1} Unterordner verfügbar. Dateien bleiben auf deinem Gerät.`;
      newFolderButton.disabled = false;
    } catch (error) {
      folderHint.textContent = 'Die Ordnerstruktur konnte nicht gelesen werden. Prüfe die Zugriffsberechtigung.';
      setStatus(error.message || 'Ordnerzugriff fehlgeschlagen.', true);
    }
  }

  function makeFolderButton(folder, depth, isDestination = false) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = isDestination ? 'destination-option' : 'folder-option';
    button.style.setProperty('--depth', String(depth));
    button.dataset.path = folder.path;
    button.setAttribute('aria-label', `${folder.name}${folder.path ? `, ${folder.path}` : ', Stammordner'}`);
    const icon = document.createElement('span');
    icon.className = 'folder-icon';
    icon.textContent = '▰';
    const label = document.createElement('span');
    label.textContent = folder.name;
    button.append(icon, label);
    if (isDestination) {
      button.setAttribute('aria-pressed', String(folder.path === selectedDestination));
      button.classList.toggle('selected', folder.path === selectedDestination);
      button.addEventListener('click', () => {
        selectedDestination = folder.path;
        renderDestinationList();
      });
    } else {
      button.setAttribute('role', 'treeitem');
      button.addEventListener('dragover', (event) => {
        if (event.dataTransfer.types.includes('application/x-sortierplatz-queue-id')) {
          event.preventDefault();
          button.classList.add('drop-target');
        }
      });
      button.addEventListener('dragleave', () => button.classList.remove('drop-target'));
      button.addEventListener('drop', async (event) => {
        const id = event.dataTransfer.getData('application/x-sortierplatz-queue-id');
        if (!id) return;
        event.preventDefault();
        button.classList.remove('drop-target');
        const queued = queue.find((item) => item.id === id);
        const target = folders.find((entry) => entry.path === folder.path);
        if (queued && target) await saveItems([queued], target);
      });
      button.addEventListener('click', () => {
        selectedDestination = folder.path;
        renderFolderTree();
      });
      button.setAttribute('aria-pressed', String(folder.path === selectedDestination));
      button.classList.toggle('selected', folder.path === selectedDestination);
    }
    return button;
  }

  function renderFolderTree() {
    folderTree.replaceChildren();
    folders.forEach((folder) => {
      const depth = folder.path ? folder.path.split('/').length : 0;
      folderTree.append(makeFolderButton(folder, depth));
    });
  }

  function renderDestinationList() {
    destinationList.replaceChildren();
    folders.forEach((folder) => {
      const depth = folder.path ? folder.path.split('/').length : 0;
      destinationList.append(makeFolderButton(folder, depth, true));
    });
    const selected = folders.find((folder) => folder.path === selectedDestination);
    destinationHint.textContent = selected ? `Ausgewählt: ${selected.path || selected.name}` : 'Wähle einen Ordner aus der Struktur:';
    updateBatchControls();
  }

  async function chooseRoot() {
    if (!hasDirectoryPicker) {
      setStatus('Dieser Browser unterstützt den Ordnerzugriff nicht. Bitte verwende einen aktuellen Chromium-Browser über HTTPS.', true);
      return;
    }
    try {
      rootHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
      rootName.textContent = rootHandle.name;
      selectedDestination = '';
      await refreshFolders();
      renderQueue();
      setStatus(`„${rootHandle.name}“ ist als Zielordner ausgewählt.`);
      if (queue.length) openAssignment();
    } catch (error) {
      if (error.name !== 'AbortError') setStatus(error.message || 'Ordner konnte nicht geöffnet werden.', true);
    }
  }

  async function ensurePermission(handle) {
    if (typeof handle.queryPermission !== 'function') return true;
    let permission = await handle.queryPermission({ mode: 'readwrite' });
    if (permission !== 'granted') permission = await handle.requestPermission({ mode: 'readwrite' });
    return permission === 'granted';
  }

  async function getUniqueFileHandle(directory, filename) {
    const dot = filename.lastIndexOf('.');
    const base = dot > 0 ? filename.slice(0, dot) : filename;
    const extension = dot > 0 ? filename.slice(dot) : '';
    let candidate = filename;
    let index = 1;
    while (true) {
      try {
        await directory.getFileHandle(candidate);
        candidate = `${base} (${index})${extension}`;
        index += 1;
      } catch (error) {
        if (error.name === 'NotFoundError') return directory.getFileHandle(candidate, { create: true });
        throw error;
      }
    }
  }

  async function writeItem(item, destination) {
    let pathParts = safeRelativePath(item.relativePath);
    if (!pathParts.length) pathParts = [item.name];
    const filename = pathParts.pop();
    let directory = destination.handle;
    for (const part of pathParts) directory = await directory.getDirectoryHandle(part, { create: true });
    const fileHandle = await getUniqueFileHandle(directory, filename);
    const writable = await fileHandle.createWritable();
    try {
      await item.file.stream().pipeTo(writable);
    } catch (error) {
      try { await writable.abort(); } catch { /* closed already */ }
      try { await directory.removeEntry(fileHandle.name); } catch { /* partial file cleanup is best effort */ }
      throw error;
    }
  }

  async function saveItems(items, destination) {
    if (!rootHandle || isSaving || !items.length) return;
    isSaving = true;
    try {
      if (!await ensurePermission(rootHandle)) throw new Error('Zugriff auf den ausgewählten Ordner wurde nicht erteilt.');
      saveBatchButton.disabled = true;
      let saved = 0;
      const failures = [];
      for (const item of items) {
        try {
          await writeItem(item, destination);
          queue = queue.filter((entry) => entry.id !== item.id);
          saved += 1;
        } catch (error) {
          failures.push(`${item.name}: ${error.message || 'Speichern fehlgeschlagen'}`);
        }
      }
      renderQueue();
      await refreshFolders();
      if (dialog.open) {
        activeBatch = queue.slice();
        if (activeBatch.length) {
          selectedDestination = '';
          renderBatch();
          dialogError.textContent = failures.join(' · ');
        } else {
          dialog.close();
        }
      }
      if (failures.length) setStatus(`${saved} gespeichert. Fehler: ${failures.join(' · ')}`, true);
      else setStatus(`${saved} Datei${saved === 1 ? '' : 'en'} in „${destination.path || rootHandle.name}“ gespeichert.`);
    } catch (error) {
      dialogError.textContent = error.message || 'Speichern nicht möglich.';
      setStatus(error.message || 'Speichern nicht möglich.', true);
    } finally {
      isSaving = false;
      updateBatchControls();
    }
  }

  function updateBatchControls() {
    const checked = batchList.querySelectorAll('input[type="checkbox"]:checked').length;
    selectedCount.textContent = `${checked} ausgewählt`;
    const destinationExists = folders.some((folder) => folder.path === selectedDestination);
    saveBatchButton.disabled = isSaving || checked === 0 || !destinationExists;
    saveBatchButton.textContent = isSaving ? 'Wird gespeichert …' : `Ausgewählte ablegen (${checked})`;
  }

  function renderBatch() {
    batchList.replaceChildren();
    batchSummary.textContent = `${activeBatch.length} Datei${activeBatch.length === 1 ? '' : 'en'} warten. Wähle eine oder mehrere Dateien und ihren Zielordner. Die übrigen Dateien bleiben in der Warteschlange und können danach separat zugeordnet werden.`;
    selectAll.checked = activeBatch.length > 0;
    for (const item of activeBatch) {
      const row = document.createElement('li');
      row.className = 'batch-item';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = true;
      checkbox.value = item.id;
      checkbox.setAttribute('aria-label', `${item.name für diesen Ablagevorgang auswählen`);
      const details = document.createElement('span');
      details.className = 'batch-details';
      const filename = document.createElement('strong');
      filename.textContent = item.name;
      const path = document.createElement('small');
      path.textContent = `${item.relativePath} · ${humanSize(item.file.size)}`;
      details.append(filename, path);
      row.append(checkbox, details);
      checkbox.addEventListener('change', () => {
        selectAll.checked = batchList.querySelectorAll('input[type="checkbox"]:checked').length === activeBatch.length;
        updateBatchControls();
      });
      batchList.append(row);
    }
    renderDestinationList();
  }

  function openAssignment() {
    if (!queue.length || !rootHandle || dialog.open) return;
    activeBatch = queue.slice();
    selectedDestination = '';
    dialogError.textContent = '';
    renderBatch();
    dialog.showModal();
  }

  selectAll.addEventListener('change', () => {
    batchList.querySelectorAll('input[type="checkbox"]').forEach((checkbox) => { checkbox.checked = selectAll.checked; });
    updateBatchControls();
  });

  saveBatchButton.addEventListener('click', async () => {
    const selectedIds = new Set([...batchList.querySelectorAll('input[type="checkbox"]:checked')].map((checkbox) => checkbox.value));
    const items = activeBatch.filter((item) => selectedIds.has(item.id));
    const destination = folders.find((folder) => folder.path === selectedDestination);
    if (!items.length || !destination) return;
    await saveItems(items, destination);
  });

  cancelBatchButton.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    if (queue.length && rootHandle) setStatus(`${queue.length} Datei${queue.length === 1 ? '' : 'en'} noch nicht zugeordnet. Klicke auf „Warteschlange zuordnen“, um fortzufahren.`);
  });

  newFolderButton.addEventListener('click', async () => {
    if (!rootHandle) return;
    const name = window.prompt('Name des neuen Unterordners:');
    if (!name || !name.trim()) return;
    const safeName = name.trim().replace(/[\\/:*?"<>|]/g, '_');
    try {
      await rootHandle.getDirectoryHandle(safeName, { create: true });
      await refreshFolders();
      setStatus(`Ordner „${safeName}“ wurde erstellt.`);
    } catch (error) {
      setStatus(error.message || 'Ordner konnte nicht erstellt werden.', true);
    }
  });

  async function entryToFiles(entry, prefix = '') {
    if (entry.isFile) {
      return new Promise((resolve) => entry.file((file) => resolve([makeQueueItem(file, `${prefix}${file.name}`)), () => resolve([])));
    }
    if (!entry.isDirectory) return [];
    const path = `${prefix}${entry.name}/`;
    const reader = entry.createReader();
    const children = [];
    while (true) {
      const batch = await new Promise((resolve) => reader.readEntries(resolve, () => resolve([])));
      if (!batch.length) break;
      children.push(...batch);
    }
    const nested = await Promise.all(children.map((child) => entryToFiles(child, path)));
    return nested.flat();
  }

  async function droppedFiles(dataTransfer) {
    const items = [...(dataTransfer.items || [])];
    const results = [];
    for (const item of items) {
      if (item.kind !== 'file') continue;
      const entry = typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null;
      if (entry) results.push(...await entryToFiles(entry));
      else {
        const file = item.getAsFile();
        if (file) results.push(makeQueueItem(file));
      }
    }
    if (!items.length) results.push(...[...(dataTransfer.files || [])].map((file) => makeQueueItem(file)));
    return results;
  }

  dropZone.addEventListener('dragover', (event) => {
    event.preventDefault();
    dropZone.classList.add('drag-over');
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  });
  dropZone.addEventListener('dragleave', (event) => {
    if (!dropZone.contains(event.relatedTarget)) dropZone.classList.remove('drag-over');
  });
  dropZone.addEventListener('drop', async (event) => {
    event.preventDefault();
    dropZone.classList.remove('drag-over');
    const files = await droppedFiles(event.dataTransfer);
    if (files.length) addToQueue(files);
    else setStatus('In diesem Drop wurden keine lesbaren Dateien gefunden.', true);
  });
  dropZone.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); filePicker.click(); }
  });
  browseButton.addEventListener('click', (event) => { event.stopPropagation(); filePicker.click(); });
  dropZone.addEventListener('click', (event) => { if (event.target === dropZone || event.target.closest('.drop-icon, h3, p')) filePicker.click(); });
  filePicker.addEventListener('change', () => {
    const files = [...filePicker.files].map((file) => makeQueueItem(file, file.webkitRelativePath || file.name));
    if (files.length) addToQueue(files);
    filePicker.value = '';
  });

  document.addEventListener('dragover', (event) => event.preventDefault());
  document.addEventListener('drop', (event) => {
    if (!dropZone.contains(event.target) && !event.target.closest('.folder-tree')) event.preventDefault();
  });
  chooseFolderButton.addEventListener('click', chooseRoot);

  if (!hasDirectoryPicker) {
    chooseFolderButton.disabled = true;
    chooseFolderButton.textContent = 'Browser nicht unterstützt';
    setStatus('Ordnerzugriff ist in diesem Browser nicht verfügbar. Verwende Chrome, Edge oder einen anderen aktuellen Chromium-Browser über HTTPS.', true);
  }
})();
