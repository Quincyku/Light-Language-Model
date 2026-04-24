// LED strip simulation — 15-pixel animation engine
const Leds = (() => {
  const LED_COUNT = 15;

  // Build 15 LED div elements inside a container
  function buildStrip(container) {
    container.innerHTML = '';
    for (let i = 0; i < LED_COUNT; i++) {
      const led = document.createElement('div');
      led.className = 'led';
      led.dataset.index = i;
      container.appendChild(led);
    }
  }

  function ledOff(led) {
    led.style.background = '#1c1c1c';
    led.style.boxShadow = 'none';
  }

  function ledOn(led, r, g, b, brightness) {
    const a  = Math.max(0, Math.min(1, brightness));
    const ra = Math.round(r * a);
    const ga = Math.round(g * a);
    const ba = Math.round(b * a);

    led.style.background = `rgb(${ra},${ga},${ba})`;

    const mid  = Math.round(80 * a);
    const wide = Math.round(180 * a);
    const wash = Math.round(300 * a);
    led.style.boxShadow = [
      `0 0 12px 6px   rgba(${ra},${ga},${ba},1)`,
      `0 0 ${mid}px  ${Math.round(mid  * 0.3)}px  rgba(${ra},${ga},${ba},1)`,
      `0 0 ${wide}px ${Math.round(wide * 0.2)}px  rgba(${ra},${ga},${ba},0.85)`,
      `0 0 ${wash}px ${Math.round(wash * 0.12)}px rgba(${ra},${ga},${ba},0.5)`
    ].join(', ');
  }

  // Apply a single frame to a strip container
  function applyFrame(container, frame) {
    const leds = container.querySelectorAll('.led');
    leds.forEach(led => ledOff(led));
    if (!frame.leds) return;
    frame.leds.forEach(({ index, r, g, b, brightness = 1 }) => {
      const led = leds[index];
      if (led) ledOn(led, r, g, b, brightness);
    });
  }

  // Play a full animation (array of frames) on a container
  // Returns a handle with cancel() method
  function playAnimation(frames, container) {
    let cancelled = false;
    const timeouts = [];

    function scheduleFrames(frameList, delay) {
      frameList.forEach((frame, i) => {
        const t = setTimeout(() => {
          if (!cancelled) applyFrame(container, frame);
        }, delay);
        timeouts.push(t);
        delay += frame.duration_ms || 500;
      });

      // After the last frame, fade all LEDs to dark
      const endT = setTimeout(() => {
        if (!cancelled) container.querySelectorAll('.led').forEach(led => ledOff(led));
      }, delay);
      timeouts.push(endT);
    }

    if (!frames || frames.length === 0) return { cancel: () => {} };

    scheduleFrames(frames, 0);

    return {
      cancel() {
        cancelled = true;
        timeouts.forEach(t => clearTimeout(t));
        // Dim all leds on cancel
        if (container) {
          container.querySelectorAll('.led').forEach(led => ledOff(led));
        }
      }
    };
  }

  // Total duration of a frame sequence in ms
  function totalDuration(frames) {
    if (!frames || !frames.length) return 0;
    return frames.reduce((sum, f) => sum + (f.duration_ms || 500), 0);
  }

  return { buildStrip, applyFrame, playAnimation, totalDuration, LED_COUNT };
})();
