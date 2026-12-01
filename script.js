(() => {
  const $ = (selector) => document.querySelector(selector);
  const chooseFolderButton = $('#choose-folder');
  const newFolderButton = $('#new-folder');
  const openImportButton = $('#open-import');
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
  const importStatus = $('#import-status');
  const dialog = $('#assign-dialog');
  const batchList = $('#batch-list');
  const batchSummary = $('#batch-summary');
  const selectAll = $('#select-all');
  const selectedCount = $('#selected-count');
  const destinationList = $('#destination-list');
  const destinationHint = $('#destination-hint');
  const dialogError = $('#dialog-error');
  const saveBatchButton = $('#save-batch');
  const cancelBatchButton = $('#cancel-batch');

  let rootHandle = null;
  let folders = [];
  let queue = [];
  let activeBatch = [];
  let selectedDestination = '';
  let isSaving = false;
  let storageMode = 'filesystem';
  let virtualDbPromise;

  const hasDirectoryPicker = typeof window.showDirectoryPicker === 'function';
  const hasIndexedDB = typeof window.indexedDB !== 'undefined';
  const canUseFilesystem = hasDirectoryPicker && window.isSecureContext;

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
  function makeId() {
    return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
  function makeQueueItem(file, relativePath = file.webkitRelativePath || file.name) {
    return { id: makeId(), file, relativePath, name: file.name };
  }
  function safeParts(value) {
    return String(value || '').replace(/\\/g, '/').split('/')
      .filter((part) => part && part !== '.' && part !== '..')
      .map((part) => part.replace(/[\\/:*?"<>|]/g, '_'));
  }
  function db() {
    if (!hasIndexedDB) return Promise.reject(new Error('Dieser Browser unterstützt keine lokale Browser-Ablage.'));
    if (!virtualDbPromise) virtualDbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open('sortierplatz-local-v1', 1);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains('files')) database.createObjectStore('files', { keyPath: 'id' });
        if (!database.objectStoreNames.contains('settings')) database.createObjectStore('settings', { keyPath: 'key' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Lokaler Speicher konnte nicht geöffnet werden.'));
    });
    return virtualDbPromise;
  }
  async function idbRequest(storeName, mode, action) {
    const database = await db();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(storeName, mode);
      const request = action(transaction.objectStore(storeName));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Lokaler Speicherzugriff fehlgeschlagen.'));
      transaction.onabort = () => reject(transaction.error || new Error('Lokaler Speichervorgang abgebrochen.'));
    });
  }
  async function virtualFolderPaths() {
    return (await idbRequest('settings', 'readonly', (store) => store.get('folders')))?.value || [];
  }
  async function addVirtualFolder(path) {
    const paths = new Set(await virtualFolderPaths());
    const parts = safeParts(path);
    let current = '';
    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      paths.add(current);
    }
    await idbRequest('settings', 'readwrite', (store) => store.put({ key: 'folders', value: [...paths] }));
  }
  async function activateVirtualWorkspace(reason) {
    if (!hasIndexedDB) {
      setStatus('Der Ordnerdialog wurde geschlossen. Browser-Ablage ist hier nicht verfügbar; bitte wähle einen Ordner erneut aus.', true);
      return;
    }
    storageMode = 'virtual';
    rootHandle = null;
    rootName.textContent = 'Browser-Ablage (lokal)';
    newFolderButton.disabled = false;
    $('#support-message').textContent = 'Der Datei-Explorer wurde ohne Ordnerauswahl geschlossen. Als Alternative wurde eine lokale Browser-Ablage eingerichtet (IndexedDB). Das ist kein echter Explorer-Ordner; du kannst Dateien hier per Download wieder herausholen.';
    await refreshFolders();
    setStatus(reason || 'Browser-Ablage ist aktiv. Dateien bleiben in diesem Browser auf diesem Gerät.');
    renderQueue();
    if (queue.length) openAssignment();
  }
  function addToQueue(items) {
    const existing = new Set(queue.map((item) => `${item.file.name}|${item.file.size}|${item.file.lastModified}|${item.relativePath}`));
    const fresh = items.filter((item) => {
      const key = `${item.file.name}|${item.file.size}|${item.file.lastModified}|${item.relativePath}`;
      if (existing.has(key)) return false;
      existing.add(key);
      return true;
    });
    if (!fresh.length) { setStatus('Diese Dateien befinden sich bereits in der Warteschlange.'); return; }
    queue.push(...fresh);
    renderQueue();
    importDialog.close();
    setStatus(`${fresh.length} Datei${fresh.length === 1 ? '' : 'en'} hinzugefügt. Wähle die Dateien und den Speicherort.`);
    if (rootHandle || storageMode === 'virtual') openAssignment();
    else setStatus('Dateien liegen bereit. Wähle zuerst einen Zielordner aus.');
  }
  function renderQueue() {
    queueCount.textContent = String(queue.length);
    queueEmpty.hidden = queue.length > 0;
    queueList.replaceChildren();
    for (const item of queue) {
      const row = document.createElement('li');
      row.className = 'queue-item';
      row.draggable = Boolean(rootHandle || storageMode === 'virtual');
      const grip = document.createElement('span'); grip.className = 'queue-grip'; grip.textContent = '⠿'; grip.setAttribute('aria-hidden', 'true');
      const details = document.createElement('div'); details.className = 'queue-details';
      const name = document.createElement('strong'); name.textContent = item.name;
      const path = document.createElement('span'); path.textContent = item.relativePath === item.name ? humanSize(item.file.size) : item.relativePath;
      details.append(name, path);
      const remove = document.createElement('button'); remove.className = 'remove-queued'; remove.type = 'button'; remove.textContent = '×';
      remove.setAttribute('aria-label', `${item.name} aus Warteschlange entfernen`);
      remove.addEventListener('click', () => { queue = queue.filter((entry) => entry.id !== item.id); renderQueue(); });
      row.append(grip, details, remove);
      row.addEventListener('dragstart', (event) => { event.dataTransfer.setData('application/x-sortierplatz-queue-id', item.id); event.dataTransfer.effectAllowed = 'move'; row.classList.add('dragging'); });
      row.addEventListener('dragend', () => row.classList.remove('dragging'));
      queueList.append(row);
    }
  }
  async function walkFolders(handle, path = '') {
    const result = [{ path, name: path ? path.split('/').at(-1) : handle.name, handle }];
    const children = [];
    for await (const [name, child] of handle.entries()) if (child.kind === 'directory') children.push([name, child]);
    children.sort(([a], [b]) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    for (const [name, child] of children) result.push(...await walkFolders(child, path ? `${path}/${name}` : name));
    return result;
  }
  async function refreshFolders() {
    try {
      folderHint.textContent = 'Ordnerstruktur wird gelesen …';
      if (storageMode === 'virtual') {
        const paths = await virtualFolderPaths();
        folders = [{ path: '', name: 'Browser-Ablage', handle: null }, ...paths.map((path) => ({ path, name: path.split('/').at(-1), handle: null }))];
      } else if (rootHandle) folders = await walkFolders(rootHandle);
      else return;
      renderFolderTree();
      folderHint.textContent = `${Math.max(0, folders.length - 1)} Unterordner verfügbar.`;
      newFolderButton.disabled = false;
    } catch (error) {
      folderHint.textContent = 'Ordnerstruktur konnte nicht geladen werden.';
      setStatus(error.message || 'Ordnerzugriff fehlgeschlagen.', true);
    }
  }
  function makeFolderButton(folder, depth, isDestination = false) {
    const button = document.createElement('button');
    button.type = 'button'; button.className = isDestination ? 'destination-option' : 'folder-option';
    button.style.setProperty('--depth', String(depth)); button.dataset.path = folder.path;
    const icon = document.createElement('span'); icon.className = 'folder-icon'; icon.textContent = '▰';
    const label = document.createElement('span'); label.textContent = folder.name;
    button.append(icon, label);
    if (isDestination) {
      button.setAttribute('aria-pressed', String(folder.path === selectedDestination));
      button.classList.toggle('selected', folder.path === selectedDestination);
      button.addEventListener('click', () => { selectedDestination = folder.path; renderDestinationList(); });
    } else {
      button.setAttribute('role', 'treeitem');
      button.setAttribute('aria-pressed', String(folder.path === selectedDestination));
      button.classList.toggle('selected', folder.path === selectedDestination);
      button.addEventListener('click', () => { selectedDestination = folder.path; renderFolderTree(); });
      button.addEventListener('dragover', (event) => {
        if (event.dataTransfer.types.includes('application/x-sortierplatz-queue-id')) { event.preventDefault(); button.classList.add('drop-target'); }
      });
      button.addEventListener('dragleave', () => button.classList.remove('drop-target'));
      button.addEventListener('drop', async (event) => {
        const id = event.dataTransfer.getData('application/x-sortierplatz-queue-id');
        if (!id) return;
        event.preventDefault(); button.classList.remove('drop-target');
        const queued = queue.find((item) => item.id === id);
        if (queued) await saveItems([queued], folder);
      });
    }
    return button;
  }
  function renderFolderTree() {
    folderTree.replaceChildren();
    folders.forEach((folder) => folderTree.append(makeFolderButton(folder, folder.path ? folder.path.split('/').length : 0)));
  }
  function renderDestinationList() {
    destinationList.replaceChildren();
    folders.forEach((folder) => destinationList.append(makeFolderButton(folder, folder.path ? folder.path.split('/').length : 0, true)));
    const selected = folders.find((folder) => folder.path === selectedDestination);
    destinationHint.textContent = selected ? `Ausgewählt: ${selected.path || selected.name}` : 'Wähle einen Ordner aus der Struktur:';
    updateBatchControls();
  }
  async function chooseRoot() {
    if (!canUseFilesystem) {
      if (hasIndexedDB) { await activateVirtualWorkspace('Dieser Browser bietet keinen direkten Explorer-Zugriff. Die lokale Browser-Ablage wurde geöffnet.'); return; }
      setStatus('Direkter Explorer-Zugriff benötigt einen aktuellen Chromium-Browser mit HTTPS und lokale Browser-Speicherung.', true);
      return;
    }
    try {
      const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
      rootHandle = handle;
      storageMode = 'filesystem';
      rootName.textContent = handle.name;
      selectedDestination = '';
      $('#support-message').textContent = 'Der Explorer-Ordner wurde ausgewählt. Die Anwendung kann nur innerhalb dieses Ordners arbeiten.';
      await refreshFolders();
      renderQueue();
      setStatus(`„${handle.name}“ ist als Zielordner ausgewählt.`);
      if (queue.length) openAssignment();
    } catch (error) {
      if (error.name === 'AbortError') {
        await activateVirtualWorkspace('Der Explorer wurde ohne Auswahl geschlossen. Eine neue lokale Browser-Ablage wurde erstellt und wird verwendet. Für einen echten Ordner musst du im Explorer einen Speicherort auswählen.');
      } else setStatus(error.message || 'Ordner konnte nicht geöffnet werden.', true);
    }
  }
  async function ensurePermission(handle) {
    if (typeof handle.queryPermission !== 'function') return true;
    let permission = await handle.queryPermission({ mode: 'readwrite' });
    if (permission !== 'granted') permission = await handle.requestPermission({ mode: 'readwrite' });
    return permission === 'granted';
  }
  async function uniqueFileHandle(directory, filename) {
    const dot = filename.lastIndexOf('.');
    const base = dot > 0 ? filename.slice(0, dot) : filename;
    const extension = dot > 0 ? filename.slice(dot) : '';
    let candidate = filename; let index = 1;
    while (true) {
      try { await directory.getFileHandle(candidate); candidate = `${base} (${index})${extension}`; index += 1; }
      catch (error) { if (error.name === 'NotFoundError') return directory.getFileHandle(candidate, { create: true }); throw error; }
    }
  }
  async function saveToFilesystem(item, destination) {
    const parts = safeParts(item.relativePath);
    const filename = parts.pop() || item.name;
    let directory = destination.handle;
    for (const part of parts) directory = await directory.getDirectoryHandle(part, { create: true });
    const fileHandle = await uniqueFileHandle(directory, filename);
    const writable = await fileHandle.createWritable();
    try { await item.file.stream().pipeTo(writable); }
    catch (error) { try { await writable.abort(); } catch {} try { await directory.removeEntry(fileHandle.name); } catch {} throw error; }
  }
  async function saveToVirtual(item, destination) {
    const parts = safeParts(item.relativePath);
    const parent = parts.slice(0, -1);
    const fullPath = [destination.path, ...parent].filter(Boolean).join('/');
    if (fullPath) await addVirtualFolder(fullPath);
    await idbRequest('files', 'readwrite', (store) => store.put({
      id: makeId(), name: item.name, relativePath: item.relativePath, folderPath: fullPath,
      size: item.file.size, type: item.file.type, lastModified: item.file.lastModified,
      blob: item.file, savedAt: Date.now()
    }));
  }
  async function saveItems(items, destination) {
    if (isSaving || !items.length) return;
    isSaving = true;
    try {
      if (storageMode === 'filesystem' && (!rootHandle || !await ensurePermission(rootHandle))) throw new Error('Zugriff auf den ausgewählten Ordner wurde nicht erteilt.');
      saveBatchButton.disabled = true;
      let saved = 0; const failures = [];
      for (const item of items) {
        try {
          if (storageMode === 'virtual') await saveToVirtual(item, destination);
          else await saveToFilesystem(item, destination);
          queue = queue.filter((entry) => entry.id !== item.id); saved += 1;
        } catch (error) { failures.push(`${item.name}: ${error.message || 'Speichern fehlgeschlagen'}`); }
      }
      renderQueue(); await refreshFolders();
      if (dialog.open) {
        activeBatch = queue.slice();
        if (activeBatch.length) { selectedDestination = ''; renderBatch(); dialogError.textContent = failures.join(' · '); }
        else dialog.close();
      }
      const destinationName = destination.path || (storageMode === 'virtual' ? 'Browser-Ablage' : rootHandle.name);
      if (failures.length) setStatus(`${saved} gespeichert. Fehler: ${failures.join(' · ')}`, true);
      else setStatus(`${saved} Datei${saved === 1 ? '' : 'en'} in „${destinationName}“ gespeichert.`);
    } catch (error) { dialogError.textContent = error.message || 'Speichern nicht möglich.'; setStatus(error.message || 'Speichern nicht möglich.', true); }
    finally { isSaving = false; updateBatchControls(); }
  }
  function updateBatchControls() {
    const checked = batchList.querySelectorAll('input[type="checkbox"]:checked').length;
    selectedCount.textContent = `${checked} ausgewählt`;
    const exists = folders.some((folder) => folder.path === selectedDestination);
    saveBatchButton.disabled = isSaving || checked === 0 || !exists;
    saveBatchButton.textContent = isSaving ? 'Wird gespeichert …' : `Ausgewählte ablegen (${checked})`;
  }
  function renderBatch() {
    batchList.replaceChildren();
    batchSummary.textContent = `${activeBatch.length} Datei${activeBatch.length === 1 ? '' : 'en'} warten. Wähle eine oder mehrere Dateien und ihren Zielordner. Übrige Dateien kannst du danach separat zuordnen.`;
    selectAll.checked = activeBatch.length > 0;
    for (const item of activeBatch) {
      const row = document.createElement('li'); row.className = 'batch-item';
      const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.checked = true; checkbox.value = item.id;
      checkbox.setAttribute('aria-label', `${item.name} für diesen Ablagevorgang auswählen`);
      const details = document.createElement('span'); details.className = 'batch-details';
      const filename = document.createElement('strong'); filename.textContent = item.name;
      const path = document.createElement('small'); path.textContent = `${item.relativePath} · ${humanSize(item.file.size)}`;
      details.append(filename, path); row.append(checkbox, details);
      checkbox.addEventListener('change', () => { selectAll.checked = batchList.querySelectorAll('input[type="checkbox"]:checked').length === activeBatch.length; updateBatchControls(); });
      batchList.append(row);
    }
    renderDestinationList();
  }
  function openAssignment() {
    if (!queue.length || (!rootHandle && storageMode !== 'virtual') || dialog.open) return;
    activeBatch = queue.slice(); selectedDestination = ''; dialogError.textContent = ''; renderBatch(); dialog.showModal();
  }
  selectAll.addEventListener('change', () => { batchList.querySelectorAll('input[type="checkbox"]').forEach((box) => { box.checked = selectAll.checked; }); updateBatchControls(); });
  saveBatchButton.addEventListener('click', async () => {
    const ids = new Set([...batchList.querySelectorAll('input[type="checkbox"]:checked')].map((box) => box.value));
    const items = activeBatch.filter((item) => ids.has(item.id));
    const destination = folders.find((folder) => folder.path === selectedDestination);
    if (items.length && destination) await saveItems(items, destination);
  });
  cancelBatchButton.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { if (queue.length) setStatus(`${queue.length} Datei${queue.length === 1 ? '' : 'en'} noch nicht zugeordnet. Du kannst sie später weiter bearbeiten.`); });
  newFolderButton.addEventListener('click', async () => {
    const name = window.prompt('Name des neuen Unterordners:');
    if (!name || !name.trim()) return;
    const safeName = name.trim().replace(/[\\/:*?"<>|]/g, '_');
    try {
      if (storageMode === 'virtual') await addVirtualFolder(selectedDestination ? `${selectedDestination}/${safeName}` : safeName);
      else {
        const parent = folders.find((folder) => folder.path === selectedDestination) || folders[0];
        await parent.handle.getDirectoryHandle(safeName, { create: true });
      }
      await refreshFolders(); setStatus(`Ordner „${safeName}“ wurde erstellt.`);
    } catch (error) { setStatus(error.message || 'Ordner konnte nicht erstellt werden.', true); }
  });
  async function entryToFiles(entry, prefix = '') {
    if (entry.isFile) return new Promise((resolve) => entry.file((file) => resolve([makeQueueItem(file, `${prefix}${file.name}`)), () => resolve([])));
    if (!entry.isDirectory) return [];
    const path = `${prefix}${entry.name}/`; const reader = entry.createReader(); const children = [];
    while (true) { const batch = await new Promise((resolve) => reader.readEntries(resolve, () => resolve([]))); if (!batch.length) break; children.push(...batch); }
    return (await Promise.all(children.map((child) => entryToFiles(child, path)))).flat();
  }
  async function filesFromTransfer(transfer) {
    const items = [...(transfer.items || [])]; const results = [];
    for (const item of items) {
      if (item.kind !== 'file') continue;
      const entry = typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null;
      if (entry) results.push(...await entryToFiles(entry));
      else { const file = item.getAsFile(); if (file) results.push(makeQueueItem(file)); }
    }
    if (!items.length) results.push(...[...(transfer.files || [])].map((file) => makeQueueItem(file)));
    return results;
  }
  function handleDropArea(area, onFiles) {
    area.addEventListener('dragover', (event) => { event.preventDefault(); area.classList.add('drag-over'); });
    area.addEventListener('dragleave', (event) => { if (!area.contains(event.relatedTarget)) area.classList.remove('drag-over'); });
    area.addEventListener('drop', async (event) => {
      event.preventDefault(); area.classList.remove('drag-over');
      const files = await filesFromTransfer(event.dataTransfer);
      if (files.length) onFiles(files); else setStatus('Keine lesbaren Dateien gefunden.', true);
    });
    area.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); filePicker.click(); } });
  }
  handleDropArea(dropZone, addToQueue);
  handleDropArea(importDrop, (files) => { importDialog.close(); addToQueue(files); });
  dropZone.addEventListener('click', (event) => { if (event.target === dropZone || event.target.closest('.drop-icon, h3, p')) filePicker.click(); });
  browseButton.addEventListener('click', (event) => { event.stopPropagation(); filePicker.click(); });
  openImportButton.addEventListener('click', () => { importStatus.textContent = ''; importDialog.showModal(); });
  importBrowse.addEventListener('click', () => filePicker.click());
  closeImport.addEventListener('click', () => importDialog.close());
  filePicker.addEventListener('change', () => {
    const files = [...filePicker.files].map((file) => makeQueueItem(file, file.webkitRelativePath || file.name));
    filePicker.value = '';
    if (files.length) { importDialog.close(); addToQueue(files); }
  });
  document.addEventListener('dragover', (event) => event.preventDefault());
  document.addEventListener('drop', (event) => { if (!event.target.closest('.drop-zone, .folder-tree')) event.preventDefault(); });
  chooseFolderButton.addEventListener('click', chooseRoot);

  if (!canUseFilesystem && hasIndexedDB) {
    chooseFolderButton.textContent = 'Browser-Ablage öffnen';
    $('#support-message').textContent = 'Direkter Explorer-Zugriff ist in diesem Browser nicht verfügbar. Dateien können stattdessen lokal in der Browser-Ablage gespeichert werden.';
  }
})();
