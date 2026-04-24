// Web Serial API — Arduino communication
const Serial = (() => {
  let port = null;
  let writer = null;
  let sendHandle = null;
  let breathInterval = null;
  const BREATH_PERIOD = 3000;
  const encoder = new TextEncoder();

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

  // Start a breathing pulse on LED 0 (idle/ready state)
  function startBreathing() {
    stopBreathing();
    const readyLed = document.getElementById('serial-ready-led');
    if (readyLed) readyLed.className = 'serial-ready-led breathing';
    if (!writer) return;

    writeClear().then(() => writeShow()).then(() => {
      const start = Date.now();
      breathInterval = setInterval(() => {
        if (!writer) { stopBreathing(); return; }
        const elapsed = Date.now() - start;
        // Cosine gives a smooth 0→1→0 cycle starting from dark
        const brightness = 0.08 + 0.92 * (0.5 - 0.5 * Math.cos(2 * Math.PI * elapsed / BREATH_PERIOD));
        const v = Math.round(255 * brightness);
        writeLed(0, v, v, v).then(() => writeShow()).catch(() => {});
      }, 50);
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
      await port.open({ baudRate: 115200 });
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
  async function writeLed(index, r, g, b) {
    if (!writer) return;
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

  // Play frames on the physical Arduino in sync with the simulation
  function sendFrames(frames) {
    if (!port || !writer || !frames || frames.length === 0) return;

    if (sendHandle) sendHandle.cancel();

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

  return { init, sendFrames };
})();
