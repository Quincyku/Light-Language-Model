// Vocabulary constellation visualizer — canvas-based node map
const Visualizer = (() => {
  let canvas, ctx, nodes = [], diary = [];
  let width, height;
  let hoveredNode = null;

  const NODE_RADIUS = 28;
  const PADDING = 80;

  function init() {
    canvas = document.getElementById('visualizer-canvas');
    ctx = canvas.getContext('2d');

    canvas.addEventListener('mousemove', onMouseMove);
    canvas.addEventListener('click', onCanvasClick);

    document.getElementById('node-panel-close').addEventListener('click', () => {
      document.getElementById('node-panel').classList.add('hidden');
    });
  }

  async function render() {
    if (!canvas) init();

    try {
      const [vocabRes, diaryRes] = await Promise.all([
        fetch('/data/vocabulary.json'),
        fetch('/data/diary.json')
      ]);
      const vocabulary = await vocabRes.json();
      diary = await diaryRes.json();
      layoutNodes(vocabulary.entries || []);
      drawAll();
    } catch (err) {
      console.error('Visualizer failed to load data:', err);
    }
  }

  // Derive a stable canvas position from a vocabulary entry's label string.
  // This ensures positions never shift when new entries are added.
  function stablePos(label, cx, cy, maxRadius) {
    let h = 0;
    for (let i = 0; i < label.length; i++) {
      h = (Math.imul(31, h) + label.charCodeAt(i)) | 0;
    }
    // Use a large prime modulus to distribute across the spiral space
    const idx = Math.abs(h) % 997;
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const r = maxRadius * (0.15 + 0.85 * Math.sqrt((idx + 0.5) / 997));
    const angle = idx * goldenAngle;
    return { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) };
  }

  function layoutNodes(associations) {
    resize();
    nodes = [];

    if (associations.length === 0) {
      ctx.clearRect(0, 0, width, height);
      ctx.font = '14px -apple-system, sans-serif';
      ctx.fillStyle = 'rgba(240,240,240,0.2)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('No vocabulary yet — start a conversation in Chat or Training mode.', width / 2, height / 2);
      return;
    }

    const cx = width / 2;
    const cy = height / 2;
    const maxRadius = Math.min(width, height) / 2 - PADDING;

    associations.forEach(assoc => {
      const { x, y } = stablePos(assoc.label || assoc.id || '', cx, cy, maxRadius);
      nodes.push({ assoc, x, y });
    });
  }

  function resize() {
    const container = document.getElementById('visualizer-container');
    width = container.clientWidth;
    height = container.clientHeight;
    canvas.width = width;
    canvas.height = height;
  }

  function drawAll() {
    ctx.clearRect(0, 0, width, height);

    // Draw edges between nearby nodes
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const dist = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
        if (dist < 260) {
          const alpha = 1 - dist / 260;
          ctx.beginPath();
          ctx.moveTo(nodes[i].x, nodes[i].y);
          ctx.lineTo(nodes[j].x, nodes[j].y);
          ctx.strokeStyle = `rgba(0,0,0,${alpha * 0.06})`;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
    }

    nodes.forEach(node => drawNode(node, node === hoveredNode));
  }

  // Derive a vivid, consistent fallback color from a label string (HSL → RGB).
  // Used when an entry lacks light_parameters.color.
  function labelToColor(label) {
    let h = 0;
    for (let i = 0; i < label.length; i++) {
      h = (Math.imul(31, h) + label.charCodeAt(i)) | 0;
    }
    const hue = Math.abs(h) % 360;
    const s = 0.65, l = 0.58;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
    const m = l - c / 2;
    let r1, g1, b1;
    if      (hue < 60)  { r1 = c; g1 = x; b1 = 0; }
    else if (hue < 120) { r1 = x; g1 = c; b1 = 0; }
    else if (hue < 180) { r1 = 0; g1 = c; b1 = x; }
    else if (hue < 240) { r1 = 0; g1 = x; b1 = c; }
    else if (hue < 300) { r1 = x; g1 = 0; b1 = c; }
    else                { r1 = c; g1 = 0; b1 = x; }
    return {
      r: Math.round((r1 + m) * 255),
      g: Math.round((g1 + m) * 255),
      b: Math.round((b1 + m) * 255)
    };
  }

  function drawNode(node, hovered) {
    const { assoc, x, y } = node;
    const { r, g, b } = assoc.light_parameters?.color || assoc.color || labelToColor(assoc.label || '');
    const intensity = assoc.light_parameters?.intensity ?? assoc.intensity ?? 0.7;
    const exampleCount = (assoc.examples || []).length;

    // Node grows with number of examples (more history = bigger presence)
    const radius = NODE_RADIUS + Math.min(exampleCount * 3, 18) + (hovered ? 4 : 0);

    // Glow
    const glow = ctx.createRadialGradient(x, y, radius * 0.3, x, y, radius * 2.8);
    glow.addColorStop(0, `rgba(${r},${g},${b},${intensity * 0.25})`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.beginPath();
    ctx.arc(x, y, radius * 2.8, 0, Math.PI * 2);
    ctx.fillStyle = glow;
    ctx.fill();

    // Circle
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${r},${g},${b},${intensity})`;
    ctx.fill();
    ctx.strokeStyle = `rgba(${r},${g},${b},${intensity * 0.5})`;
    ctx.lineWidth = hovered ? 2.5 : 1.5;
    ctx.stroke();

    // Example count badge
    if (exampleCount > 0) {
      ctx.font = `500 10px -apple-system, sans-serif`;
      ctx.fillStyle = `rgba(255,255,255,0.7)`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(exampleCount, x, y);
    }

    // Label
    ctx.font = `${hovered ? 500 : 400} 12px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.fillStyle = 'rgba(240,240,240,0.7)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(assoc.label || assoc.id, x, y + radius + 8);
  }

  function nodeAt(mx, my) {
    return nodes.find(n => Math.hypot(n.x - mx, n.y - my) <= NODE_RADIUS + 8) || null;
  }

  function canvasCoords(event) {
    const rect = canvas.getBoundingClientRect();
    return { mx: event.clientX - rect.left, my: event.clientY - rect.top };
  }

  function onMouseMove(event) {
    const { mx, my } = canvasCoords(event);
    const hit = nodeAt(mx, my);
    if (hit !== hoveredNode) {
      hoveredNode = hit;
      canvas.style.cursor = hit ? 'pointer' : 'default';
      drawAll();
    }
  }

  function onCanvasClick(event) {
    const { mx, my } = canvasCoords(event);
    const hit = nodeAt(mx, my);
    if (hit) openPanel(hit.assoc);
  }

  function openPanel(assoc) {
    const panel = document.getElementById('node-panel');
    const content = document.getElementById('node-panel-content');
    const lp = assoc.light_parameters || {};
    const { r, g, b } = lp.color || assoc.color || labelToColor(assoc.label || '');
    const examples = assoc.examples || [];

    const comprehensionLabel = {
      'untested': 'Not yet tested with you',
      'resonated': 'You understood this',
      'uncertain': 'Unclear if you understood',
    };
    const comp = assoc.comprehension || 'untested';
    const compText = comprehensionLabel[comp] || comp;
    const compColor = comp === 'resonated' ? '#4a9' : comp.startsWith('unclear') ? '#c74' : '#777';

    const confidence = assoc.confidence != null
      ? `<div class="panel-meta-row">Confidence <span>${Math.round(assoc.confidence * 100)}%</span></div>`
      : '';
    const timesUsed = assoc.times_used != null
      ? `<div class="panel-meta-row">Used <span>${assoc.times_used}×</span></div>`
      : '';

    const examplesHtml = examples.length > 0
      ? `<div class="panel-examples">
          <div class="panel-diary-label">Things expressed with this light</div>
          <ul class="panel-example-list">
            ${examples.map(e => `<li>"${escapeHtml(e)}"</li>`).join('')}
          </ul>
        </div>`
      : `<div class="panel-examples">
          <div class="panel-diary-label">Things expressed with this light</div>
          <div class="panel-examples-empty">No examples yet — start a conversation.</div>
        </div>`;

    content.innerHTML = `
      <div class="panel-header">
        <div class="panel-swatch" style="background:rgb(${r},${g},${b})"></div>
        <div>
          <div class="panel-label">${assoc.label || assoc.id}</div>
          <div style="font-size:11px;color:${compColor};margin-top:3px">${compText}</div>
        </div>
      </div>
      <div class="panel-meta">
        <div class="panel-meta-row">Color <span>rgb(${r}, ${g}, ${b})</span></div>
        <div class="panel-meta-row">Tempo <span>${lp.tempo || assoc.tempo || '—'}</span></div>
        <div class="panel-meta-row">Rhythm <span>${lp.rhythm || assoc.rhythm || '—'}</span></div>
        <div class="panel-meta-row">Intensity <span>${lp.intensity ?? assoc.intensity ?? '—'}</span></div>
        ${confidence}
        ${timesUsed}
      </div>
      ${lp.transition ? `<div class="panel-notes">Transition: ${lp.transition}</div>` : ''}
      ${examplesHtml}
      <button class="panel-delete-btn" id="panel-delete-btn">Delete this vocabulary</button>
    `;

    const deleteBtn = document.getElementById('panel-delete-btn');
    if (deleteBtn) {
      deleteBtn.addEventListener('click', () => deleteEntry(assoc));
    }

    panel.classList.remove('hidden');
  }

  async function deleteEntry(assoc) {
    const name = assoc.label || assoc.id || 'this entry';
    if (!confirm(`Delete "${name}" from the vocabulary? This cannot be undone.`)) return;
    try {
      const res = await fetch('/data/vocabulary.json/entry', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: assoc.id, label: assoc.label })
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status} — ${text || res.statusText}`);
      }
      document.getElementById('node-panel').classList.add('hidden');
      await render();
    } catch (err) {
      console.error('Delete failed:', err);
      alert(`Could not delete this entry: ${err.message}\n(If the server was already running, restart it so the new DELETE route is registered.)`);
    }
  }

  function escapeHtml(str) {
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function formatDate(iso) {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleDateString('en-US', {
        month: 'long', day: 'numeric', year: 'numeric',
        hour: '2-digit', minute: '2-digit'
      });
    } catch { return iso; }
  }

  return { render };
})();
