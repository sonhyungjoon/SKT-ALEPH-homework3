(() => {
  'use strict';

  const library = document.getElementById('library');
  const nameInput = document.getElementById('tplName');
  const list = document.getElementById('templateList');
  const saveNew = document.getElementById('saveNew');
  const overwrite = document.getElementById('overwrite');
  const remove = document.getElementById('removeTemplate');
  const exportButton = document.getElementById('exportJson');
  const importInput = document.getElementById('importJson');
  const status = document.getElementById('libraryStatus');
  const MAX_FILE_BYTES = 96 * 1024 * 1024;
  const MAX_IMPORT_RECORDS = 1000;
  const ID_PATTERN = /^[a-zA-Z0-9_-]{1,100}$/;
  const RATIOS = ['1:1', '4:5', '9:16'];
  const SCENES = ['lake', 'dune', 'forest'];

  let selectedId = null;
  let recordCount = 0;
  let busy = false;
  let refreshQueued = false;
  let connection = null;
  let channel = null;

  function say(message, type = 'success') {
    status.textContent = message;
    status.dataset.kind = type;
    window.press.notify(message, type);
  }

  function controls() {
    saveNew.disabled = busy;
    overwrite.disabled = busy || !selectedId;
    remove.disabled = busy || !selectedId;
    exportButton.disabled = busy || !recordCount;
    importInput.disabled = busy;
    list.setAttribute('aria-busy', String(busy));
  }

  function errorText(error) {
    if (error?.name === 'QuotaExceededError') {
      return '브라우저 저장 공간이 부족합니다. 작은 이미지를 쓰거나 템플릿을 백업한 뒤 공간을 확보해 주세요.';
    }
    if (error?.name === 'SecurityError' || error?.name === 'InvalidStateError') {
      return '이 브라우저에서 기기 저장소를 사용할 수 없습니다. 저장소 사용을 허용한 창에서 다시 시도해 주세요.';
    }
    if (error?.name === 'VersionError' || error?.name === 'UnknownError' || error?.name === 'AbortError') {
      return '기기 저장소에서 작업을 완료하지 못했습니다. 창을 다시 열고 시도해 주세요.';
    }
    return error instanceof Error && error.message ? error.message : '작업을 완료하지 못했습니다.';
  }

  async function perform(work) {
    if (busy) return;
    busy = true;
    controls();
    try {
      await work();
    } catch (error) {
      say(errorText(error), 'error');
    } finally {
      busy = false;
      controls();
      if (refreshQueued && library.open) {
        refreshQueued = false;
        void perform(refresh);
      }
    }
  }

  async function database() {
    if (!connection) {
      if (!window.indexedDB) throw new Error('이 브라우저에서는 템플릿을 저장할 수 없습니다.');
      connection = new Promise((resolve, reject) => {
        const request = indexedDB.open('layerpress-library', 1);
        let blocked = false;
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains('templates')) {
            db.createObjectStore('templates', { keyPath: 'id' });
          }
        };
        request.onblocked = () => {
          blocked = true;
          reject(new Error('다른 편집기 탭이 저장소를 사용 중입니다. 해당 탭을 닫고 다시 시도해 주세요.'));
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          if (blocked) {
            db.close();
            return;
          }
          db.onversionchange = () => {
            db.close();
            connection = null;
          };
          db.onclose = () => { connection = null; };
          resolve(db);
        };
      }).catch(error => {
        connection = null;
        throw error;
      });
    }
    return connection;
  }

  async function transaction(mode, operation) {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('templates', mode);
      let request;
      let reason;
      const abort = error => {
        reason = error;
        tx.abort();
      };
      tx.oncomplete = () => resolve(request?.result);
      tx.onabort = () => reject(reason || tx.error || new Error('저장 작업이 취소되었습니다.'));
      try {
        request = operation(tx.objectStore('templates'), abort);
      } catch (error) {
        abort(error);
      }
    });
  }

  function modifyExisting(id, change) {
    return transaction('readwrite', (store, abort) => {
      const request = store.getKey(id);
      request.onsuccess = () => {
        if (request.result === undefined) {
          abort(new Error('선택한 템플릿이 다른 탭에서 삭제되었습니다. 목록을 다시 열어 주세요.'));
          return;
        }
        try {
          change(store);
        } catch (error) {
          abort(error);
        }
      };
    });
  }

  function validName(name) {
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 80) {
      throw new Error('템플릿 이름을 1~80자로 입력해 주세요.');
    }
    return name.trim();
  }

  function validHeader(row) {
    if (!row || typeof row !== 'object' || Array.isArray(row) ||
        typeof row.id !== 'string' || !ID_PATTERN.test(row.id) ||
        !row.design || typeof row.design !== 'object' || Array.isArray(row.design)) {
      throw new Error('템플릿의 필수 항목(id, name, design)을 확인해 주세요.');
    }
    return { id: row.id, name: validName(row.name) };
  }

  function newId() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, v => v.toString(16).padStart(2, '0')).join('');
  }

  function templateButton(row) {
    const { id, name } = validHeader(row);
    const { scene, image, ratio } = row.design;
    if (!RATIOS.includes(ratio)) throw new Error('손상된 템플릿 비율입니다.');
    const icon = document.createElement('img');
    if (SCENES.includes(scene)) {
      icon.src = 'assets/' + scene + '.webp';
    } else if (scene === 'upload' && typeof image === 'string' && image.startsWith('data:image/png;base64,')) {
      icon.src = image;
    } else {
      throw new Error('손상된 템플릿 이미지입니다.');
    }
    icon.width = 44;
    icon.height = 44;
    icon.loading = 'lazy';
    icon.alt = '';
    icon.className = 'template-thumb';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'template-row';
    button.dataset.load = id;
    button.setAttribute('aria-pressed', String(id === selectedId));
    const label = document.createElement('span');
    label.className = 'template-name';
    label.textContent = name;
    const format = document.createElement('small');
    format.className = 'template-ratio';
    format.textContent = ratio;
    button.append(icon, label, format);
    return button;
  }

  async function refresh() {
    const records = await transaction('readonly', store => store.getAll());
    if (selectedId && !records.some(row => row.id === selectedId)) {
      selectedId = null;
      nameInput.value = '';
    }
    const fragment = document.createDocumentFragment();
    let damaged = 0;
    const ordered = new Intl.Collator('ko', { numeric: true });
    records.sort((a, b) => ordered.compare(String(a.name || ''), String(b.name || '')));
    for (const row of records) {
      try {
        fragment.append(templateButton(row));
      } catch {
        damaged++;
      }
    }
    recordCount = records.length;
    if (!recordCount || damaged) {
      const note = document.createElement('p');
      note.className = 'template-empty';
      note.textContent = damaged
        ? '읽을 수 없는 저장 항목 ' + damaged + '개가 있습니다. 정상 백업을 가져오면 같은 ID의 항목을 복구합니다.'
        : '저장한 템플릿이 없습니다. 현재 작업에 이름을 붙여 저장하세요.';
      fragment.append(note);
    }
    list.replaceChildren(fragment);
    controls();
  }

  function changed() {
    if (channel) channel.postMessage('templates-changed');
  }

  async function save(replace) {
    const name = validName(nameInput.value);
    const id = replace ? selectedId : newId();
    if (!id) throw new Error('수정할 템플릿을 먼저 선택해 주세요.');
    const design = await window.press.validateDesign(window.press.getDesign());
    const row = { id, name, design };
    if (replace) {
      await modifyExisting(id, store => store.put(row));
    } else {
      await transaction('readwrite', store => store.add(row));
    }
    selectedId = id;
    nameInput.value = name;
    changed();
    await refresh();
    say('‘' + name + '’ 템플릿을 ' + (replace ? '수정했습니다.' : '저장했습니다.'));
  }

  async function loadTemplate(id) {
    const row = await transaction('readonly', store => store.get(id));
    if (!row) {
      await refresh();
      throw new Error('선택한 템플릿을 찾을 수 없습니다.');
    }
    const { name } = validHeader(row);
    const design = await window.press.validateDesign(row.design);
    await window.press.applyDesign(design);
    selectedId = row.id;
    nameInput.value = name;
    await refresh();
    say('‘' + name + '’ 템플릿을 불러왔습니다.');
  }

  async function deleteTemplate() {
    if (!selectedId) throw new Error('삭제할 템플릿을 먼저 선택해 주세요.');
    await modifyExisting(selectedId, store => store.delete(selectedId));
    selectedId = null;
    nameInput.value = '';
    changed();
    await refresh();
    say('선택한 템플릿을 삭제했습니다. 편집 중인 이미지는 그대로 유지됩니다.');
  }

  async function exportBackup() {
    const records = await transaction('readonly', store => store.getAll());
    if (!records.length) throw new Error('내보낼 템플릿을 먼저 저장해 주세요.');
    const templates = [];
    for (const row of records) {
      const header = validHeader(row);
      const design = await window.press.validateDesign(row.design);
      templates.push({ ...header, design });
    }
    const blob = new Blob([JSON.stringify({ version: 1, templates })], { type: 'application/json' });
    if (blob.size > MAX_FILE_BYTES || templates.length > MAX_IMPORT_RECORDS) {
      throw new Error('한 번에 백업할 수 있는 크기(96 MiB 또는 1,000개)를 넘었습니다.');
    }
    window.press.download(blob, 'layerpress-templates.json');
    say('템플릿 ' + templates.length + '개를 JSON으로 내보냈습니다.');
  }

  async function importBackup(file) {
    if (file.size > MAX_FILE_BYTES) throw new Error('가져올 JSON은 96 MiB 이하여야 합니다.');
    let data;
    try {
      const text = await file.text();
      data = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch {
      throw new Error('JSON 구문을 읽을 수 없습니다. 기존 템플릿은 유지됩니다.');
    }
    if (!data || data.version !== 1 || !Array.isArray(data.templates)) {
      throw new Error('JSON의 필수 항목(version, templates)이 잘못되었습니다. 기존 템플릿은 유지됩니다.');
    }
    if (!data.templates.length || data.templates.length > MAX_IMPORT_RECORDS) {
      throw new Error('1~1,000개 템플릿이 있는 JSON을 선택해 주세요.');
    }
    const incoming = new Map();
    for (const [index, row] of data.templates.entries()) {
      try {
        const header = validHeader(row);
        const design = await window.press.validateDesign(row.design);
        incoming.set(header.id, { ...header, design });
      } catch (error) {
        throw new Error((index + 1) + '번째 템플릿을 가져올 수 없습니다. ' + errorText(error) + ' 기존 템플릿은 유지됩니다.');
      }
    }
    // Validation and image decoding must finish before an IndexedDB write transaction starts.
    await transaction('readwrite', store => {
      for (const row of incoming.values()) store.put(row);
    });
    if (selectedId && incoming.has(selectedId)) {
      // The canvas still represents the pre-import draft. Require a deliberate reload to overwrite.
      selectedId = null;
      nameInput.value = '';
    }
    changed();
    await refresh();
    say('템플릿 ' + incoming.size + '개를 가져왔습니다. 목록에서 선택하면 편집기에 적용됩니다.');
  }

  if ('BroadcastChannel' in window) {
    try {
      channel = new BroadcastChannel('layerpress-template-changes');
      channel.onmessage = () => {
        if (!library.open) return;
        if (busy) refreshQueued = true;
        else void perform(refresh);
      };
    } catch {
      // Some local-file contexts only support IndexedDB. Opening the dialog refreshes its contents.
    }
  }

  document.getElementById('openLibrary').addEventListener('click', () => {
    if (!library.open) library.showModal();
    if (busy) refreshQueued = true;
    else void perform(refresh);
  });
  document.getElementById('closeLibrary').addEventListener('click', () => library.close());
  saveNew.addEventListener('click', () => void perform(() => save(false)));
  overwrite.addEventListener('click', () => void perform(() => save(true)));
  remove.addEventListener('click', () => void perform(deleteTemplate));
  exportButton.addEventListener('click', () => void perform(exportBackup));
  importInput.addEventListener('change', () => {
    const file = importInput.files[0];
    importInput.value = '';
    if (file) void perform(() => importBackup(file));
  });
  list.addEventListener('click', event => {
    const button = event.target.closest('button[data-load]');
    if (button && list.contains(button)) void perform(() => loadTemplate(button.dataset.load));
  });
  controls();
})();
