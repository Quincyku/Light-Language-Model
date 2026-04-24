// Lantern-to-lantern camera perception pipeline
// Captures what the camera sees, extracts light signals, feeds into the LLM as a perceived message
const Camera = (() => {
  let stream = null;
  let video = null;
  let sampleCanvas = null;
  let sampleCtx = null;
  let watchInterval = null;
  const SAMPLE_INTERVAL_MS = 4000;
  const CHANGE_THRESHOLD = 20; // average channel delta to count as meaningful light change

  let lastSignal = null;

  function isSupported() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  }

  function buildVideoElement() {
    video = document.createElement('video');
    video.setAttribute('playsinline', '');
    video.setAttribute('autoplay', '');
    video.muted = true;
    video.style.display = 'none';
    document.body.appendChild(video);

    sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = 64;
    sampleCanvas.height = 64;
    sampleCtx = sampleCanvas.getContext('2d');
  }

  async function start() {
    if (!isSupported()) return;
    if (stream) return;

    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      if (!video) buildVideoElement();
      video.srcObject = stream;
      await video.play();

      watchInterval = setInterval(sample, SAMPLE_INTERVAL_MS);
    } catch (err) {
      console.warn('Camera access failed:', err.message);
    }
  }

  function stop() {
    if (watchInterval) { clearInterval(watchInterval); watchInterval = null; }
    if (stream) {
      stream.getTracks().forEach(t => t.stop());
      stream = null;
    }
    lastSignal = null;
  }

  // Sample the camera, extract a light signal descriptor
  function extractSignal() {
    if (!video || !sampleCtx) return null;
    sampleCtx.drawImage(video, 0, 0, 64, 64);
    const imageData = sampleCtx.getImageData(0, 0, 64, 64).data;

    let rSum = 0, gSum = 0, bSum = 0, count = 0;
    for (let i = 0; i < imageData.length; i += 4) {
      rSum += imageData[i];
      gSum += imageData[i + 1];
      bSum += imageData[i + 2];
      count++;
    }

    const r = Math.round(rSum / count);
    const g = Math.round(gSum / count);
    const b = Math.round(bSum / count);
    const brightness = (r + g + b) / (3 * 255);

    // Dominant hue category
    const max = Math.max(r, g, b);
    let hue = 'neutral';
    if (max > 40) {
      if (r === max && r - g > 20) hue = 'warm / red';
      else if (g === max && g - b > 20) hue = 'green';
      else if (b === max && b - r > 20) hue = 'cool / blue';
      else if (r > 150 && g > 150 && b < 80) hue = 'warm / yellow';
      else hue = 'mixed';
    }

    return { r, g, b, brightness: parseFloat(brightness.toFixed(2)), hue };
  }

  function signalChanged(a, b) {
    if (!a || !b) return true;
    return (
      Math.abs(a.r - b.r) > CHANGE_THRESHOLD ||
      Math.abs(a.g - b.g) > CHANGE_THRESHOLD ||
      Math.abs(a.b - b.b) > CHANGE_THRESHOLD
    );
  }

  // Build a natural-language description of the perceived light for the LLM
  function describeSignal(signal) {
    const bright = signal.brightness > 0.6 ? 'bright' :
                   signal.brightness > 0.3 ? 'moderate' : 'dim';
    return `[Perceived from camera: ${bright} ${signal.hue} light, average RGB (${signal.r}, ${signal.g}, ${signal.b}), brightness ${signal.brightness}. This appears to be another lantern speaking in light.]`;
  }

  async function sample() {
    const signal = extractSignal();
    if (!signal) return;

    // Only respond if the light changed meaningfully
    if (!signalChanged(signal, lastSignal)) return;
    lastSignal = signal;

    // Only act if the brightness is above noise floor (lantern is actually on)
    if (signal.brightness < 0.08) return;

    const perceivedMessage = describeSignal(signal);
    try {
      const result = await API.query({
        humanMessage: perceivedMessage,
        recentExchanges: []
      });

      // Inject a lamp bubble as if responding to what it saw
      if (result && result.lightPattern) {
        const event = new CustomEvent('camera-response', { detail: result });
        document.dispatchEvent(event);
      }
    } catch (err) {
      console.warn('Camera response failed:', err.message);
    }
  }

  return { start, stop, isSupported };
})();
