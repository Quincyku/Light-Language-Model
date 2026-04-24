// Web Speech API wrapper — voice recording and transcription
const Speech = (() => {
  let recognition = null;
  let isListening = false;

  function isSupported() {
    return 'webkitSpeechRecognition' in window || 'SpeechRecognition' in window;
  }

  function create() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SpeechRecognition();
    rec.continuous = true;      // keep listening until manually stopped
    rec.interimResults = true;  // fire interim results as speech happens
    rec.lang = 'en-US';
    return rec;
  }

  // onInterim(text) — called continuously with live partial transcript
  // Returns a promise that resolves with the final transcript when stop() is called
  function listen(onInterim) {
    return new Promise((resolve, reject) => {
      if (!isSupported()) {
        reject(new Error('Speech recognition not supported in this browser'));
        return;
      }
      if (isListening) return;

      recognition = create();
      isListening = true;
      let finalTranscript = '';

      recognition.onresult = (event) => {
        let interim = '';
        finalTranscript = '';
        for (const result of event.results) {
          if (result.isFinal) {
            finalTranscript += result[0].transcript;
          } else {
            interim += result[0].transcript;
          }
        }
        // Show everything accumulated so far — final + current interim
        if (onInterim) onInterim((finalTranscript + interim).trim());
      };

      recognition.onerror = (event) => {
        isListening = false;
        // 'no-speech' is not a real error — just silence
        if (event.error === 'no-speech') return;
        reject(new Error(`Speech error: ${event.error}`));
      };

      recognition.onend = () => {
        isListening = false;
        resolve(finalTranscript.trim());
      };

      recognition.start();
    });
  }

  function stop() {
    if (recognition && isListening) {
      recognition.stop();
      isListening = false;
    }
  }

  return { listen, stop, isSupported };
})();
