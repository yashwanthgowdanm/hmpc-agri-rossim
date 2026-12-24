// Pins and calibration for an ESP32-WROOM dev board. Change these to match your wiring.
#pragma once
// ADC1 only
constexpr int PIN_VBUS = 36, PIN_VMOTOR = 39, PIN_IMOTOR = 34, PIN_SOIL = 35, PIN_SUN = 32;
constexpr int PIN_PUMP_PWM = 25, PIN_PUMP_EN = 26, PIN_FLOW = 27, PIN_RAIN = 14, PIN_ESTOP = 33;  // ESTOP: normally closed to GND, open = stop
constexpr int PIN_DHT = 4, PIN_PROBE_DOWN = 18, PIN_PROBE_UP = 19, PIN_LED = 2;
constexpr int PIN_DRIVE_RX = 16, PIN_DRIVE_TX = 17;      // UART to the wheel and steering controller
constexpr float VBUS_SCALE = 11.0f, VMOTOR_SCALE = 11.0f;            // 100k / 10k dividers
constexpr float I_OFFSET_V = 1.65f, I_SCALE = 5.0f;                  // current sensor, A per V
constexpr float SUN_SCALE = 400.0f;                                  // W/m2 per V
constexpr float SOIL_DRY_V = 2.60f, SOIL_WET_V = 1.10f, SOIL_DRY = 0.05f, SOIL_WET = 0.45f;  // calibrate in your soil
constexpr float FLOW_PULSES_PER_L = 450.0f, RAIN_MM_PER_TIP = 0.2f;
constexpr float BAT_EMPTY_V = 22.0f, BAT_FULL_V = 27.0f, BAT_LOW = 0.20f, BAT_RESUME = 0.35f;
// Field
constexpr int CROP = 0, CROP_DAY_AT_START = 45;          // 0 = maize, see CROPS in hmpc_core.h
constexpr float WIND = 2.0f, TARGET = 0.255f, QMAX = 20.0f, SPEED = 0.35f, PASS_MM = 8.0f, PEAK_SUN = 800.0f;
constexpr float DOCK_X = -7.6f;
constexpr int START_HOUR = 5;                            // clock hour at power-up; fit an RTC for real use
