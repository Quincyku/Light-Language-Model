// Shell Design — LED zone mapper and shell description editor
const ShellDesign = (() => {
  const LED_COUNT = 15;
  const ZONE_COLORS = [
    '#4a9eff', '#ff7a4a', '#4aff9e', '#ff4a9e',
    '#ffe04a', '#9e4aff', '#4afff0', '#ff4a4a'
  ];

  let shellData = { version: 1, saved_at: '', description: '', zones: [], history: [] };
  let selectedIndices = new Set();
  let isDragging = false;
  let dragStart = null;

  function init() {
    buildLedColumn();
    document.getElementById('zone-save-btn').addEventListener('click', saveZone);
    document.getElementById('zone-cancel-btn').addEventListener('click', clearSelection);
    document.getElementById('shell-save-btn').addEventListener('click', saveShell);
  }

  async function load() {
    try {
      const res = await fetch('/data/shell.json');
      shellData = await res.json();
    } catch (_) {
      shellData = { version: 1, saved_at: '', description: '', zones: [], history: [] };
    }
    document.getElementById('shell-description').value = shellData.description || '';
    renderZoneList();
    renderHistory();
    renderActiveIndicator();
    colorLedColumn();
  }

  // ── LED Column ──────────────────────────────────────────────

  function buildLedColumn() {
    const col = document.getElementById('led-column');
    col.innerHTML = '';
    // Render 14 → 0 top to bottom
    for (let i = LED_COUNT - 1; i >= 0; i--) {
      const wrap = document.createElement('div');
      wrap.className = 'led-col-item';
      wrap.dataset.index = i;

      const dot = document.createElement('div');
      dot.className = 'led-col-dot';

      const label = document.createElement('span');
      label.className = 'led-col-label';
      label.textContent = i;

      wrap.appendChild(dot);
      wrap.appendChild(label);
      col.appendChild(wrap);

      wrap.addEventListener('mousedown', (e) => { e.preventDefault(); startDrag(i); });
      wrap.addEventListener('mouseover', () => { if (isDragging) extendDrag(i); });
    }

    document.addEventListener('mouseup', endDrag);
  }

  function startDrag(index) {
    isDragging = true;
    dragStart = index;
    selectedIndices = new Set([index]);
    updateSelectionVisuals();
  }

  function extendDrag(index) {
    const lo = Math.min(dragStart, index);
    const hi = Math.max(dragStart, index);
    selectedIndices = new Set();
    for (let i = lo; i <= hi; i++) selectedIndices.add(i);
    updateSelectionVisuals();
  }

  function endDrag() {
    if (!isDragging) return;
    isDragging = false;
    if (selectedIndices.size > 0) showZoneForm();
  }

  function updateSelectionVisuals() {
    document.querySelectorAll('.led-col-item').forEach(item => {
      const idx = parseInt(item.dataset.index);
      item.classList.toggle('selected', selectedIndices.has(idx));
    });
  }

  function colorLedColumn() {
    // Reset all
    document.querySelectorAll('.led-col-dot').forEach(dot => {
      dot.style.background = '';
      dot.removeAttribute('title');
    });
    shellData.zones.forEach((zone, zi) => {
      const color = ZONE_COLORS[zi % ZONE_COLORS.length];
      (zone.led_indices || []).forEach(idx => {
        const item = document.querySelector(`.led-col-item[data-index="${idx}"]`);
        if (!item) return;
        const dot = item.querySelector('.led-col-dot');
        dot.style.background = color;
        dot.title = zone.label;
      });
    });
  }

  // ── Zone Form ───────────────────────────────────────────────

  function showZoneForm() {
    document.getElementById('zone-form').classList.remove('hidden');
    document.getElementById('zone-label-input').focus();
  }

  function hideZoneForm() {
    document.getElementById('zone-form').classList.add('hidden');
    document.getElementById('zone-label-input').value = '';
    document.getElementById('zone-note-input').value = '';
  }

  function clearSelection() {
    selectedIndices = new Set();
    updateSelectionVisuals();
    hideZoneForm();
  }

  function saveZone() {
    const label = document.getElementById('zone-label-input').value.trim();
    const note = document.getElementById('zone-note-input').value.trim();
    if (!label) { document.getElementById('zone-label-input').focus(); return; }
    shellData.zones.push({ label, note, led_indices: Array.from(selectedIndices).sort((a, b) => a - b) });
    clearSelection();
    renderZoneList();
    colorLedColumn();
  }

  function renderZoneList() {
    const list = document.getElementById('zone-list');
    if (!shellData.zones.length) { list.innerHTML = ''; return; }
    list.innerHTML = shellData.zones.map((z, i) => {
      const color = ZONE_COLORS[i % ZONE_COLORS.length];
      const indices = z.led_indices.join(', ');
      return `<div class="zone-list-item">
        <div class="zone-list-swatch" style="background:${color}"></div>
        <div class="zone-list-body">
          <div class="zone-list-label">${escHtml(z.label)}</div>
          <div class="zone-list-note">${escHtml(z.note)}</div>
          <div class="zone-list-leds">LEDs ${indices}</div>
        </div>
        <button class="zone-delete-btn" data-index="${i}">&times;</button>
      </div>`;
    }).join('');

    list.querySelectorAll('.zone-delete-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        shellData.zones.splice(parseInt(btn.dataset.index), 1);
        renderZoneList();
        colorLedColumn();
      });
    });
  }

  // ── Save Shell ──────────────────────────────────────────────

  async function saveShell() {
    const desc = document.getElementById('shell-description').value.trim();
    const btn = document.getElementById('shell-save-btn');
    btn.disabled = true;
    btn.textContent = 'Saving…';

    // Do not send history — the server reads the current file and manages
    // the history array entirely, prepending the old version before overwriting.
    const payload = {
      version: shellData.version || 1,
      description: desc,
      zones: shellData.zones
    };

    try {
      const res = await fetch('/data/shell.json', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.ok) {
        await load();
        btn.textContent = 'Active';
        setTimeout(() => { btn.disabled = false; btn.textContent = 'Save shell'; }, 1800);
      }
    } catch (err) {
      btn.disabled = false;
      btn.textContent = 'Save shell';
      console.error('Shell save failed:', err);
    }
  }

  // ── Active version indicator ────────────────────────────────

  function renderActiveIndicator() {
    const el = document.getElementById('shell-active-indicator');
    if (!el) return;
    if (shellData.saved_at) {
      el.textContent = `Active since ${formatDate(shellData.saved_at)}`;
      el.classList.add('has-date');
    } else {
      el.textContent = 'Unsaved — click Save shell to activate';
      el.classList.remove('has-date');
    }
  }

  // ── History ─────────────────────────────────────────────────

  function renderHistory() {
    const list = document.getElementById('shell-history-list');
    const history = shellData.history || [];

    function entryHtml(entry, i, isActive) {
      const firstLine = (entry.description || '').split('\n')[0].slice(0, 80) || '(no description)';
      const date = isActive
        ? (shellData.saved_at ? `Saved ${formatDate(shellData.saved_at)}` : 'Not yet saved')
        : formatDate(entry.archived_at);
      const zonesHtml = (entry.zones || []).map(z =>
        `<div class="shell-history-zone">
          <strong>${escHtml(z.label)}</strong>${z.note ? ` — ${escHtml(z.note)}` : ''}
          <span class="shell-history-leds">LEDs ${(z.led_indices || []).join(', ')}</span>
        </div>`
      ).join('');

      const actions = isActive
        ? `<span class="shell-active-badge">Active</span>`
        : `<div class="shell-history-actions">
            <button class="shell-hist-btn restore-btn" data-index="${i}" title="Make this the active shell">Use</button>
            <button class="shell-hist-btn delete-btn" data-index="${i}" title="Delete this version">&times;</button>
          </div>`;

      return `<details class="shell-history-entry ${isActive ? 'is-active' : ''}" ${isActive ? 'open' : ''}>
        <summary>
          <div class="shell-history-summary-top">
            <span class="shell-history-date">${date}</span>
            ${actions}
          </div>
          <span class="shell-history-preview">${escHtml(firstLine)}</span>
        </summary>
        <div class="shell-history-body">
          <p>${escHtml(entry.description || '—')}</p>
          ${zonesHtml}
        </div>
      </details>`;
    }

    // Always show current active shell as first entry
    const activeEntry = { description: shellData.description, zones: shellData.zones };
    let html = entryHtml(activeEntry, -1, true);

    if (history.length) {
      html += history.map((entry, i) => entryHtml(entry, i, false)).join('');
    }

    list.innerHTML = html;

    list.querySelectorAll('.restore-btn').forEach(btn => {
      btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); restoreEntry(parseInt(btn.dataset.index)); });
    });
    list.querySelectorAll('.delete-btn').forEach(btn => {
      btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); deleteEntry(parseInt(btn.dataset.index)); });
    });
  }

  async function restoreEntry(index) {
    const entry = (shellData.history || [])[index];
    if (!entry) return;
    // Load the historical description and zones into the editor
    document.getElementById('shell-description').value = entry.description || '';
    shellData.zones = entry.zones ? entry.zones.map(z => ({ ...z })) : [];
    renderZoneList();
    colorLedColumn();
    // Immediately save — this archives the current active shell and
    // makes the selected version active right away
    await saveShell();
  }

  async function deleteEntry(index) {
    if (!confirm('Delete this version from history?')) return;
    shellData.history.splice(index, 1);
    // Write the updated history back without archiving current
    await writeShellDirect({
      version: shellData.version || 1,
      saved_at: shellData.saved_at,
      description: shellData.description,
      zones: shellData.zones,
      history: shellData.history
    });
    renderHistory();
  }

  // Write shell.json directly (bypass server archiving) by sending full payload
  // including history. Server archives only when history is absent from payload.
  async function writeShellDirect(payload) {
    try {
      await fetch('/data/shell.json', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    } catch (err) {
      console.error('Shell write failed:', err);
    }
  }

  function formatDate(iso) {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleDateString('en-US', {
        month: 'short', day: 'numeric', year: 'numeric',
        hour: '2-digit', minute: '2-digit'
      });
    } catch { return iso; }
  }

  function escHtml(str) {
    return (str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  return { init, load };
})();
