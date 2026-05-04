// Chat interface — mic input, bubble rendering, LED animation, Replay + Reveal
const Chat = (() => {
  const MAX_RECENT_EXCHANGES = 4;
  let recentExchanges = [];
  let isProcessing = false;

  // Each page load is a new session; name is set from the first human message
  const sessionId = Date.now().toString();
  let sessionName = null;

  function deriveSessionName(transcript) {
    const trimmed = transcript.trim().replace(/[.!?]+$/, '');
    return trimmed.length > 60 ? trimmed.slice(0, 57) + '…' : trimmed;
  }

  // DOM references
  let micBtn, micStatus, chatHistory, textForm, textInput, textSendBtn;

  function init() {
    micBtn = document.getElementById('mic-btn');
    micStatus = document.getElementById('mic-status');
    chatHistory = document.getElementById('chat-history');
    textForm = document.getElementById('text-input-form');
    textInput = document.getElementById('text-input');
    textSendBtn = document.getElementById('text-send-btn');

    if (!Speech.isSupported()) {
      micStatus.textContent = 'Voice not supported — type instead';
      micBtn.disabled = true;
    } else {
      micBtn.addEventListener('click', toggleRecording);
      micBtn.addEventListener('touchend', (e) => { e.preventDefault(); toggleRecording(); });
    }

    textForm.addEventListener('submit', handleTextSubmit);
  }

  async function handleTextSubmit(e) {
    e.preventDefault();
    if (isProcessing || isRecording) return;
    const value = textInput.value.trim();
    if (!value) return;
    textInput.value = '';
    await handleTranscript(value);
  }

  let isRecording = false;
  let livePreview = null;

  function getOrCreatePreview() {
    if (!livePreview) {
      livePreview = document.createElement('div');
      livePreview.id = 'live-preview';
      // Insert above the mic hint
      const inputArea = document.getElementById('chat-input-area');
      inputArea.insertBefore(livePreview, inputArea.firstChild);
    }
    return livePreview;
  }

  async function toggleRecording() {
    if (isProcessing) return;

    if (isRecording) {
      // Second click — stop and process
      isRecording = false;
      Speech.stop();
      micBtn.classList.remove('recording');
      micStatus.textContent = '';
      const preview = getOrCreatePreview();
      preview.textContent = '';
      preview.classList.remove('active');
      return;
    }

    // First click — start listening
    isRecording = true;
    micBtn.classList.add('recording');
    micStatus.textContent = '';

    const preview = getOrCreatePreview();
    preview.textContent = '';
    preview.classList.add('active');

    try {
      const transcript = await Speech.listen((interim) => {
        preview.textContent = interim;
      });
      isRecording = false;
      micBtn.classList.remove('recording');
      preview.textContent = '';
      preview.classList.remove('active');
      await handleTranscript(transcript);
    } catch (err) {
      isRecording = false;
      micBtn.classList.remove('recording');
      preview.textContent = '';
      preview.classList.remove('active');
      micStatus.textContent = err.message || 'Could not capture speech';
      setTimeout(() => { micStatus.textContent = ''; }, 3000);
    }
  }

  async function handleTranscript(transcript, opts = {}) {
    if (!transcript) {
      micStatus.textContent = '';
      return;
    }

    isProcessing = true;
    micBtn.classList.add('processing');
    if (textInput) textInput.disabled = true;
    if (textSendBtn) textSendBtn.disabled = true;
    micStatus.textContent = opts.regenHint ? 'Trying again…' : 'Thinking…';

    if (!sessionName) sessionName = deriveSessionName(transcript);

    if (!opts.regenHint) appendHumanBubble(transcript);
    const typingBubble = appendTypingIndicator();

    const queryMessage = opts.regenHint
      ? `${transcript}\n\n[The previous attempt did not resonate. Try a fundamentally different expression — different colors, rhythm, intensity, or vocabulary entry. Do not repeat the same approach.]`
      : transcript;

    try {
      const result = await API.query({ humanMessage: queryMessage, recentExchanges });

      typingBubble.remove();
      appendLampBubble(result.lightPattern, result.revealText, {
        transcript,
        vocabularyUpdates: result.vocabularyUpdates,
        diaryEntry: result.diaryEntry
      });

      // Only record turns where the LLM actually produced a reveal text —
      // otherwise we'd poison the next request (OpenAI rejects null content).
      if (typeof result.revealText === 'string' && result.revealText.trim()) {
        recentExchanges.push({ human: transcript, revealText: result.revealText });
        if (recentExchanges.length > MAX_RECENT_EXCHANGES) recentExchanges.shift();
      }

      micStatus.textContent = '';
    } catch (err) {
      typingBubble.remove();
      appendErrorBubble(err.message || 'Something went wrong');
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

  function appendHumanBubble(text) {
    const row = document.createElement('div');
    row.className = 'bubble-row human';
    const bubble = document.createElement('div');
    bubble.className = 'bubble human';
    bubble.textContent = text;
    row.appendChild(bubble);
    chatHistory.appendChild(row);
    scrollToBottom();
  }

  function appendTypingIndicator() {
    const row = document.createElement('div');
    row.className = 'bubble-row lamp';
    const bubble = document.createElement('div');
    bubble.className = 'bubble lamp';
    bubble.innerHTML = `<div class="typing-indicator">
      <div class="typing-dot"></div>
      <div class="typing-dot"></div>
      <div class="typing-dot"></div>
    </div>`;
    row.appendChild(bubble);
    chatHistory.appendChild(row);
    scrollToBottom();
    return row;
  }

  const AUTO_SAVE_MS = 12000;

  function appendLampBubble(lightPattern, revealText, feedbackCtx) {
    const frames = lightPattern?.frames || [];

    const row = document.createElement('div');
    row.className = 'bubble-row lamp';

    const bubble = document.createElement('div');
    bubble.className = 'bubble lamp';

    const wrap = document.createElement('div');
    wrap.className = 'led-strip-wrap';

    // LED strip
    const strip = document.createElement('div');
    strip.className = 'led-strip';
    Leds.buildStrip(strip);
    wrap.appendChild(strip);

    // Reveal text (hidden by default)
    const revealDiv = document.createElement('div');
    revealDiv.className = 'bubble-reveal-text';
    revealDiv.textContent = revealText || '';
    wrap.appendChild(revealDiv);

    // Action buttons
    const actions = document.createElement('div');
    actions.className = 'bubble-actions';

    const replayBtn = document.createElement('button');
    replayBtn.className = 'bubble-btn';
    replayBtn.textContent = 'Replay';

    const revealBtn = document.createElement('button');
    revealBtn.className = 'bubble-btn';
    revealBtn.textContent = 'Reveal';

    actions.appendChild(replayBtn);
    actions.appendChild(revealBtn);

    let goodBtn = null;
    let badBtn = null;
    let feedbackStatus = null;
    if (feedbackCtx) {
      goodBtn = document.createElement('button');
      goodBtn.className = 'bubble-btn feedback-btn good';
      goodBtn.title = 'I felt that — keep this in your vocabulary';
      goodBtn.innerHTML = '👍';

      badBtn = document.createElement('button');
      badBtn.className = 'bubble-btn feedback-btn bad';
      badBtn.title = "That didn't land — try a different expression";
      badBtn.innerHTML = '👎';

      feedbackStatus = document.createElement('span');
      feedbackStatus.className = 'feedback-status';

      actions.appendChild(goodBtn);
      actions.appendChild(badBtn);
      actions.appendChild(feedbackStatus);
    }

    wrap.appendChild(actions);

    bubble.appendChild(wrap);
    row.appendChild(bubble);
    chatHistory.appendChild(row);

    // Track animation handle and reveal state
    let animHandle = null;
    let revealed = false;

    function playAnim() {
      if (animHandle) animHandle.cancel();
      animHandle = Leds.playAnimation(frames, strip);
      Serial.sendFrames(frames);
    }

    // Auto-play on bubble appear
    playAnim();

    replayBtn.addEventListener('click', () => {
      if (revealed) return;
      playAnim();
    });

    revealBtn.addEventListener('click', () => {
      revealed = !revealed;
      if (revealed) {
        if (animHandle) animHandle.cancel();
        strip.style.display = 'none';
        revealDiv.style.display = 'block';
        // Force reflow for transition
        requestAnimationFrame(() => revealDiv.classList.add('visible'));
        revealBtn.textContent = 'Hide';
        replayBtn.disabled = true;
        replayBtn.style.opacity = '0.4';
      } else {
        revealDiv.classList.remove('visible');
        setTimeout(() => { revealDiv.style.display = 'none'; }, 250);
        strip.style.display = 'flex';
        revealBtn.textContent = 'Reveal';
        replayBtn.disabled = false;
        replayBtn.style.opacity = '';
        playAnim();
      }
    });

    if (feedbackCtx) {
      let resolved = false;
      const autoSaveTimer = setTimeout(() => {
        if (resolved) return;
        commit();
        feedbackStatus.textContent = 'saved';
        bubble.classList.add('committed');
      }, AUTO_SAVE_MS);

      function commit() {
        resolved = true;
        clearTimeout(autoSaveTimer);
        API.saveVocabularyUpdate(feedbackCtx.vocabularyUpdates);
        API.saveDiaryEntry(feedbackCtx.diaryEntry, sessionId, sessionName);
      }

      goodBtn.addEventListener('click', () => {
        if (resolved) return;
        commit();
        bubble.classList.add('committed', 'liked');
        feedbackStatus.textContent = 'saved to vocabulary';
        goodBtn.disabled = true;
        badBtn.disabled = true;
      });

      badBtn.addEventListener('click', async () => {
        if (resolved || isProcessing) return;
        resolved = true;
        clearTimeout(autoSaveTimer);
        // Strip the disliked turn from recentExchanges so the regen has clean context
        const last = recentExchanges[recentExchanges.length - 1];
        if (last && last.human === feedbackCtx.transcript) recentExchanges.pop();
        // Visually retire the bubble
        if (animHandle) animHandle.cancel();
        bubble.classList.add('rejected');
        goodBtn.disabled = true;
        badBtn.disabled = true;
        feedbackStatus.textContent = 'trying again…';
        await handleTranscript(feedbackCtx.transcript, { regenHint: true });
      });
    }

    scrollToBottom();
  }

  function appendErrorBubble(message) {
    const row = document.createElement('div');
    row.className = 'bubble-row lamp';
    const bubble = document.createElement('div');
    bubble.className = 'bubble lamp';
    bubble.style.color = '#999';
    bubble.style.fontSize = '13px';
    bubble.textContent = `Unable to respond: ${message}`;
    row.appendChild(bubble);
    chatHistory.appendChild(row);
    scrollToBottom();
  }

  function scrollToBottom() {
    chatHistory.scrollTop = chatHistory.scrollHeight;
  }

  // Listen for camera-perceived lantern responses
  document.addEventListener('camera-response', (event) => {
    const { lightPattern, revealText, vocabularyUpdates, diaryEntry } = event.detail;
    appendLampBubble(lightPattern, revealText);
    API.saveVocabularyUpdate(vocabularyUpdates);
    API.saveDiaryEntry(diaryEntry, sessionId, sessionName);
  });

  return { init };
})();
