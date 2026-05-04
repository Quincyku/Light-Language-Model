/*
  Lantern — Light Language Model firmware (ESP32 port)
  Hardware  : ESP32 DevKit V1 (38-pin, ESP-WROOM-32)
  LED strip : 60 WS2812B addressable LEDs on GPIO 13
  Baud rate : 500000  (high rate — needed to update 60 LEDs at animation speed)

  Wiring:
    WS2812B DIN  -> ESP32 GPIO 13   (via 330–470 Ω resistor, optional but recommended)
    WS2812B GND  -> ESP32 GND       (must be common with strip's PSU GND)
    WS2812B 5V   -> external 5V supply.
                    60 LEDs at full white can draw ~3.6 A — make sure the
                    adapter is sized for it (60 mA per LED worst case). At the
                    typical mixed-color brightness this firmware actually uses,
                    expect 0.7–1.3 A average. Do NOT power the strip from the
                    ESP32's 5V/VIN pin.
    1000 µF cap across the strip's 5V/GND near the first pixel.

  Note on logic levels:
    ESP32 outputs 3.3 V data; WS2812B nominally wants ~0.7 × VCC ≈ 3.5 V.
    It usually works, but for reliability use a level shifter (74AHCT125 / SN74LV1T34)
    or power the strip at 4.5 V (e.g. 3× alkaline) to lower its threshold.

  Avoid these pins for DATA_PIN on DevKit V1:
    GPIO 6–11 (SPI flash), GPIO 0/2/12/15 (strapping), GPIO 34–39 (input only).
    Good alternatives: 13, 14, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33.

  Serial protocol (newline-terminated text):
    CLEAR          — zero all LED values AND push to strip (double-shown for noise resilience)
    L{i},{r},{g},{b} — set LED at index i to RGB (0-255 each)
    SHOW           — push buffered values to the physical strip
    TEST           — run self-test (R, G, B, W full-strip, then chase) to find dead pixels
    ORDER{n}       — set channel order at runtime (0=RGB 1=RBG 2=GRB 3=GBR 4=BRG 5=BGR)
    CAL{rGain},{gGain},{bGain} — set per-channel gain in 0–200 (100 = unity)

  Self-test also runs at boot if GPIO 27 is tied to GND.

  Install library: FastLED (Sketch → Include Library → Manage Libraries → "FastLED")
  Board package: "esp32 by Espressif Systems" (Boards Manager).
  Select board: "ESP32 Dev Module" (or "DOIT ESP32 DEVKIT V1"), 500000 baud.
*/

#include <FastLED.h>

#define NUM_LEDS          60
#define DATA_PIN          13
#define TEST_PIN          27   // tie to GND at boot to auto-run self-test
#define TEST_STEP_MS    1500   // dwell time per color in self-test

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
  // The chase pass at the end helps locate the FIRST broken pixel — every LED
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
  // Soft lantern brightness. Range 0–255. ~60 is dim/intimate, ~120 is
  // bright-room, 255 is "office spotlight." Adjust to taste.
  FastLED.setBrightness(160);
  // Cap total strip current so voltage drop along the +5 V rail can't brown
  // out the far end of the strip. Symptom of brownout: bottom of strip is
  // correct, middle shifts colors (green-for-blue, etc.), top goes dark —
  // because undervolted pixels can no longer cleanly re-emit the data
  // signal, so downstream bits get mistimed. FastLED will auto-scale all
  // outputs to stay under this budget. Raise once you've added power
  // injection at the far end of the strip.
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
    // pixel that misread the first one. (ESP32 3.3 V data into a 5 V strip
    // is right at the chip's logic threshold, so glitches are more likely
    // here than on a 5 V Pro Micro — a level shifter is the durable fix.)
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
