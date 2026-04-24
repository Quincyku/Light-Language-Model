/*
  Lantern — Light Language Model firmware
  Hardware : Arduino Pro Micro
  LED strip : 15 WS2812B addressable LEDs on pin 6
  Baud rate : 115200

  Serial protocol (newline-terminated text):
    CLEAR          — zero all LED values (does not update strip yet)
    L{i},{r},{g},{b} — set LED at index i to RGB (0-255 each)
    SHOW           — push buffered values to the physical strip

  Install library: FastLED (Sketch → Include Library → Manage Libraries → "FastLED")
*/

#include <FastLED.h>

#define NUM_LEDS  15
#define DATA_PIN   6

CRGB leds[NUM_LEDS];

// Serial line buffer
static char lineBuf[64];
static uint8_t lineLen = 0;

// Watchdog: clear strip if no data arrives for this many ms
#define SERIAL_TIMEOUT_MS 5000
static unsigned long lastSerialMs = 0;
static bool everReceivedData = false;

void setup() {
  FastLED.addLeds<WS2812B, DATA_PIN, GRB>(leds, NUM_LEDS);
  FastLED.setBrightness(255);
  fill_solid(leds, NUM_LEDS, CRGB::Black);
  FastLED.show();
  Serial.begin(115200);
}

void processLine(char* line) {
  if (strcmp(line, "CLEAR") == 0) {
    fill_solid(leds, NUM_LEDS, CRGB::Black);
    return;
  }

  if (strcmp(line, "SHOW") == 0) {
    FastLED.show();
    return;
  }

  // Expect: L{index},{r},{g},{b}
  if (line[0] == 'L') {
    int index, r, g, b;
    if (sscanf(line + 1, "%d,%d,%d,%d", &index, &r, &g, &b) == 4) {
      if (index >= 0 && index < NUM_LEDS) {
        leds[index] = CRGB(
          constrain(r, 0, 255),
          constrain(g, 0, 255),
          constrain(b, 0, 255)
        );
      }
    }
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
