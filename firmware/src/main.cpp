// HMPC irrigation robot, ESP32.
//   Core 0: pump loop, 1 kHz.   Core 1: mission every 100 ms, soil observer every minute, supervisor every 15 min.
// Wi-Fi stays off: nothing here needs a network, and it would disturb core 0.
//
// STATUS: the control maths in hmpc_core.h is tested on a PC. This file has not run on hardware.
// Bench-test it with the wheels off the ground and the pump in a bucket.
//
// Wheel and steering controller, UART 115200, one line each way:
//   to it:   "V <vx m/s> <vy m/s>\n" every 100 ms. It must stop by itself after 300 ms of silence.
//   from it: "P <x m> <y m> <fix 0|1>\n", position from odometry corrected at the bed-end tags.
#include <Arduino.h>
#include <DHT.h>
#include <initializer_list>
#include "config.h"
#include "hmpc_core.h"
using namespace hmpc;

static DHT dht(PIN_DHT, DHT22);
static Mpc mpc;
static Observer soil;
static volatile float flowRef = 0, busV = 0, flowLpm = 0;       // shared between cores; 32-bit writes are atomic
static volatile bool faultStop = false;
static volatile uint32_t flowPulses = 0, rainTips = 0;
static void IRAM_ATTR onFlow() { flowPulses = flowPulses + 1; }
static void IRAM_ATTR onRain() { static uint32_t last = 0; const uint32_t t = millis(); if (t - last > 150) { rainTips = rainTips + 1; last = t; } }
static float volts(int pin) { return analogReadMilliVolts(pin) / 1000.0f; }

// ---------------- core 0: pump ----------------
static void pumpTask(void *) {
  Pump p; float duty = 0; TickType_t wake = xTaskGetTickCount(); uint32_t dryMs = 0;
  for (;;) {
    vTaskDelayUntil(&wake, 1);                                    // FreeRTOS tick is 1 ms on the Arduino core
    const float vb = volts(PIN_VBUS) * VBUS_SCALE, vm = volts(PIN_VMOTOR) * VMOTOR_SCALE, i = fmaxf(0, (volts(PIN_IMOTOR) - I_OFFSET_V) * I_SCALE);
    busV = vb;
    const bool estop = digitalRead(PIN_ESTOP) == HIGH;
    if (estop || i > 12.0f) faultStop = true;                     // latched until power-cycle
    const float ref = faultStop ? 0 : flowRef;
    if (ref <= 0) { p.reset(); duty = 0; dryMs = 0; }
    else { duty = p.step(ref, p.speed(vm, i), i, vb); dryMs = flowLpm < 0.2f * ref ? dryMs + 1 : 0; if (dryMs > 8000) faultStop = true; }   // running dry or burst hose
    digitalWrite(PIN_PUMP_EN, ref > 0);
    ledcWrite(0, (uint32_t)(duty * 1023));
  }
}

// ---------------- core 1: mission ----------------
enum Mode { DOCKED, SURVEY, WATERING, HOMING, CHARGING, FAULT };
struct Leg { float x, y; int dip, water; };
static Leg legs[48]; static int nLegs = 0, leg = 0;
static Mode mode = DOCKED;
static float px = DOCK_X, py = HEAD_Y, credit = 0, rainAhead = 0, sunNow = 0, tNow = 25, rhNow = 50, tMax = 32, tMin = 18, rainRate = 0, legDepth = -1;
static bool posFix = false; static uint32_t lastPos = 0, dipUntil = 0; static int surveyedDay = -1;

static float hourNow() { return START_HOUR + millis() / 3.6e6f; }
static int dayNow() { return (int)(hourNow() / 24); }
static void add(float x, float y, int dip = -1, int water = -1) { if (nLegs < 48) legs[nLegs++] = {x, y, dip, water}; }
static void clearLegs() { nLegs = leg = 0; legDepth = -1; }
static void drive(float vx, float vy) { Serial2.printf("V %.3f %.3f\n", vx, vy); }
static float needMm(int z) { return soil.pond[z] > 2 ? 0 : fmaxf(0, (TARGET - soil.th[z]) * ZR - soil.pond[z]) - fminf(rainAhead, 10); }
static float battery() { return clampf((busV - BAT_EMPTY_V) / (BAT_FULL_V - BAT_EMPTY_V), 0, 1); }   // rough; a coulomb counter is better

static void readDriveUart() {
  static char buf[64]; static int n = 0;
  while (Serial2.available()) {
    const char c = Serial2.read();
    if (c == '\n') { buf[n] = 0; n = 0; float x, y; int f; if (sscanf(buf, "P %f %f %d", &x, &y, &f) == 3) { px = x; py = y; posFix = f; lastPos = millis(); } }
    else if (n < 63) buf[n++] = c;
  }
}

static void supervise() {
  const float h0 = hourNow(), day = CROP_DAY_AT_START + dayNow(); float d0 = 0; rainAhead = 0;
  for (int z = 0; z < NZ; z++) d0 += fmaxf(0, (TARGET - soil.th[z]) * ZR - soil.pond[z]) / NZ;
  const float ea = satVp(tMin);                                   // dew point close to the night low
  for (int k = 0; k < N; k++) {
    const float h = fmodf(h0 + (k + 0.5f) / 4, 24), s = h > 6 && h < 18 ? sinf(PI * (h - 6) / 12) : 0;
    const float t = (tMax + tMin) / 2 + (tMax - tMin) / 2 * cosf(2 * PI * (h - 15) / 24);
    mpc.sun[k] = k ? PEAK_SUN * s * 0.9f : sunNow;
    mpc.etc[k] = kc(CROPS[CROP], day + k / 96) * et0(mpc.sun[k], t, clampf(100 * ea / satVp(t), 5, 100), WIND, 0.9f) * 0.25f;
    mpc.rain[k] = 0;                                              // put a barometer or forecast estimate here, mm per step
    rainAhead += mpc.rain[k];
    mpc.qmax[k] = (k == 0 && rainRate > 0.5f) || mpc.rain[k] > 0.1f ? 0 : QMAX * 15 / AREA * 0.8f;
  }
  mpc.shift();
  const uint32_t t0 = micros(); const float q = mpc.solve(d0);
  credit = clampf(credit, -40, 60) + q * AREA; if (q < 1e-3f && credit > 0) credit = 0;
  Serial.printf("[mpc] short %.1f mm, pump %.1f L now, solved in %lu us\n", d0, q * AREA, (unsigned long)(micros() - t0));
}

static void goHome(Mode m) { clearLegs(); if (py > HEAD_Y + 0.05f) add(px, HEAD_Y); add(DOCK_X, HEAD_Y); mode = m; }
static void choose() {
  const float h = fmodf(hourNow(), 24); const int d = dayNow(); clearLegs();
  if (rainRate > 0.5f) { surveyedDay = d - 1; goHome(HOMING); return; }
  if (battery() < BAT_LOW || (mode == CHARGING && battery() < BAT_RESUME)) { goHome(CHARGING); return; }
  if (surveyedDay < d && h >= 5.75f && h < 18) {
    surveyedDay = d; mode = SURVEY; if (py > HEAD_Y + 0.05f) add(px, HEAD_Y);
    for (int b = 0; b < BEDS; b++) { add(bedX(b), HEAD_Y); for (int c = 0; c < CELLS; c++) add(bedX(b), cellY(c), b * CELLS + c); add(bedX(b), HEAD_Y); }
    return;
  }
  if (surveyedDay == d && credit > 5) {
    float need[NZ]; for (int z = 0; z < NZ; z++) need[z] = needMm(z);
    const int b = pickBed(need, px, py, QMAX, SPEED, PASS_MM);
    if (b >= 0) {
      mode = WATERING; if (py > HEAD_Y + 0.05f) add(px, HEAD_Y); add(bedX(b), HEAD_Y);
      for (int c = CELLS - 1; c >= 0; c--) if (need[b * CELLS + c] >= MIN_PASS) { add(bedX(b), cellY(c) + 1); add(bedX(b), cellY(c) - 1, -1, b * CELLS + c); }
      add(bedX(b), HEAD_Y); return;
    }
  }
  if (fabsf(px - DOCK_X) > 0.1f || py > HEAD_Y + 0.1f) goHome(HOMING); else mode = DOCKED;
}

static void missionStep(float dt) {                               // every 100 ms
  // No position yet, position lost, or a latched fault: pump off, wheels stopped.
  if (faultStop || lastPos == 0 || millis() - lastPos > 1000) { flowRef = 0; drive(0, 0); mode = FAULT; return; }
  if (mode == FAULT) { clearLegs(); mode = DOCKED; }              // position is back: plan again
  if (!posFix && mode == DOCKED) { drive(0, 0); return; }         // leave the dock only with a tag in view
  if (rainRate > 0.5f && (mode == SURVEY || mode == WATERING)) { flowRef = 0; choose(); }
  if (dipUntil) {                                                 // probe is in the soil
    drive(0, 0); if (millis() < dipUntil) return;
    const float v = volts(PIN_SOIL), y = SOIL_DRY + (SOIL_DRY_V - v) / (SOIL_DRY_V - SOIL_WET_V) * (SOIL_WET - SOIL_DRY);
    if (!soil.measure(legs[leg].dip, y, 0.01f)) Serial.println("[probe] reading rejected");
    digitalWrite(PIN_PROBE_DOWN, LOW); digitalWrite(PIN_PROBE_UP, HIGH); delay(1500); digitalWrite(PIN_PROBE_UP, LOW); dipUntil = 0; leg++; return;
  }
  if (leg >= nLegs) { flowRef = 0; drive(0, 0); choose(); return; }
  const Leg &g = legs[leg]; const float dx = g.x - px, dy = g.y - py; float v = SPEED;
  if (g.water >= 0) {
    if (legDepth < 0) legDepth = fminf(needMm(g.water), PASS_MM);
    if (legDepth < 0.5f || credit < -20) { flowRef = 0; legDepth = -1; leg++; return; }
    flowRef = QMAX; v = wateringSpeed(fmaxf(flowLpm, 5), legDepth, SPEED);                     // measured flow sets the speed
    const float l = flowLpm / 60 * dt; soil.pond[g.water] += l / CELL_AREA; credit -= l;
  } else flowRef = 0;
  if (fabsf(dx) + fabsf(dy) < 0.04f) { legDepth = -1; if (g.dip >= 0) { drive(0, 0); digitalWrite(PIN_PROBE_DOWN, HIGH); dipUntil = millis() + 6000; } else leg++; return; }
  // Never sideways inside a bed: move in x only on the headland, otherwise only trim the lane offset.
  if (py < HEAD_Y + 0.15f && fabsf(dx) > 0.04f) drive(clampf(dx * 1.5f, -v, v), 0);
  else drive(clampf(dx * 0.5f, -0.05f, 0.05f), clampf(dy * 1.5f, -v, v));
}

static void minuteStep() {
  static uint32_t tips = 0; const uint32_t r = rainTips; rainRate = 0.7f * rainRate + 0.3f * (r - tips) * RAIN_MM_PER_TIP * 60; tips = r; if (rainRate < 0.05f) rainRate = 0;
  const float t = dht.readTemperature(), rh = dht.readHumidity(); if (!isnan(t)) tNow = t; if (!isnan(rh)) rhNow = rh;
  tMax += (fmaxf(tNow, tMax) - tMax) * 0.2f - 0.0007f; tMin += (fminf(tNow, tMin) - tMin) * 0.2f + 0.0007f;   // slow daily extremes
  const float s = fmodf(hourNow(), 24), clear = s > 7 && s < 17 ? sunNow / (PEAK_SUN * sinf(PI * (s - 6) / 12)) : 0.7f;
  soil.minute(LOAM, CROPS[CROP].p, kc(CROPS[CROP], CROP_DAY_AT_START + dayNow()) * et0(sunNow, tNow, rhNow, WIND, clear), rainRate);
  Serial.printf("[state] mode %d at %.2f,%.2f bat %.0f%% sun %.0f flow %.1f rain %.1f\n", mode, px, py, battery() * 100, sunNow, flowLpm, rainRate);
}

void setup() {
  Serial.begin(115200); Serial2.begin(115200, SERIAL_8N1, PIN_DRIVE_RX, PIN_DRIVE_TX);
  pinMode(PIN_ESTOP, INPUT_PULLUP); pinMode(PIN_FLOW, INPUT_PULLUP); pinMode(PIN_RAIN, INPUT_PULLUP);
  for (int p : {PIN_PUMP_EN, PIN_PROBE_DOWN, PIN_PROBE_UP, PIN_LED}) { pinMode(p, OUTPUT); digitalWrite(p, LOW); }
  ledcSetup(0, 20000, 10); ledcAttachPin(PIN_PUMP_PWM, 0); ledcWrite(0, 0);
  attachInterrupt(digitalPinToInterrupt(PIN_FLOW), onFlow, RISING); attachInterrupt(digitalPinToInterrupt(PIN_RAIN), onRain, FALLING);
  dht.begin(); soil.init(0.20f);
  xTaskCreatePinnedToCore(pumpTask, "pump", 4096, nullptr, configMAX_PRIORITIES - 2, nullptr, 0);
}

void loop() {                                                     // Arduino runs loop() on core 1
  static uint32_t next = 0, n = 0, pulses = 0; if ((int32_t)(millis() - next) < 0) { delay(1); return; } next = millis() + 100;
  readDriveUart(); sunNow = volts(PIN_SUN) * SUN_SCALE;
  if (n % 5 == 0) { const uint32_t p = flowPulses; flowLpm = 0.5f * flowLpm + 0.5f * (p - pulses) / FLOW_PULSES_PER_L * 120; pulses = p; }   // 0.5 s window
  if (n % 600 == 0) minuteStep();
  if (n % 9000 == 0) supervise();
  missionStep(0.1f); digitalWrite(PIN_LED, mode == FAULT ? (n / 2) % 2 : mode != DOCKED); n++;
}
