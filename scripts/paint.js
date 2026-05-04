// LED Paint section — ported from /paint.html into the main app.
// Shares the global Serial connection (managed by scripts/serial.js) instead
// of opening its own Web Serial port, so painting and the rest of the app
// can take turns driving the strip without fighting for the port.
const LedPaint = (() => {
  const ARRANGEMENTS_KEY = 'lantern.arrangements';
  const CALIBRATION_KEY = 'lantern.calibration';
  // Mirror of firmware boot defaults — keeps the UI sliders consistent with
  // what the strip is actually using before the first push.
  const DEFAULT_CALIBRATION = { order: 3, gainR: 100, gainG: 100, gainB: 80 };

  let numLeds = 60;
  let stripState = newStripState(numLeds);
  let selected = new Set();
  let isMouseDown = false;
  let dragAdditive = true;
  let lastClickedIndex = -1;
  // Suppress live-edits during programmatic picker updates (selection-load
  // shouldn't echo the picker value back onto the LED).
  let suppressLiveEdit = false;
  let calibration = loadCalibration();
  let initialized = false;
  let active = false;

  function $(id) { return document.getElementById(id); }

  function newStripState(n) {
    return new Array(n).fill(null).map(() => ({ r: 0, g: 0, b: 0, lit: false }));
  }

  function hexToRgb(hex) {
    const m = hex.replace('#', '');
    return {
      r: parseInt(m.slice(0, 2), 16),
      g: parseInt(m.slice(2, 4), 16),
      b: parseInt(m.slice(4, 6), 16),
    };
  }
  function rgbToHex(r, g, b) {
    const h = (n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
    return `#${h(r)}${h(g)}${h(b)}`;
  }
  function brushRgb() {
    const { r, g, b } = hexToRgb($('paint-color').value);
    const a = parseInt($('paint-brightness').value, 10) / 100;
    return { r: Math.round(r * a), g: Math.round(g * a), b: Math.round(b * a) };
  }
  function inferBrightness(r, g, b) { return Math.max(r, g, b) / 255; }

  function updateBrushUI() {
    const hex = $('paint-color').value;
    const a = parseInt($('paint-brightness').value, 10) / 100;
    const { r, g, b } = hexToRgb(hex);
    $('paint-swatch').style.background = `rgba(${r}, ${g}, ${b}, ${a})`;
    $('paint-rgb').textContent = `rgb(${Math.round(r*a)}, ${Math.round(g*a)}, ${Math.round(b*a)})`;
    $('paint-brightness-label').textContent = `${Math.round(a * 100)}%`;
  }

  function updateLitCount() {
    const n = stripState.filter(s => s.lit).length;
    $('paint-lit-count').textContent = `${n} lit / ${numLeds}`;
    $('paint-sel-count').textContent = `${selected.size} selected`;
  }

  function syncPickerToSelection() {
    if (selected.size === 0) return;
    const i = selected.values().next().value;
    const s = stripState[i];
    if (!s.lit) return;
    const a = inferBrightness(s.r, s.g, s.b);
    const r = a > 0 ? Math.round(s.r / a) : 0;
    const g = a > 0 ? Math.round(s.g / a) : 0;
    const b = a > 0 ? Math.round(s.b / a) : 0;
    suppressLiveEdit = true;
    $('paint-color').value = rgbToHex(r, g, b);
    $('paint-brightness').value = String(Math.round(a * 100));
    updateBrushUI();
    suppressLiveEdit = false;
  }

  function refreshSelectionOutline() {
    const grid = $('paint-grid');
    for (let i = 0; i < numLeds; i++) {
      const cell = grid.children[i];
      if (!cell) continue;
      cell.classList.toggle('selected', selected.has(i));
    }
    updateLitCount();
  }

  function buildGrid() {
    const grid = $('paint-grid');
    grid.innerHTML = '';
    const cols = numLeds <= 30 ? Math.min(numLeds, 10) : numLeds <= 60 ? 12 : 15;
    grid.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
    for (let i = 0; i < numLeds; i++) {
      const cell = document.createElement('div');
      cell.className = 'paint-cell';
      cell.dataset.index = i;
      cell.textContent = i;
      grid.appendChild(cell);
    }
    refreshAllCells();
  }

  function refreshCell(i) {
    const cell = $('paint-grid').children[i];
    if (!cell) return;
    const s = stripState[i];
    if (s.lit) {
      cell.classList.add('lit');
      cell.style.background = `rgb(${s.r}, ${s.g}, ${s.b})`;
      cell.style.boxShadow = `0 0 12px 2px rgba(${s.r}, ${s.g}, ${s.b}, 0.55)`;
    } else {
      cell.classList.remove('lit');
      cell.style.background = '';
      cell.style.boxShadow = '';
    }
  }

  function refreshAllCells() {
    for (let i = 0; i < numLeds; i++) refreshCell(i);
    updateLitCount();
  }

  // --- hardware bridge — every write goes through Serial.* ---
  async function pushPixel(i, r, g, b) {
    if (!Serial.isConnected()) return;
    await Serial.writeLed(i, r, g, b);
  }
  async function pushShow() { if (Serial.isConnected()) await Serial.writeShow(); }
  async function pushClear() { if (Serial.isConnected()) await Serial.writeClear(); }

  async function applyBrushToSelection() {
    if (selected.size === 0) return;
    const { r, g, b } = brushRgb();
    const lit = !(r === 0 && g === 0 && b === 0);
    for (const i of selected) {
      stripState[i] = { r, g, b, lit };
      refreshCell(i);
      await pushPixel(i, r, g, b);
    }
    await pushShow();
    updateLitCount();
  }

  async function turnOffSelection() {
    if (selected.size === 0) return;
    for (const i of selected) {
      stripState[i] = { r: 0, g: 0, b: 0, lit: false };
      refreshCell(i);
      await pushPixel(i, 0, 0, 0);
    }
    await pushShow();
    // Re-send to overwrite any frame corrupted by data-line noise.
    for (const i of selected) await pushPixel(i, 0, 0, 0);
    await pushShow();
    updateLitCount();
  }

  async function fillAll() {
    const { r, g, b } = brushRgb();
    const lit = !(r === 0 && g === 0 && b === 0);
    await pushClear();
    for (let i = 0; i < numLeds; i++) {
      stripState[i] = { r, g, b, lit };
      await pushPixel(i, r, g, b);
    }
    await pushShow();
    refreshAllCells();
  }

  async function clearAll() {
    // Belt-and-suspenders shutoff (mirrors paint.html). CLEAR alone sometimes
    // leaves stragglers on a noisy data line, so also write 0,0,0 explicitly
    // and double-SHOW.
    await pushClear();
    for (let i = 0; i < numLeds; i++) await pushPixel(i, 0, 0, 0);
    await pushShow();
    await pushClear();
    await pushShow();
    for (let i = 0; i < numLeds; i++) stripState[i] = { r: 0, g: 0, b: 0, lit: false };
    refreshAllCells();
  }

  async function fillTest(r, g, b) {
    await pushClear();
    for (let i = 0; i < numLeds; i++) {
      stripState[i] = { r, g, b, lit: !(r === 0 && g === 0 && b === 0) };
      await pushPixel(i, r, g, b);
    }
    await pushShow();
    refreshAllCells();
  }

  // --- calibration ---
  function loadCalibration() {
    try {
      const raw = localStorage.getItem(CALIBRATION_KEY);
      if (!raw) return { ...DEFAULT_CALIBRATION };
      return { ...DEFAULT_CALIBRATION, ...JSON.parse(raw) };
    } catch { return { ...DEFAULT_CALIBRATION }; }
  }
  function saveCalibrationLocal() {
    localStorage.setItem(CALIBRATION_KEY, JSON.stringify(calibration));
  }
  function pushCalibrationToStrip() {
    if (!Serial.isConnected()) return;
    Serial.writeRaw(`ORDER${calibration.order}`);
    Serial.writeRaw(`CAL${calibration.gainR},${calibration.gainG},${calibration.gainB}`);
  }
  function applyCalibrationUI() {
    $('paint-order').value = String(calibration.order);
    $('paint-gain-r').value = String(calibration.gainR);
    $('paint-gain-g').value = String(calibration.gainG);
    $('paint-gain-b').value = String(calibration.gainB);
    $('paint-gain-r-label').textContent = `${calibration.gainR}%`;
    $('paint-gain-g-label').textContent = `${calibration.gainG}%`;
    $('paint-gain-b-label').textContent = `${calibration.gainB}%`;
  }
  function onCalibrationChanged() {
    calibration.order = parseInt($('paint-order').value, 10) || 0;
    calibration.gainR = parseInt($('paint-gain-r').value, 10);
    calibration.gainG = parseInt($('paint-gain-g').value, 10);
    calibration.gainB = parseInt($('paint-gain-b').value, 10);
    $('paint-gain-r-label').textContent = `${calibration.gainR}%`;
    $('paint-gain-g-label').textContent = `${calibration.gainG}%`;
    $('paint-gain-b-label').textContent = `${calibration.gainB}%`;
    saveCalibrationLocal();
    pushCalibrationToStrip();
  }

  // --- arrangements ---
  function loadArrangements() {
    try {
      const raw = localStorage.getItem(ARRANGEMENTS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  }
  function saveArrangements(arr) {
    localStorage.setItem(ARRANGEMENTS_KEY, JSON.stringify(arr));
  }
  function snapshotState() {
    return {
      numLeds,
      pixels: stripState
        .map((s, i) => s.lit ? { i, r: s.r, g: s.g, b: s.b } : null)
        .filter(Boolean),
    };
  }
  async function applyArrangement(arr) {
    if (Number.isInteger(arr.numLeds) && arr.numLeds !== numLeds) {
      numLeds = arr.numLeds;
      $('paint-led-count').value = String(numLeds);
      stripState = newStripState(numLeds);
      selected.clear();
      buildGrid();
    } else {
      for (let i = 0; i < numLeds; i++) stripState[i] = { r: 0, g: 0, b: 0, lit: false };
    }
    for (const p of arr.pixels || []) {
      if (!Number.isInteger(p.i) || p.i < 0 || p.i >= numLeds) continue;
      stripState[p.i] = { r: p.r|0, g: p.g|0, b: p.b|0, lit: true };
    }
    refreshAllCells();
    if (Serial.isConnected()) {
      await pushClear();
      for (const p of arr.pixels || []) {
        if (!Number.isInteger(p.i) || p.i < 0 || p.i >= numLeds) continue;
        await pushPixel(p.i, p.r|0, p.g|0, p.b|0);
      }
      await pushShow();
    }
  }
  function fmtDate(iso) {
    try {
      const d = new Date(iso);
      return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch { return iso; }
  }
  function renderSavedList() {
    const list = $('paint-saved-list');
    const arrangements = loadArrangements();
    list.innerHTML = '';
    if (arrangements.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'paint-empty';
      empty.textContent = 'No saved arrangements yet. Paint something, name it, then click Save current.';
      list.appendChild(empty);
      return;
    }
    arrangements.forEach((a, idx) => {
      const row = document.createElement('div');
      row.className = 'paint-saved-item';
      const litCount = (a.pixels || []).length;
      row.innerHTML = `
        <span class="paint-saved-name"></span>
        <span class="paint-saved-meta"></span>
        <span style="flex:1"></span>
        <button class="paint-btn" data-act="load">Load</button>
        <button class="paint-btn danger" data-act="delete">Delete</button>
      `;
      row.querySelector('.paint-saved-name').textContent = a.name || '(unnamed)';
      row.querySelector('.paint-saved-meta').textContent = `${litCount} lit · ${a.numLeds} LEDs · ${fmtDate(a.savedAt)}`;
      row.querySelector('[data-act="load"]').addEventListener('click', async () => {
        await applyArrangement(a);
        $('paint-last-click').textContent = `Loaded "${a.name}".`;
      });
      row.querySelector('[data-act="delete"]').addEventListener('click', () => {
        if (!confirm(`Delete "${a.name}"?`)) return;
        const next = loadArrangements();
        next.splice(idx, 1);
        saveArrangements(next);
        renderSavedList();
      });
      list.appendChild(row);
    });
  }

  function init() {
    if (initialized) return;
    initialized = true;

    function onBrushEdited() {
      updateBrushUI();
      if (suppressLiveEdit) return;
      applyBrushToSelection();
    }
    $('paint-color').addEventListener('input', onBrushEdited);
    $('paint-brightness').addEventListener('input', onBrushEdited);

    $('paint-rebuild').addEventListener('click', () => {
      const n = parseInt($('paint-led-count').value, 10);
      if (!Number.isInteger(n) || n < 1 || n > 300) return;
      numLeds = n;
      stripState = newStripState(numLeds);
      selected.clear();
      buildGrid();
    });

    $('paint-light-selected').addEventListener('click', applyBrushToSelection);
    $('paint-off-selected').addEventListener('click', turnOffSelection);
    $('paint-deselect').addEventListener('click', () => {
      selected.clear();
      refreshSelectionOutline();
    });
    $('paint-fill-all').addEventListener('click', fillAll);
    $('paint-clear-all').addEventListener('click', clearAll);

    $('paint-export-state').addEventListener('click', async () => {
      const json = JSON.stringify(snapshotState().pixels.map(({ i, r, g, b }) => ({ index: i, r, g, b })));
      try {
        await navigator.clipboard.writeText(json);
        $('paint-last-click').textContent = `Copied ${snapshotState().pixels.length} pixels.`;
      } catch { prompt('Copy this:', json); }
    });

    const grid = $('paint-grid');
    grid.addEventListener('mousedown', (e) => {
      const cell = e.target.closest('.paint-cell');
      if (!cell) return;
      isMouseDown = true;
      const i = Number(cell.dataset.index);

      if (e.shiftKey && lastClickedIndex >= 0) {
        const lo = Math.min(lastClickedIndex, i);
        const hi = Math.max(lastClickedIndex, i);
        for (let k = lo; k <= hi; k++) selected.add(k);
        $('paint-last-click').textContent = `Selected ${lo}–${hi}.`;
        dragAdditive = true;
      } else if (e.metaKey || e.ctrlKey) {
        if (selected.has(i)) selected.delete(i); else selected.add(i);
        dragAdditive = !selected.has(i) ? false : true;
        $('paint-last-click').textContent = `LED ${i} ${selected.has(i) ? 'added to' : 'removed from'} selection.`;
      } else {
        selected.clear();
        selected.add(i);
        dragAdditive = true;
        $('paint-last-click').textContent = `Selected LED ${i}.`;
      }
      lastClickedIndex = i;
      refreshSelectionOutline();
      syncPickerToSelection();
    });
    grid.addEventListener('mouseover', (e) => {
      if (!isMouseDown) return;
      const cell = e.target.closest('.paint-cell');
      if (!cell) return;
      const i = Number(cell.dataset.index);
      if (dragAdditive) selected.add(i); else selected.delete(i);
      refreshSelectionOutline();
    });
    document.addEventListener('mouseup', () => { isMouseDown = false; });

    // Click outside the grid (but inside the paint section) to deselect
    $('section-paint').addEventListener('mousedown', (e) => {
      if (!grid.contains(e.target) && !e.target.closest('button, input, select, textarea, .paint-controls, .paint-saved-item')) {
        selected.clear();
        refreshSelectionOutline();
      }
    });

    // Calibration
    $('paint-order').addEventListener('change', onCalibrationChanged);
    $('paint-gain-r').addEventListener('input', onCalibrationChanged);
    $('paint-gain-g').addEventListener('input', onCalibrationChanged);
    $('paint-gain-b').addEventListener('input', onCalibrationChanged);
    $('paint-test-red').addEventListener('click', () => fillTest(120, 0, 0));
    $('paint-test-green').addEventListener('click', () => fillTest(0, 120, 0));
    $('paint-test-blue').addEventListener('click', () => fillTest(0, 0, 120));
    $('paint-test-white').addEventListener('click', () => fillTest(120, 120, 120));
    $('paint-reset-cal').addEventListener('click', () => {
      calibration = { ...DEFAULT_CALIBRATION };
      applyCalibrationUI();
      saveCalibrationLocal();
      pushCalibrationToStrip();
    });

    // Saved arrangements
    $('paint-save').addEventListener('click', () => {
      const nameInput = $('paint-save-name');
      const name = (nameInput.value || '').trim() || `arrangement ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
      const snap = snapshotState();
      if (snap.pixels.length === 0 && !confirm('No LEDs are lit. Save an empty arrangement anyway?')) return;
      const arrangements = loadArrangements();
      const existingIdx = arrangements.findIndex(a => a.name === name);
      const entry = { name, savedAt: new Date().toISOString(), ...snap };
      if (existingIdx >= 0) arrangements[existingIdx] = entry;
      else arrangements.unshift(entry);
      saveArrangements(arrangements);
      nameInput.value = '';
      renderSavedList();
      $('paint-last-click').textContent = `Saved "${name}" (${snap.pixels.length} lit).`;
    });
    $('paint-download').addEventListener('click', () => {
      const name = ($('paint-save-name').value || '').trim() || 'arrangement';
      const snap = snapshotState();
      const payload = { name, savedAt: new Date().toISOString(), ...snap };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${name.replace(/[^a-z0-9_-]+/gi, '_')}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
    });
    $('paint-load-file').addEventListener('click', () => $('paint-file-input').click());
    $('paint-file-input').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const data = JSON.parse(text);
        await applyArrangement(data);
        $('paint-last-click').textContent = `Loaded ${file.name}.`;
      } catch (err) {
        alert('Could not load file: ' + err.message);
      }
      e.target.value = '';
    });

    buildGrid();
    updateBrushUI();
    updateLitCount();
    applyCalibrationUI();
    renderSavedList();
  }

  // Called by App.showSection when entering this tab. Pauses the breathing
  // animation so it doesn't fight live paint, and pushes calibration so the
  // strip matches the UI state immediately.
  function activate() {
    active = true;
    Serial.pauseBreathing();
    Serial.refreshDeadLeds();
    pushCalibrationToStrip();
    // Re-render saved list in case another tab/window mutated it.
    renderSavedList();
  }

  function deactivate() {
    active = false;
    // Resume the idle breath so the lantern doesn't sit on a stale paint.
    Serial.resumeBreathing();
  }

  return { init, activate, deactivate };
})();
