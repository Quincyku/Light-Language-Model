/*
  Lantern — Light Language Model firmware
  Hardware : Arduino Pro Micro
  LED strip : 60 WS2812B addressable LEDs on pin 6 (powered from external 5V)
  Baud rate : 500000  (high rate — needed to update 60 LEDs at animation speed)

  Serial protocol (newline-terminated text):
    CLEAR          — zero all LED values (does not update strip yet)
    L{i},{r},{g},{b} — set LED at index i to RGB (0-255 each)
    SHOW           — push buffered values to the physical strip
    TEST           — run self-test (R, G, B, W full-strip) to identify dead pixels
    ORDER{n}       — set channel order at runtime (0=RGB 1=RBG 2=GRB 3=GBR 4=BRG 5=BGR)
    CAL{rGain},{gGain},{bGain} — set per-channel gain in 0–200 (100 = unity)

  Self-test also runs automatically at boot if pin 2 is tied to GND.

  Install library: FastLED (Sketch → Include Library → Manage Libraries → "FastLED")
*/

#include <FastLED.h>

#define NUM_LEDS        60
#define DATA_PIN         6
#define TEST_PIN         2   // tie to GND at boot to auto-run self-test
#define TEST_STEP_MS  1500   // dwell time per color in self-test

CRGB leds[NUM_LEDS];

// Channel order — your strip wires the second data byte to the BLUE LED, not
// green, so we remap incoming (r,g,b) into the firmware buffer in GBR order
// before FastLED dispatches it. The library is still configured as GRB
// (FastLED's own remap), and this software remap on top happens to land the
// bytes correctly on the physical channels of your specific strip batch.
// If colors look wrong again later, change `channelOrder` via the ORDER
// serial command (or edit the default below) until red/green/blue match.
enum ChannelOrder : uint8_t { ORD_RGB = 0, ORD_RBG, ORD_GRB, ORD_GBR, ORD_BRG, ORD_BGR };
static uint8_t channelOrder = ORD_GBR;

// Per-channel calibration gains (100 = unity). Tweak if white looks tinted —
// e.g. cool/blue-leaning whites on this strip can be warmed with lower gB.
static uint8_t gainR = 100;
static uint8_t gainG = 100;
static uint8_t gainB = 80;   // bias blue down a touch — these strips skew cool

static inline uint8_t applyGain(uint16_t v, uint8_t gain) {
  uint16_t scaled = (v * gain) / 100;
  return scaled > 255 ? 255 : (uint8_t)scaled;
}

static void setLedRemapped(int idx, uint8_t r, uint8_t g, uint8_t b) {
  uint8_t cr = applyGain(r, gainR);
  uint8_t cg = applyGain(g, gainG);
  uint8_t cb = applyGain(b, gainB);
  // FastLED is initialized as GRB so the CRGB constructor takes (r,g,b)
  // logically. We permute the *logical* channels here so the byte that ends
  // up driving the physical "green" pin actually contains the right intensity
  // for whatever colored die that pin lights on this strip.
  uint8_t a, bb, c;
  switch (channelOrder) {
    case ORD_RGB: a = cr; bb = cg; c = cb; break;
    case ORD_RBG: a = cr; bb = cb; c = cg; break;
    case ORD_GRB: a = cg; bb = cr; c = cb; break;
    case ORD_GBR: a = cg; bb = cb; c = cr; break;
    case ORD_BRG: a = cb; bb = cr; c = cg; break;
    case ORD_BGR: a = cb; bb = cg; c = cr; break;
    default:      a = cr; bb = cg; c = cb; break;
  }
  leds[idx] = CRGB(a, bb, c);
}

// Serial line buffer
static char lineBuf[64];
static uint8_t lineLen = 0;

// Watchdog: clear strip if no data arrives for this many ms
#define SERIAL_TIMEOUT_MS 5000
static unsigned long lastSerialMs = 0;
static bool everReceivedData = false;

void runSelfTest() {
  // Walk through R, G, B, White at reduced brightness so a working strip is
  // uniformly that color. Any LED stuck on a different color is dead.
  // A chase pass at the end helps locate the FIRST broken pixel — every LED
  // after a dead one will show garbage, so the last good pixel before the
  // corruption is the suspect.
  const uint8_t phases[][3] = {
    { 64, 0, 0 },    // red
    { 0, 64, 0 },    // green
    { 0, 0, 64 },    // blue
    { 64, 64, 64 },  // white
    { 0, 0, 0 }
  };
  const uint8_t numPhases = sizeof(phases) / sizeof(phases[0]);

  for (uint8_t p = 0; p < numPhases; p++) {
    for (int i = 0; i < NUM_LEDS; i++) {
      setLedRemapped(i, phases[p][0], phases[p][1], phases[p][2]);
    }
    FastLED.show();
    delay(TEST_STEP_MS);
  }

  // Single-pixel chase — lights one LED at a time so you can count to the
  // index where things first go wrong.
  for (int i = 0; i < NUM_LEDS; i++) {
    fill_solid(leds, NUM_LEDS, CRGB::Black);
    setLedRemapped(i, 40, 40, 40);
    FastLED.show();
    delay(20);
  }

  fill_solid(leds, NUM_LEDS, CRGB::Black);
  FastLED.show();
}

void setup() {
  FastLED.addLeds<WS2812B, DATA_PIN, GRB>(leds, NUM_LEDS);
  // Soft lantern brightness. Range 0–255; raise to 120+ for bright-room.
  FastLED.setBrightness(160);
  // Cap total strip current to prevent +5 V rail brownout along long strips
  // (symptom: middle of strip color-shifts, far end goes dark). FastLED
  // auto-scales output to stay under budget. Raise after adding power
  // injection wires at the far end.
  FastLED.setMaxPowerInVoltsAndMilliamps(5, 2500);
  fill_solid(leds, NUM_LEDS, CRGB::Black);
  FastLED.show();
  Serial.begin(500000);

  pinMode(TEST_PIN, INPUT_PULLUP);
  if (digitalRead(TEST_PIN) == LOW) {
    runSelfTest();
  }
}

void processLine(char* line) {
  if (strcmp(line, "CLEAR") == 0) {
    // Push twice — WS2812 data-line glitches can leave a single LED latched
    // on garbage from the previous frame; the second show overwrites any
    // pixel that misread the first one.
    fill_solid(leds, NUM_LEDS, CRGB::Black);
    FastLED.show();
    FastLED.show();
    return;
  }

  if (strcmp(line, "SHOW") == 0) {
    FastLED.show();
    return;
  }

  if (strcmp(line, "TEST") == 0) {
    runSelfTest();
    lastSerialMs = millis();
    return;
  }

  // Expect: L{index},{r},{g},{b}
  if (line[0] == 'L') {
    int index, r, g, b;
    if (sscanf(line + 1, "%d,%d,%d,%d", &index, &r, &g, &b) == 4) {
      if (index >= 0 && index < NUM_LEDS) {
        setLedRemapped(
          index,
          (uint8_t)constrain(r, 0, 255),
          (uint8_t)constrain(g, 0, 255),
          (uint8_t)constrain(b, 0, 255)
        );
      }
    }
    return;
  }

  // ORDER{n} — change channel order at runtime (0..5)
  if (strncmp(line, "ORDER", 5) == 0) {
    int n = atoi(line + 5);
    if (n >= 0 && n <= 5) channelOrder = (uint8_t)n;
    return;
  }

  // CAL{rGain},{gGain},{bGain} — per-channel scaling, 0..200 (100 = unity)
  if (strncmp(line, "CAL", 3) == 0) {
    int rg, gg, bg;
    if (sscanf(line + 3, "%d,%d,%d", &rg, &gg, &bg) == 3) {
      gainR = (uint8_t)constrain(rg, 0, 200);
      gainG = (uint8_t)constrain(gg, 0, 200);
      gainB = (uint8_t)constrain(bg, 0, 200);
    }
    return;
  }
}

void loop() {
  while (Serial.available()) {
    everReceivedData = true;
    lastSerialMs = millis();

    char c = Serial.read();
    if (c == '\n' || c == '\r') {
      if (lineLen > 0) {
        lineBuf[lineLen] = '\0';
        processLine(lineBuf);
        lineLen = 0;
      }
    } else if (lineLen < (sizeof(lineBuf) - 1)) {
      lineBuf[lineLen++] = c;
    }
  }

  // Watchdog: if the browser disconnects (refresh, close, crash),
  // clear the strip after SERIAL_TIMEOUT_MS of silence
  if (everReceivedData && millis() - lastSerialMs > SERIAL_TIMEOUT_MS) {
    fill_solid(leds, NUM_LEDS, CRGB::Black);
    FastLED.show();
    everReceivedData = false;
  }
}
