# HMPC irrigation robot

A solar rover that surveys a small field, plans its watering a day ahead, and drives bed by bed putting water only where the soil needs it. This repository holds the live simulator, the controller in three languages, and the checks that keep them in agreement.

**Live simulator:** `https://YOUR-USERNAME.github.io/hmpc-irrigation-robot/` (replace this line after you turn on Pages)

[![Watch the demo](media/preview.gif)](media/hmpc-robot-demo.mp4)

> This is a simulation. The control maths is tested on a PC. No part of it has run on a physical robot yet.

## Try it

Open `index.html`. It works by double-clicking, with no server, build step or internet connection. You can:

- change the crop, soil, weather, storm, battery, panel, pump and every controller weight
- send a cloud, make it rain, break the soil probe or clog the filter while it runs
- see the 24-hour plan, and what the robot believes about the soil next to what is true
- test the pump controller against a voltage drop in 0.1 ms steps
- compare four controllers on the same field: a timer, a moisture threshold, the paper's HMPC, and the robot
- copy a link that opens your exact setup for someone else

## Put it online

1. Create a **public** repository on GitHub named `hmpc-irrigation-robot`.
2. Choose **Add file → Upload files**, drag in everything inside this folder, and commit. `index.html` must sit at the top level.
3. Open **Settings → Pages**. Under **Source** pick **Deploy from a branch**, then branch `main` and folder `/ (root)`, and save.
4. The link appears on that page once the first deployment finishes.

Folders that start with a dot, such as `.github`, are hidden on macOS and may be skipped when you drag. The site works without them; they only add the automatic tests. `git push` brings everything.

## How it works

| Layer | Runs every | Job |
|---|---|---|
| Supervisor | 15 min | Crop water use from FAO-56 Penman-Monteith, then a 24 h plan that weighs dry soil against pumping in weak sun, with room left for likely rain |
| Mission | 1 s in simulation, 0.1 s on the ESP32 | Picks the bed that gets most water for the time spent, waters on the way back so the hose stays off wet soil, sets depth by driving speed |
| Pump | 1 ms | Feedforward + PI, a load observer, and compensation for the measured supply voltage |

## Results

Mean of 30 random fields per scenario, from `node tools/benchmark.js`. Full table: [`results/benchmark.csv`](results/benchmark.csv).

| Scenario | Controller | Water pumped, L | Lost to drainage and runoff, L | Driest cell | Evenness | Energy, Wh |
|---|---|--:|--:|--:|--:|--:|
| Paper day, 1 day | Timer | 7,200 | 840 | 32.1% | 98.5% | 454 |
|  | Threshold | 2,872 | 1 | 24.4% | 97.0% | 181 |
|  | Paper HMPC, fixed | 3,144 | 3 | 24.9% | 97.0% | 201 |
|  | **Robot** | 2,742 | 4 | 24.4% | 97.5% | 270 |
| Patchy field with a 12 mm storm, 3 days | Timer | 21,600 | 11,386 | 40.6% | 99.6% | 1,361 |
|  | Threshold | 2,978 | 127 | 23.3% | 94.8% | 188 |
|  | Paper HMPC, fixed | 3,563 | 256 | 24.2% | 95.4% | 236 |
|  | **Robot** | 3,079 | 47 | 25.2% | 97.9% | 376 |
| Hot and dry, 7 days | Timer | 50,400 | 36,742 | 41.1% | 99.9% | 3,175 |
|  | Threshold | 5,408 | 1 | 22.8% | 96.6% | 341 |
|  | Paper HMPC, fixed | 6,003 | 4 | 24.0% | 96.8% | 447 |
|  | **Robot** | 5,679 | 4 | 24.3% | 98.6% | 858 |
| Clay with a 25 mm/h cloudburst, 3 days | Timer | 21,600 | 13,421 | 47.9% | 100.0% | 1,361 |
|  | Threshold | 2,408 | 1,683 | 31.4% | 97.8% | 152 |
|  | Paper HMPC, fixed | 2,966 | 1,899 | 32.0% | 97.9% | 187 |
|  | **Robot** | 2,197 | 1,621 | 31.4% | 98.2% | 321 |

How to read this fairly:

- Almost any feedback controller beats the timer by a wide margin, because the timer pumps 72 mm a day.
- Against a simple moisture threshold the robot roughly **ties** on water. What it adds is a more even field, and wetter dry spots when the field is patchy or the run is long.
- "Water pumped" flatters whoever ends with drier soil, so the table also shows what was lost for good.
- The robot uses more energy than the fixed systems because it drives. In these runs its own panel covers that.

## Files

| Path | What it is |
|---|---|
| `index.html`, `css/`, `js/app.js`, `js/scene.js` | The simulator page and 3D view |
| `js/engine.js` | All of the simulation; also runs in Node |
| `python/` | Reference controller, plus `reproduce_paper.py`, which rebuilds the paper's Fig. 3 |
| `firmware/` | ESP32 program; `include/hmpc_core.h` is the tested controller core |
| `docs/REVIEW.md` | What was checked in the paper, what was upgraded, every assumption |
| `docs/HARDWARE.md` | Parts, wiring, and the order to build and test in |
| `tools/` | Benchmark and video renderer |

## MATLAB version

[`matlab/`](matlab/) holds the original MATLAB simulation of the hierarchical MPC irrigation controller, with the paper and result plots. Start with `Run_Simulation_Main.m`. It has [its own README](matlab/README.md).

## Run the checks

```bash
node tests/make_vectors.js && node --test tests/engine.test.js
pip install -r python/requirements.txt && cd python && python -m pytest && python reproduce_paper.py && cd ..
g++ -std=c++17 -O2 -Ifirmware/include firmware/test/test_core.cpp -o test_core && ./test_core tests/vectors.txt
```

## Credits

Controller concept and paper: Yashwanth Gowda. The inner-loop motor controller comes from MAE 506 Team 15 (Yashwanth, Ankur, Anudeep, Kapish) with guidance from Prof. Zhe Xu. Crop coefficients and the evapotranspiration method: R. G. Allen et al., FAO Irrigation and Drainage Paper 56. 3D by [three.js](https://threejs.org) (MIT). Barlow typeface (SIL Open Font License).
