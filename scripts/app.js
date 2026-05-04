// App router — manages section switching and initialization
const App = (() => {
  let currentSection = 'chat';

  function showSection(name) {
    const previousSection = currentSection;
    document.querySelectorAll('.section').forEach(el => el.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(el => el.classList.remove('active'));

    const section = document.getElementById(`section-${name}`);
    const btn = document.querySelector(`.nav-btn[data-section="${name}"]`);

    if (section) section.classList.add('active');
    if (btn) btn.classList.add('active');

    currentSection = name;

    if (previousSection === 'paint' && name !== 'paint' && typeof LedPaint !== 'undefined') {
      LedPaint.deactivate();
    }

    if (name === 'visualizer') Visualizer.render();
    if (name === 'diary') Diary.load();
    if (name === 'shell') ShellDesign.load();
    if (name === 'training' && typeof Painter !== 'undefined') Painter.load();
    if (name === 'paint' && typeof LedPaint !== 'undefined') LedPaint.activate();
  }

  let cameraActive = false;

  function initCamera() {
    const btn = document.getElementById('camera-btn');
    const statusEl = document.getElementById('camera-status');
    const labelEl = document.getElementById('camera-label');
    if (!btn) return;

    if (!Camera.isSupported()) {
      if (statusEl) statusEl.textContent = 'Not supported';
      return;
    }

    btn.addEventListener('click', async () => {
      if (!cameraActive) {
        await Camera.start();
        cameraActive = true;
        if (statusEl) { statusEl.textContent = 'Watching'; statusEl.className = 'serial-status connected'; }
        if (labelEl) labelEl.textContent = 'Disable Lantern Perception';
      } else {
        Camera.stop();
        cameraActive = false;
        if (statusEl) { statusEl.textContent = 'Off'; statusEl.className = 'serial-status disconnected'; }
        if (labelEl) labelEl.textContent = 'Enable Lantern Perception';
      }
    });
  }

  function init() {
    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        showSection(btn.dataset.section);
      });
    });

    Chat.init();
    Serial.init();
    Training.init();
    ShellDesign.init();
    if (typeof Painter !== 'undefined') Painter.init();
    if (typeof LedPaint !== 'undefined') LedPaint.init();
    initCamera();
  }

  document.addEventListener('DOMContentLoaded', init);

  return { showSection };
})();
