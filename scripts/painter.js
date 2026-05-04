// Pattern Painter — click-to-paint a configuration on the simulated 3x3 shell
// and save it as a vocabulary entry. Reads the live shell.json so the grid
// always reflects the user's current shell definition.
const Painter = (() => {
  const PALETTE = [
    '#ff3a3a', '#ff7a3a', '#ffc23a', '#9aff3a',
    '#3affb5', '#3aaaff', '#7a3aff', '#ff3aef',
    '#ffffff', '#888888'
  ];

  let shellData = null;
  let activeColor = { r: 255, g: 122, b: 58 };
  let mode = 'paint'; // 'paint' | 'erase'
  let painted = new Map(); // index -> {r,g,b}
  let initialized = false;

  function init() {
    if (initialized) return;
    initialized = true;

    setupTabs();
    setupPalette();
    setupColorInput();
    setupModeButtons();
    setupActions();
    setupSaveSide();
  }

  // Called by app.js when training section becomes active. Re-fetches shell
  // each time so changes in Shell Design are reflected immediately.
  async function load() {
    init();
    try {
      const res = await fetch('/data/shell.json');
      shellData = await res.json();
    } catch (_) {
      shellData = null;
    }
    renderShell();
    updateSummary();
  }

  // ── Tabs ────────────────────────────────────────────────────────

  function setupTabs() {
    const tabs = document.querySelectorAll('#training-tabs .training-tab');
    const panels = document.querySelectorAll('.training-tab-panel');
    tabs.forEach(tab => {
      tab.addEventListener('click', () => {
        const which = tab.dataset.tab;
        tabs.forEach(t => t.classList.toggle('active', t === tab));
        panels.forEach(p => p.classList.toggle('active', p.dataset.panel === which));
        if (which === 'painter') load();
      });
    });
  }

  // ── Shell render ────────────────────────────────────────────────

  function renderShell() {
    const root = document.getElementById('painter-shell');
    if (!root) return;
    root.innerHTML = '';

    const modules = (shellData && shellData.modules) || defaultModules();
    // Place modules into a 3x3 visual grid. Row 1 (bottom) goes at the visual
    // bottom; row 3 (top) at the visual top. We render top → bottom in DOM.
    const byRow = { 3: [], 2: [], 1: [] };
    modules.forEach(m => { (byRow[m.row] || (byRow[m.row] = [])).push(m); });
    [3, 2, 1].forEach(rowNum => {
      const row = byRow[rowNum] || [];
      row.sort((a, b) => a.col - b.col);
      const rowEl = document.createElement('div');
      rowEl.className = 'painter-row';
      row.forEach(m => rowEl.appendChild(buildModule(m)));
      root.appendChild(rowEl);
    });

    paintAll();
  }

  function buildModule(m) {
    const block = document.createElement('div');
    block.className = 'painter-module';
    block.dataset.moduleId = m.id;

    const top = makeLed(m.top_led, 'top');
    const label = document.createElement('div');
    label.className = 'painter-module-label';
    label.textContent = `M${m.id}`;
    const bottom = makeLed(m.bottom_led, 'bottom');

    block.appendChild(top);
    block.appendChild(label);
    block.appendChild(bottom);
    return block;
  }

  function makeLed(index, slot) {
    const wrap = document.createElement('div');
    wrap.className = 'painter-led-wrap';

    const led = document.createElement('div');
    led.className = `painter-led painter-led-${slot}`;
    led.dataset.index = index;
    led.addEventListener('click', () => onLedClick(index, led));

    const num = document.createElement('span');
    num.className = 'painter-led-num';
    num.textContent = index;

    wrap.appendChild(led);
    wrap.appendChild(num);
    return wrap;
  }

  function onLedClick(index, ledEl) {
    if (mode === 'erase') {
      painted.delete(index);
    } else {
      painted.set(index, { ...activeColor });
    }
    paintAll();
    updateSummary();
  }

  function paintAll() {
    document.querySelectorAll('.painter-led').forEach(led => {
      const idx = parseInt(led.dataset.index);
      const c = painted.get(idx);
      if (c) {
        led.classList.add('on');
        led.style.background = `rgb(${c.r}, ${c.g}, ${c.b})`;
        const glow = `rgba(${c.r}, ${c.g}, ${c.b}, 0.85)`;
        led.style.boxShadow = `0 0 14px 4px ${glow}, 0 0 36px 12px rgba(${c.r}, ${c.g}, ${c.b}, 0.4)`;
      } else {
        led.classList.remove('on');
        led.style.background = '';
        led.style.boxShadow = '';
      }
    });
  }

  // ── Palette / color input ───────────────────────────────────────

  function setupPalette() {
    const root = document.getElementById('painter-palette');
    if (!root) return;
    root.innerHTML = '';
    PALETTE.forEach(hex => {
      const sw = document.createElement('button');
      sw.className = 'painter-swatch';
      sw.style.background = hex;
      sw.title = hex;
      sw.addEventListener('click', () => setActiveColor(hexToRgb(hex)));
      root.appendChild(sw);
    });
    setActiveColor(activeColor);
  }

  function setupColorInput() {
    const inp = document.getElementById('painter-color-input');
    if (!inp) return;
    inp.addEventListener('input', () => setActiveColor(hexToRgb(inp.value)));
  }

  function setActiveColor({ r, g, b }) {
    activeColor = { r, g, b };
    const sw = document.getElementById('painter-active-swatch');
    if (sw) sw.style.background = `rgb(${r},${g},${b})`;
    const inp = document.getElementById('painter-color-input');
    if (inp) inp.value = rgbToHex(r, g, b);
    const lbl = document.getElementById('painter-active-label');
    if (lbl) lbl.textContent = `rgb(${r}, ${g}, ${b})`;
  }

  // ── Mode + actions ──────────────────────────────────────────────

  function setupModeButtons() {
    document.querySelectorAll('#painter-brush-modes .painter-mode-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        mode = btn.dataset.mode;
        document.querySelectorAll('#painter-brush-modes .painter-mode-btn')
          .forEach(b => b.classList.toggle('active', b === btn));
      });
    });
  }

  function setupActions() {
    const clearBtn = document.getElementById('painter-clear-btn');
    if (clearBtn) clearBtn.addEventListener('click', () => {
      painted.clear();
      paintAll();
      updateSummary();
    });
    const fillBtn = document.getElementById('painter-fill-btn');
    if (fillBtn) fillBtn.addEventListener('click', () => {
      const indices = (shellData && shellData.visible_led_indices) || defaultVisibleIndices();
      indices.forEach(i => painted.set(i, { ...activeColor }));
      paintAll();
      updateSummary();
    });
  }

  // ── Summary ─────────────────────────────────────────────────────

  function updateSummary() {
    const countEl = document.getElementById('painter-summary-count');
    if (countEl) countEl.textContent = painted.size;
    const modEl = document.getElementById('painter-summary-modules');
    if (modEl) {
      const modules = (shellData && shellData.modules) || defaultModules();
      const touched = modules.filter(m => painted.has(m.bottom_led) || painted.has(m.top_led));
      modEl.textContent = touched.length === 0
        ? 'none'
        : touched.map(m => 'M' + m.id).join(', ');
    }
  }

  // ── Save ────────────────────────────────────────────────────────

  function setupSaveSide() {
    const saveBtn = document.getElementById('painter-save-btn');
    if (saveBtn) saveBtn.addEventListener('click', save);
    const previewBtn = document.getElementById('painter-preview-btn');
    if (previewBtn) previewBtn.addEventListener('click', preview);
  }

  function buildLightPattern() {
    const leds = Array.from(painted.entries()).map(([index, { r, g, b }]) => ({
      index, r, g, b, brightness: 1
    }));
    return { frames: [{ duration_ms: 2000, leds }] };
  }

  function dominantColor() {
    if (painted.size === 0) return { r: 150, g: 150, b: 150 };
    let r = 0, g = 0, b = 0;
    painted.forEach(c => { r += c.r; g += c.g; b += c.b; });
    const n = painted.size;
    return { r: Math.round(r / n), g: Math.round(g / n), b: Math.round(b / n) };
  }

  function preview() {
    if (painted.size === 0) {
      setStatus('Paint at least one LED first', true);
      return;
    }
    const pattern = buildLightPattern();
    if (typeof Serial !== 'undefined' && Serial.sendFrames) {
      Serial.sendFrames(pattern.frames);
      setStatus('Sent to lantern. Connect Arduino if it did not light up.');
    } else {
      setStatus('No serial connection available', true);
    }
  }

  async function save() {
    const labelInput = document.getElementById('painter-label-input');
    const meaningInput = document.getElementById('painter-meaning-input');
    const tempoSel = document.getElementById('painter-tempo-select');
    const rhythmSel = document.getElementById('painter-rhythm-select');
    const saveBtn = document.getElementById('painter-save-btn');

    const label = labelInput.value.trim();
    const meaning = meaningInput.value.trim();
    if (!label) { setStatus('Give it a label first', true); labelInput.focus(); return; }
    if (painted.size === 0) { setStatus('Paint at least one LED first', true); return; }

    const color = dominantColor();
    const paintedPattern = {};
    painted.forEach((c, idx) => { paintedPattern[idx] = c; });

    const draft = {
      label,
      light_parameters: {
        color,
        tempo: tempoSel.value,
        rhythm: rhythmSel.value,
        intensity: 1.0
      },
      times_used: 1,
      confidence: 0.5,
      comprehension: 'trained',
      examples: meaning ? [meaning] : [],
      painted_pattern: paintedPattern,
      source: 'painter'
    };

    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving…';
    try {
      await API.commitVocabDraft(draft);
      setStatus('Saved to vocabulary');
      saveBtn.textContent = 'Saved';
      setTimeout(() => {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save to vocabulary';
        // Reset for next pattern
        labelInput.value = '';
        meaningInput.value = '';
        painted.clear();
        paintAll();
        updateSummary();
        setStatus('');
      }, 1500);
    } catch (err) {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save to vocabulary';
      setStatus('Save failed: ' + (err.message || err), true);
    }
  }

  function setStatus(text, isError) {
    const el = document.getElementById('painter-status');
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('is-error', !!isError);
  }

  // ── Helpers ─────────────────────────────────────────────────────

  function hexToRgb(hex) {
    const h = hex.replace('#', '');
    const v = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
    return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
  }
  function rgbToHex(r, g, b) {
    const to = n => n.toString(16).padStart(2, '0');
    return '#' + to(r) + to(g) + to(b);
  }

  function defaultModules() {
    return [
      { id: 1, row: 1, col: 1, bottom_led: 2,  top_led: 10 },
      { id: 2, row: 1, col: 2, bottom_led: 3,  top_led: 9  },
      { id: 3, row: 1, col: 3, bottom_led: 4,  top_led: 8  },
      { id: 4, row: 2, col: 1, bottom_led: 12, top_led: 20 },
      { id: 5, row: 2, col: 2, bottom_led: 13, top_led: 19 },
      { id: 6, row: 2, col: 3, bottom_led: 14, top_led: 18 },
      { id: 7, row: 3, col: 1, bottom_led: 22, top_led: 30 },
      { id: 8, row: 3, col: 2, bottom_led: 23, top_led: 29 },
      { id: 9, row: 3, col: 3, bottom_led: 24, top_led: 28 }
    ];
  }
  function defaultVisibleIndices() {
    return [2,3,4,8,9,10,12,13,14,18,19,20,22,23,24,28,29,30];
  }

  return { init, load };
})();
