# Light Language Model

A physical AI-powered lantern that communicates exclusively through light. A human speaks to it in language. It responds in light — never in text, never in voice, unless the user consciously chooses to reveal it.

This is not a mood lamp. It is an expressive entity that develops a personalized visual language through repeated interaction with its owner.

---

## Concept

The lamp has no voice and no text output by default. Every response is a frame-by-frame LED animation — a performance over time. The lamp gradually learns what light patterns land with its specific owner and adjusts its vocabulary accordingly. When expressing something it has said before, it reuses and refines the matching vocabulary entry — consistency is how a language becomes readable. When expressing something genuinely new, it invents freely.

There are two paths for this learning:

- **Organic (Chat mode):** The lamp infers from the human's replies whether its light was understood and quietly updates its vocabulary after each exchange.
- **Deliberate (Training mode):** The human directly instructs the lamp to generate patterns for specific meanings, gives explicit feedback, and commits refined entries to the vocabulary.

---

## Hardware

| Component | Role |
|---|---|
| ESP32 DevKit V1 (or Arduino Pro Micro) | Drives the LED strip |
| 60-LED WS2812B strip | The lamp's only output (powered from external 5V) |
| Paper lantern shell | Diffuses and shapes the light |
| Laptop | Runs all computation |
| Camera (optional) | Lantern-to-lantern perception |

The Arduino communicates via USB. The laptop sends per-LED RGB commands over Web Serial. The Arduino firmware expects simple text packets: `L{index},{r},{g},{b}\n` per LED, then `SHOW\n` to latch, and `CLEAR\n` to reset.

---

## Architecture

```
Browser (index.html)
│
├── scripts/app.js          — router, section switching, init
├── scripts/chat.js         — Chat mode UI and logic
├── scripts/training.js     — Training mode UI and logic
├── scripts/visualizer.js   — Vocabulary constellation canvas
├── scripts/diary.js        — Diary journal view
├── scripts/shell.js        — Shell Design editor (zone mapper + description)
├── scripts/api.js          — All OpenAI API calls and data persistence
├── scripts/leds.js         — LED animation engine (simulation)
├── scripts/speech.js       — Web Speech API wrapper
├── scripts/serial.js       — Web Serial API (Arduino)
└── scripts/camera.js       — Camera perception (lantern-to-lantern)
│
├── styles/main.css         — All styling (dark theme, Apple-minimal)
└── index.html              — App shell, sidebar nav, all section HTML
│
server.js                   — Express: serves static files, reads/writes data/*.json
│
data/
├── vocabulary.json         — The lamp's light language (always sent to LLM)
├── diary.json              — The lamp's private reflections (session-organized)
└── shell.json              — Physical geometry of the lantern (editable, versioned)
```

**Request flow (Chat mode):**

```
Human speaks
    → Web Speech API transcribes to text
    → api.js loads vocabulary.json + shell.json
    → OpenAI GPT-4o called with system prompt + vocabulary + shell + recent exchanges
    → LLM returns JSON: { light_pattern, reveal_text, vocabulary_updates, diary_entry }
    → leds.js plays light_pattern on the 60-LED simulation in the chat bubble
    → serial.js sends the same frames to the physical Arduino simultaneously
    → vocabulary_updates POSTed to server → written to vocabulary.json
    → diary_entry POSTed to server → appended to current session in diary.json
    → reveal_text hidden behind "Reveal" toggle (never shown automatically)
```

---

## The Three Data Files

### `vocabulary.json`

The lamp's evolving light language. Sent in full with every API call.

Top-level structure:

```json
{
  "version": 2,
  "updated_at": "2026-04-24T18:35:46.470Z",
  "total_conversations": 7,
  "entries": [ ... ]
}
```

Each entry:

```json
{
  "label": "the quiet after saying something true",
  "light_parameters": {
    "color": { "r": 255, "g": 180, "b": 80 },
    "tempo": "slow",
    "intensity": 0.6,
    "rhythm": "pulse"
  },
  "times_used": 3,
  "confidence": 0.7,
  "comprehension": "resonated",
  "examples": ["you seemed at ease with what I said"]
}
```

Labels are poetic, specific phrases coined by the lamp — not generic emotion words. `confidence` (0.0–1.0) tracks how reliably this expression reads. `times_used` counts conversational uses. The `comprehension` field tracks how well this association lands with this specific person:

| Value | Meaning |
|---|---|
| `untested` | Never used in conversation yet |
| `resonated` | Human's response suggested they felt it |
| `uncertain` | Could not tell |
| `unclear — try different approach` | Human did not appear to understand |
| `in training` | Currently being built in Training mode |
| `trained` | Committed from Training mode |

The `examples` array accumulates short plain-language phrases capturing what the lamp was actually expressing when it used this entry — not descriptions of the light, but the meaning being communicated. Capped at 6 per entry, oldest dropped first.

### `diary.json`

An array of sessions, newest first. Each session groups all reflections from a single page-load conversation:

```json
[
  {
    "id": "1714000000000",
    "name": "What does it feel like to be heard",
    "started_at": "2026-04-24T18:00:00.000Z",
    "entries": [
      { "timestamp": "2026-04-24T18:01:23.000Z", "content": "I tried to express..." }
    ]
  }
]
```

Session names are derived from the first human message of each conversation. Not sent with every API call — only the diary entry from the current exchange is written after each response.

### `shell.json`

A description of the physical lantern's geometry — LED zones, material, diffusion, openings, and spatial notes. Edited through the Shell Design mode in the UI and sent with every API call so the LLM can make spatially aware expressive decisions.

Structure:

```json
{
  "version": 1,
  "saved_at": "2026-04-24T18:00:00.000Z",
  "description": "Free-text description of the lantern geometry...",
  "zones": [
    { "label": "base", "note": "partially blocked", "led_indices": [0, 1, 2, 3, 4] }
  ],
  "history": [ ... ]
}
```

Previous versions are preserved in the `history` array and can be restored or deleted from the Shell Design UI.

---

## Modes

### Chat
The primary interaction. Human speaks → lamp responds in light → light plays in simulation and on physical Arduino. Each page load begins a new named session in the diary. Up to 4 recent exchanges are kept in memory as conversational context. Two controls on each lamp bubble:
- **Replay** — re-runs the animation on the bubble and the Arduino
- **Reveal / Hide** — toggles between the LED strip and the lamp's natural-language response (what it would have said if it could speak)

### Training
Direct vocabulary building. Human describes a meaning ("generate a pattern for extreme anger"). The lamp produces a light pattern and openly explains its choices — unlike Chat mode, explanation is shown automatically here. Human gives feedback to refine. A live draft panel on the right shows the vocabulary entry being constructed. **Save to vocabulary** commits the entry to `vocabulary.json` and it immediately becomes available in Chat mode and the Visualizer.

### Shell Design
An interactive editor for `shell.json`. Click or drag-select LEDs in the vertical LED column to define named zones — each zone gets a label, a note, and its LED indices. A free-text description field captures overall geometry. Saving archives the current version to history and makes the new version active immediately. Previous versions can be restored (one click) or permanently deleted.

### Visualizer
A canvas constellation of all vocabulary entries. Each node is colored by its `light_parameters.color`. Node size scales with the number of examples accumulated (more conversational history = bigger node). A count badge inside each node shows the number of examples. Clicking a node opens a panel showing the comprehension status, confidence, times used, light parameters, and the list of actual meaning-phrases collected for that entry. Nodes without a saved color fall back to a stable hash-derived color so the canvas is never empty of color.

### Diary
Journal of all diary sessions, newest first. Sessions are collapsed by default; clicking a session header expands it to show individual timestamped reflections. Sessions are named after the first human message of each conversation.

---

## Prompt Architecture

All prompt logic lives in `scripts/api.js` in two functions:

**`buildSystemPrompt(vocabulary, shell)`** — used in Chat mode. Instructs the LLM to:
1. Assess comprehension from the human's latest message before responding — did they feel what the light expressed? This assessment sets the comprehension field (`resonated` / `unclear — try different approach` / `uncertain`) and adjusts confidence by ±0.05 for every vocabulary entry used in the previous response.
2. Generate a light pattern — reusing the closest vocabulary entry when expressing the same thing, inventing freely only when the feeling is genuinely new. Sequences are composed from named building blocks (pulse, cascade, flicker, burst, steady, breathe, pause) with specific frame durations that create rhythm and texture.
3. Write a genuine conversational reveal text (never a description of the light)
4. Update vocabulary: add new entries, update existing ones with comprehension results and new examples, and autonomously merge near-duplicate entries or retire entries with confidence below 0.25 after 5+ uses (by omitting them from the returned array, or resetting their parameters to try a different approach)
5. Write a private diary entry recording the comprehension assessment, reasoning, and any vocabulary changes made

**`buildTrainingPrompt(vocabulary, shell)`** — used in Training mode. Instructs the LLM to:
1. Generate a decisive light pattern for the requested meaning
2. Explain its choices openly (color rationale, rhythm choice, intensity reasoning)
3. Accept and incorporate feedback on each iteration
4. Output a structured vocabulary draft ready to commit

Both prompts require the LLM to respond in strict JSON. The Chat response format:

```json
{
  "light_pattern": { "frames": [ { "duration_ms": 500, "leds": [...] } ] },
  "reveal_text": "conversational response",
  "vocabulary_updates": {
    "entries": [
      {
        "label": "the quiet after saying something true",
        "light_parameters": {
          "color": { "r": 255, "g": 120, "b": 0 },
          "tempo": "slow",
          "intensity": 0.8,
          "rhythm": "pulse"
        },
        "times_used": 1,
        "confidence": 0.4,
        "comprehension": "untested",
        "examples": ["brief phrase capturing the human meaning"]
      }
    ]
  },
  "diary_entry": "private reflection"
}
```

The Training response format:

```json
{
  "light_pattern": { "frames": [...] },
  "training_note": "explanation of light choices",
  "vocabulary_draft": {
    "label": "anger that wants to be heard",
    "light_parameters": {
      "color": { "r": 255, "g": 20, "b": 0 },
      "tempo": "fast",
      "intensity": 1.0,
      "rhythm": "burst",
      "transition": "hard cut"
    },
    "times_used": 1,
    "confidence": 0.4,
    "comprehension": "in training",
    "examples": ["you said you were furious and didn't know what to do"]
  }
}
```

---

## LED Animation Format

Responses are sequences of frames, not static states:

```json
{
  "frames": [
    {
      "duration_ms": 400,
      "leds": [
        { "index": 7, "r": 255, "g": 20, "b": 0, "brightness": 1.0 },
        { "index": 8, "r": 200, "g": 10, "b": 0, "brightness": 0.7 }
      ]
    }
  ]
}
```

- LEDs are indexed 0–14 (bottom to top)
- Any LED not listed in a frame goes dark
- `duration_ms` controls how long each frame holds before the next
- After the final frame, all LEDs fade to dark
- The same frame data drives both the browser simulation (`leds.js`) and the physical Arduino (`serial.js`) simultaneously

---

## Arduino Firmware

The sketch lives at `arduino/lantern/lantern.ino`. Open it in the **Arduino IDE** (2.x recommended).

### Requirements

- **Board:** Arduino Pro Micro (SparkFun, ATmega32U4, 5 V / 16 MHz)
- **Library:** FastLED — install via *Sketch → Include Library → Manage Libraries*, search **FastLED**
- **Wiring:** LED strip data-in → Pro Micro **pin 6**, strip power (5 V + GND) from an adequate supply

### Upload

1. Open `arduino/lantern/lantern.ino` in the Arduino IDE.
2. Select **Tools → Board → SparkFun Pro Micro** (install the SparkFun AVR boards package if not present).
3. Select **Tools → Processor → ATmega32U4 (5 V, 16 MHz)**.
4. Select the correct port under **Tools → Port**.
5. Click **Upload**.

### Serial protocol

The browser (`scripts/serial.js`) sends plain text at **115200 baud**:

| Packet | Meaning |
|--------|---------|
| `CLEAR\n` | Zero all LED values (strip not updated yet) |
| `L{i},{r},{g},{b}\n` | Set LED at index `i` to RGB values 0–255 |
| `SHOW\n` | Push buffered values to the physical strip |

The firmware mirrors this exactly. Every time the AI generates a light pattern the browser sends the same frame sequence to both the on-screen simulation and the Arduino simultaneously.

---

## Running Locally

**Requirements:** Node.js, Chrome (required for Web Speech API and Web Serial API)

```bash
# 1. Install dependencies
npm install

# 2. Add your OpenAI API key
echo "OPENAI_API_KEY=sk-..." > .env

# 3. Start the server
node server.js

# 4. Open in Chrome
# http://localhost:3000
```

The server runs on port 3000 and handles both static file serving and JSON file read/write. The browser never writes files directly — all persistence goes through `POST /data/:file`.

---

## Key Design Constraints

- The lamp never speaks in text automatically — only through the Reveal toggle
- Reveal text is never a description of the light — it is a genuine conversational response
- When expressing the same feeling as before, the LLM reuses or closely adapts the matching vocabulary entry — repetition builds a readable language. It only invents when the feeling is genuinely new.
- Vocabulary labels are always specific, poetic phrases — never generic emotion words
- `diary.json` is not sent with every API call — only the new entry from the current exchange is written
- No color appears anywhere in the UI except the LED strip animations and Visualizer nodes
- All data is flat JSON files — no database, no framework
