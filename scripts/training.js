// Training Mode — direct collaborative vocabulary building
const Training = (() => {
  const MAX_RECENT = 6;
  let recentExchanges = [];
  let isProcessing = false;
  let isRecording = false;
  let currentDraft = null;

  let micBtn, micStatus, livePreview, history, textForm, textInput, textSendBtn;

  function init() {
    micBtn     = document.getElementById('training-mic-btn');
    micStatus  = document.getElementById('training-mic-status');
    livePreview = document.getElementById('training-live-preview');
    history    = document.getElementById('training-history');
    textForm    = document.getElementById('training-text-form');
    textInput   = document.getElementById('training-text-input');
    textSendBtn = document.getElementById('training-text-send-btn');

    if (!Speech.isSupported()) {
      micStatus.textContent = 'Voice not supported — type instead';
      micBtn.disabled = true;
    } else {
      micBtn.addEventListener('click', toggleRecording);
      micBtn.addEventListener('touchend', (e) => { e.preventDefault(); toggleRecording(); });
    }

    if (textForm) textForm.addEventListener('submit', handleTextSubmit);

    document.getElementById('training-vocab-body').addEventListener('click', (e) => {
      if (e.target.id === 'training-commit-btn') commitDraft();
    });
  }

  async function handleTextSubmit(e) {
    e.preventDefault();
    if (isProcessing || isRecording) return;
    const value = textInput.value.trim();
    if (!value) return;
    textInput.value = '';
    await handleMessage(value);
  }

  async function toggleRecording() {
    if (isProcessing) return;

    if (isRecording) {
      isRecording = false;
      Speech.stop();
      micBtn.classList.remove('recording');
      livePreview.textContent = '';
      livePreview.classList.remove('active');
      micStatus.textContent = '';
      return;
    }

    isRecording = true;
    micBtn.classList.add('recording');
    livePreview.textContent = '';
    livePreview.classList.add('active');

    try {
      const transcript = await Speech.listen((interim) => {
        livePreview.textContent = interim;
      });
      isRecording = false;
      micBtn.classList.remove('recording');
      livePreview.textContent = '';
      livePreview.classList.remove('active');
      await handleMessage(transcript);
    } catch (err) {
      isRecording = false;
      micBtn.classList.remove('recording');
      livePreview.textContent = '';
      livePreview.classList.remove('active');
      micStatus.textContent = err.message || 'Could not capture speech';
      setTimeout(() => { micStatus.textContent = ''; }, 3000);
    }
  }

  async function handleMessage(text) {
    if (!text) return;

    isProcessing = true;
    micBtn.classList.add('processing');
    if (textInput) textInput.disabled = true;
    if (textSendBtn) textSendBtn.disabled = true;
    micStatus.textContent = 'Generating…';

    appendUserBubble(text);
    const typing = appendTyping();

    try {
      const result = await API.queryTraining({ message: text, recentExchanges });

      typing.remove();
      const bubble = appendTrainingBubble(result.lightPattern, result.trainingNote, result.vocabDraft);

      selectVersion(bubble, result.vocabDraft);

      recentExchanges.push({ human: text, trainingNote: result.trainingNote });
      if (recentExchanges.length > MAX_RECENT) recentExchanges.shift();

      micStatus.textContent = '';
    } catch (err) {
      typing.remove();
      appendError(err.message || 'Something went wrong');
      micStatus.textContent = '';
    }

    isProcessing = false;
    micBtn.classList.remove('processing');
    if (textInput) {
      textInput.disabled = false;
      textInput.focus();
    }
    if (textSendBtn) textSendBtn.disabled = false;
  }

  function appendUserBubble(text) {
    const row = el('div', 'bubble-row human');
    const bubble = el('div', 'bubble human');
    bubble.textContent = text;
    row.appendChild(bubble);
    history.appendChild(row);
    scrollBottom();
  }

  function appendTyping() {
    const row = el('div', 'bubble-row lamp');
    const bubble = el('div', 'bubble lamp');
    bubble.innerHTML = `<div class="typing-indicator">
      <div class="typing-dot"></div><div class="typing-dot"></div><div class="typing-dot"></div>
    </div>`;
    row.appendChild(bubble);
    history.appendChild(row);
    scrollBottom();
    return row;
  }

  function appendTrainingBubble(lightPattern, trainingNote, vocabDraft) {
    const frames = lightPattern?.frames || [];
    const row = el('div', 'bubble-row lamp');
    const bubble = el('div', 'bubble lamp training-bubble');

    // LED strip
    const strip = el('div', 'led-strip');
    Leds.buildStrip(strip);

    // Training note — always visible (this is training, not conversation)
    const note = el('div', 'training-note');
    note.textContent = trainingNote || '';

    // Draft label
    const draftTag = el('div', 'training-draft-tag');
    const { r, g, b } = vocabDraft?.color || { r: 150, g: 150, b: 150 };
    draftTag.innerHTML = `
      <span class="draft-swatch" style="background:rgb(${r},${g},${b})"></span>
      <span>${vocabDraft?.label || 'unnamed'}</span>
    `;

    // Replay + Use this version
    const actions = el('div', 'bubble-actions');
    const replayBtn = el('button', 'bubble-btn');
    replayBtn.textContent = 'Replay';
    const useBtn = el('button', 'bubble-btn use-version-btn');
    useBtn.textContent = 'Use this version';

    actions.appendChild(replayBtn);
    actions.appendChild(useBtn);

    bubble.appendChild(strip);
    bubble.appendChild(note);
    bubble.appendChild(draftTag);
    bubble.appendChild(actions);
    row.appendChild(bubble);
    history.appendChild(row);

    let animHandle = Leds.playAnimation(frames, strip);
    Serial.sendFrames(frames);

    replayBtn.addEventListener('click', () => {
      if (animHandle) animHandle.cancel();
      animHandle = Leds.playAnimation(frames, strip);
      Serial.sendFrames(frames);
    });

    useBtn.addEventListener('click', () => {
      selectVersion(bubble, vocabDraft);
      if (animHandle) animHandle.cancel();
      animHandle = Leds.playAnimation(frames, strip);
      Serial.sendFrames(frames);
    });

    scrollBottom();
    return bubble;
  }

  function selectVersion(bubbleEl, draft) {
    history.querySelectorAll('.training-bubble.selected').forEach(b => b.classList.remove('selected'));
    if (bubbleEl) bubbleEl.classList.add('selected');
    currentDraft = draft;
    updateVocabPanel(draft);
  }

  function appendError(message) {
    const row = el('div', 'bubble-row lamp');
    const bubble = el('div', 'bubble lamp');
    bubble.style.color = 'var(--text-tertiary)';
    bubble.style.fontSize = '13px';
    bubble.textContent = `Unable to respond: ${message}`;
    row.appendChild(bubble);
    history.appendChild(row);
    scrollBottom();
  }

  function updateVocabPanel(draft) {
    const body = document.getElementById('training-vocab-body');
    if (!draft) {
      body.innerHTML = `<div id="training-vocab-empty">No pattern in progress yet.</div>`;
      return;
    }
    const { r, g, b } = draft.color || { r: 150, g: 150, b: 150 };
    body.innerHTML = `
      <div class="tvp-header">
        <div class="tvp-swatch" style="background:rgb(${r},${g},${b})"></div>
        <div class="tvp-label">${draft.label || draft.id || 'unnamed'}</div>
      </div>
      <div class="tvp-rows">
        <div class="tvp-row">Color <span>rgb(${r}, ${g}, ${b})</span></div>
        <div class="tvp-row">Tempo <span>${draft.tempo || '—'}</span></div>
        <div class="tvp-row">Rhythm <span>${draft.rhythm || '—'}</span></div>
        <div class="tvp-row">Intensity <span>${draft.intensity ?? '—'}</span></div>
      </div>
      ${draft.notes ? `<div class="tvp-notes">${draft.notes}</div>` : ''}
      ${draft.examples?.length ? `<div class="tvp-example">"${draft.examples[0]}"</div>` : ''}
      <button id="training-commit-btn">Save to vocabulary</button>
    `;
  }

  async function commitDraft() {
    if (!currentDraft) return;
    const btn = document.getElementById('training-commit-btn');
    if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    await API.commitVocabDraft(currentDraft);
    if (btn) { btn.textContent = 'Saved'; }
    // Reset draft state
    currentDraft = null;
    recentExchanges = [];
    setTimeout(() => {
      document.getElementById('training-vocab-body').innerHTML =
        `<div id="training-vocab-empty">Saved. Start a new pattern.</div>`;
    }, 1200);
  }

  function el(tag, cls) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    return e;
  }

  function scrollBottom() {
    history.scrollTop = history.scrollHeight;
  }

  return { init };
})();
