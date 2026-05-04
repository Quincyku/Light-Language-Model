// Web Serial API — Arduino communication
const Serial = (() => {
  let port = null;
  let writer = null;
  let sendHandle = null;
  let breathInterval = null;
  const BREATH_PERIOD = 3000;
  const NUM_LEDS = 60;
  // Only the LEDs physically mounted in the 3x3 module shell — every other
  // index on the strip is hidden in connecting wire and should never be lit
  // during the idle breath. Mirror of shell.json#visible_led_indices.
  const VISIBLE_LEDS = [2, 3, 4, 8, 9, 10, 12, 13, 14, 18, 19, 20, 22, 23, 24, 28, 29, 30];
  const encoder = new TextEncoder();

  // Dead-LED suppression: indices marked bad in /diagnose.html are forced to
  // (0,0,0) on every write so a stuck-bright pixel can't override black.
  // Reloaded fresh from localStorage each frame burst — cheap, and keeps the
  // strip in sync with the diagnostic tool without a page refresh.
  const DEAD_LEDS_KEY = 'lantern.deadLeds';
  function loadDeadLeds() {
    try {
      const raw = localStorage.getItem(DEAD_LEDS_KEY);
      if (!raw) return new Set();
      const arr = JSON.parse(raw);
      return new Set(Array.isArray(arr) ? arr.filter(n => Number.isInteger(n)) : []);
    } catch { return new Set(); }
  }
  let deadLeds = loadDeadLeds();

  function isSupported() {
    return 'serial' in navigator;
  }

  function updateUI(connected) {
    const statusEl = document.getElementById('serial-status');
    const labelEl  = document.getElementById('serial-label');
    if (statusEl) {
      statusEl.textContent = connected ? 'Connected' : 'Disconnected';
      statusEl.className = `serial-status ${connected ? 'connected' : 'disconnected'}`;
    }
    if (labelEl) {
      labelEl.textContent = connected ? 'Disconnect' : 'Connect Arduino';
    }
  }

  // Start a breathing pulse across the whole strip (idle/ready state).
  // The strip "breathes" as a vertical wave by SHIFTING COLOR rather than
  // brightness: each column (left / center / right) crossfades smoothly
  // between blue and green as a unit — all 6 LEDs in a column share one
  // color — and the columns are phase-offset so the wave visibly travels
  // across the lantern from one side to the other. Overall brightness
  // stays roughly constant, so no column ever appears off.
  // Columns mirror shell.json zones: bottom + top LEDs of each vertical stack.
  const COLUMNS = [
    [2, 10, 12, 20, 22, 30], // left column   (modules 1, 4, 7)
    [3,  9, 13, 19, 23, 29], // center column (modules 2, 5, 8)
    [4,  8, 14, 18, 24, 28]  // right column  (modules 3, 6, 9)
  ];
  function startBreathing() {
    stopBreathing();
    deadLeds = loadDeadLeds();
    const readyLed = document.getElementById('serial-ready-led');
    if (readyLed) readyLed.className = 'serial-ready-led breathing';
    if (!writer) return;

    // Gamma correction keeps the crossfade visually smooth — applied per
    // channel so the blue↔green transition doesn't dip in perceived
    // brightness through the midpoint.
    const GAMMA = 2.4;
    // Overall idle dimness — scales the final linear color before gamma.
    const IDLE_BRIGHTNESS = 0.45;
    // Endpoints of the color crossfade, in linear 0–1 RGB.
    const COLOR_A = [0.45, 1.00, 0.55]; // light green
    const COLOR_B = [1.00, 0.60, 0.25]; // light orange
    // Wave timing.
    const PERIOD     = 1600;    // ms per full blue→green→blue cycle (fast, motion-wave feel)
    const COLUMN_LAG = 1 / 3;   // fraction of a cycle each column lags

    // Set of visible indices for fast lookup when blacking out wire LEDs.
    const visibleSet = new Set(VISIBLE_LEDS);

    writeClear().then(() => writeShow()).then(() => {
      const start = Date.now();
      let busy = false;
      breathInterval = setInterval(async () => {
        if (!writer) { stopBreathing(); return; }
        if (busy) return;
        busy = true;
        const elapsed = Date.now() - start;
        try {
          // Force every non-visible index to black so a stuck-bright pixel on
          // the wire portion of the strip can't override the idle-off state.
          for (let i = 0; i < NUM_LEDS; i++) {
            if (!visibleSet.has(i)) {
              await writeLed(i, 0, 0, 0);
            }
          }
          // Per column: compute a 0..1 mix factor from a cosine, then
          // crossfade between COLOR_A and COLOR_B. Phase offset per column
          // makes the color wave travel left → center → right.
          for (let c = 0; c < COLUMNS.length; c++) {
            const cosArg = 2 * Math.PI * (elapsed / PERIOD - c * COLUMN_LAG);
            const t = 0.5 - 0.5 * Math.cos(cosArg);
            const r = (COLOR_A[0] * (1 - t) + COLOR_B[0] * t) * IDLE_BRIGHTNESS;
            const g = (COLOR_A[1] * (1 - t) + COLOR_B[1] * t) * IDLE_BRIGHTNESS;
            const b = (COLOR_A[2] * (1 - t) + COLOR_B[2] * t) * IDLE_BRIGHTNESS;
            const rv = Math.round(255 * Math.pow(Math.min(1, Math.max(0, r)), GAMMA));
            const gv = Math.round(255 * Math.pow(Math.min(1, Math.max(0, g)), GAMMA));
            const bv = Math.round(255 * Math.pow(Math.min(1, Math.max(0, b)), GAMMA));
            for (const i of COLUMNS[c]) {
              await writeLed(i, rv, gv, bv);
            }
          }
          await writeShow();
        } catch (_) {}
        busy = false;
      }, 80);
    }).catch(() => {});
  }

  // Stop the breathing loop and dim the status dot
  function stopBreathing() {
    if (breathInterval) {
      clearInterval(breathInterval);
      breathInterval = null;
    }
    const readyLed = document.getElementById('serial-ready-led');
    if (readyLed) readyLed.className = 'serial-ready-led';
  }

  async function connect() {
    if (!isSupported()) {
      alert('Web Serial is not supported in this browser. Use Chrome or Edge.');
      return;
    }

    if (port) {
      await disconnect();
      return;
    }

    try {
      port = await navigator.serial.requestPort();
      // Must match the firmware's Serial.begin(...) — see arduino/*/lantern*.ino
      await port.open({ baudRate: 500000 });
      writer = port.writable.getWriter();
      updateUI(true);
      startBreathing();
    } catch (err) {
      port = null;
      writer = null;
      console.warn('Serial connect failed:', err.message);
    }
  }

  async function disconnect() {
    stopBreathing();
    if (sendHandle) {
      sendHandle.cancel();
      sendHandle = null;
    }
    try {
      if (writer) { writer.releaseLock(); writer = null; }
      if (port) { await port.close(); port = null; }
    } catch (err) {
      console.warn('Serial disconnect error:', err.message);
    }
    updateUI(false);
  }

  // Send a packet for a single LED: "L{index},{r},{g},{b}\n"
  // Indices in the deadLeds set are forced to 0,0,0 — we still send the write
  // so any stuck color from earlier corruption gets overwritten each frame.
  async function writeLed(index, r, g, b) {
    if (!writer) return;
    if (deadLeds.has(index)) { r = 0; g = 0; b = 0; }
    const msg = `L${index},${r},${g},${b}\n`;
    await writer.write(encoder.encode(msg));
  }

  // Send "SHOW\n" to latch LEDs on the physical strip
  async function writeShow() {
    if (!writer) return;
    await writer.write(encoder.encode('SHOW\n'));
  }

  // Send "CLEAR\n" to turn off all LEDs
  async function writeClear() {
    if (!writer) return;
    await writer.write(encoder.encode('CLEAR\n'));
  }

  // Send an arbitrary firmware command verbatim (e.g. "ORDER3", "CAL100,100,80").
  // Used by the LED Paint tool — keeps it from needing to know about `writer`.
  async function writeRaw(line) {
    if (!writer) return;
    const out = line.endsWith('\n') ? line : line + '\n';
    await writer.write(encoder.encode(out));
  }

  function isConnected() { return !!writer; }
  function pauseBreathing() { stopBreathing(); }
  function resumeBreathing() { if (writer) startBreathing(); }
  // Refresh the in-memory deadLeds set after the diagnostic tool changes it.
  function refreshDeadLeds() { deadLeds = loadDeadLeds(); }

  // Play frames on the physical Arduino in sync with the simulation
  function sendFrames(frames) {
    if (!port || !writer) {
      console.warn('[Serial.sendFrames] skipped — not connected. port:', !!port, 'writer:', !!writer);
      return;
    }
    if (!frames || frames.length === 0) {
      console.warn('[Serial.sendFrames] skipped — no frames in response');
      return;
    }
    console.log(`[Serial.sendFrames] playing ${frames.length} frames on physical strip`);

    if (sendHandle) sendHandle.cancel();
    deadLeds = loadDeadLeds();

    let cancelled = false;
    const timeouts = [];

    async function sendFrame(frame) {
      if (cancelled) return;
      // Clear strip first
      await writeClear();
      if (!frame.leds) return;
      for (const { index, r, g, b, brightness = 1 } of frame.leds) {
        const rb = Math.round(r * brightness);
        const gb = Math.round(g * brightness);
        const bb = Math.round(b * brightness);
        await writeLed(index, rb, gb, bb);
      }
      await writeShow();
    }

    let delay = 0;
    frames.forEach(frame => {
      const t = setTimeout(() => {
        if (!cancelled) sendFrame(frame).catch(err => {
          console.warn('Serial send error:', err.message);
        });
      }, delay);
      timeouts.push(t);
      delay += frame.duration_ms || 500;
    });

    // After the last frame, resume breathing to match the simulation fade-to-dark
    const endT = setTimeout(() => {
      if (!cancelled) startBreathing();
    }, delay);
    timeouts.push(endT);

    sendHandle = {
      cancel() {
        cancelled = true;
        timeouts.forEach(t => clearTimeout(t));
        stopBreathing();
        writeClear().then(() => writeShow()).catch(() => {});
      }
    };
  }

  function init() {
    const btn = document.getElementById('serial-btn');
    if (btn) btn.addEventListener('click', connect);
    if (!isSupported()) {
      const statusEl = document.getElementById('serial-status');
      if (statusEl) statusEl.textContent = 'Serial not supported';
    }

    // Best-effort: clear the strip on page refresh or close
    window.addEventListener('beforeunload', () => {
      if (writer) writer.write(encoder.encode('CLEAR\nSHOW\n')).catch(() => {});
    });
  }

  return {
    init, sendFrames,
    writeLed, writeShow, writeClear, writeRaw,
    isConnected, pauseBreathing, resumeBreathing, refreshDeadLeds,
    NUM_LEDS,
  };
})();
