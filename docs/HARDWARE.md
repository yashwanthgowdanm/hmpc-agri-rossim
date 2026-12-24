# Building it

A starting design, not a tested one. Sizes match the simulator's defaults.

## Main parts

| Part | Size used in the simulator | Why |
|---|---|---|
| Frame | 2.0 m track, 1.4 m clearance, about 60 kg | Wheels run in the furrows, crop passes underneath |
| Wheels | 4 driven, 4 steered | Turns wheels 90° and moves sideways on the headland, so the hose never twists |
| Solar panel | 200 W, 24 V | Also shades the electronics |
| Battery | 24 V, 20 Ah (480 Wh) LiFePO4 with its own protection board | Holds the bus steady through clouds |
| Pump | 24 V DC, 20 L/min, about 1.5 bar, filtered inlet | The paper's pump |
| Water supply | Header tank, hose and reel at the dock | A 20 L/min flow is too much to carry on board |
| Controller | ESP32-WROOM | Core 0 runs the pump loop, core 1 the planning |
| Pump driver | 24 V, 20 A, 20 kHz PWM | |
| Wheel and steering controller | Any with a serial port | Protocol is at the top of `firmware/src/main.cpp` |
| Position | Wheel odometry plus a downward or forward camera reading tags at the bed ends | Keeps the paper's no-GPS goal |

## Sensors and pins

| Signal | Pin | Note |
|---|---|---|
| Bus voltage | 36 | 100k / 10k divider |
| Motor voltage | 39 | Same divider, plus an RC filter near 1 kHz |
| Motor current | 34 | Hall sensor centred on 1.65 V |
| Soil probe | 35 | Capacitive, on a 12 V linear actuator (pins 18 and 19 drive it) |
| Sun sensor | 32 | Small pyranometer or a calibrated photodiode |
| Pump PWM, enable | 25, 26 | |
| Flow meter | 27 | About 450 pulses per litre |
| Rain gauge | 14 | 0.2 mm tipping bucket |
| Emergency stop | 33 | Normally closed. Must also cut motor power directly, not only through software |
| DHT22 | 4 | Temperature and humidity |

**A detail the paper misses:** a Hall flow meter gives about 150 pulses a second at 20 L/min, one every 7 ms. That cannot feed a 1 kHz loop. The firmware estimates pump speed from back-EMF (motor voltage and current) and uses the flow meter for metering and for spotting a dry pump or burst hose.

## Build and test in this order

1. **Core on a PC.** Run the C++ check in the README.
2. **Pump in a bucket.** Measure R, Ke and flow per rad/s, put them in `Pump`, then drop the supply voltage and compare with the Pump tab.
3. **Sensors.** Calibrate the soil probe in your own soil, dry and wet.
4. **Wheels off the ground.** Check that the emergency stop, a pulled serial cable and a lost position each stop everything.
5. **Dry run on bare ground**, no crop, someone holding the emergency stop.
6. **One bed with water**, catch cups under the boom, compare depth with the plan.

## Safety

- Fuse the battery at its terminal and use a proper LiFePO4 charger.
- Keep people and animals out of the plot while it moves, and add bump or proximity sensing before running it unattended. The firmware has neither yet.
- Fit a backflow preventer if the supply is shared with drinking water.
- Add an RTC. The firmware assumes 05:00 at power-up.
- `firmware/src/main.cpp` has passed a syntax check only. It has not been compiled with the ESP32 toolchain or run on a board.
