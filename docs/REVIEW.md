# Paper review and upgrade notes

Rebuild it yourself with `python python/reproduce_paper.py`.

![Rebuilt Fig. 3](paper_fig3_rebuilt.png)

## What holds up

- The scenario rebuilds from the equations. My version of the paper's controller pumps 3,285 L against the timer's 7,200 L.
- The unit handling in eq. 4 and the 85% target (0.255) are consistent with Table I.
- Eq. 6 is the FAO-56 form. This repo's version returns 0.63 mm/h for FAO-56 Example 19, the published answer.

## What to fix before publishing the paper

1. **57% and 4,110 L do not match each other.** Reading the flow trace in Fig. 3 at each 15 min step gives about 3,315 L for the MPC. The timer trace is on at both 09:00 and 17:00, which is 33 steps or 7,425 L. The difference is exactly 4,110 L, but that is **55%**, not 57%. Dividing 4,110 by 7,200 gives 57%. Use one timer total throughout. With a strict 8-hour timer (7,200 L), the saving is about 3,900 L, or 54%.
2. **The timer is an easy opponent.** It applies 72 mm a day to a crop using a few mm. Add a moisture-threshold baseline. In this simulation a plain threshold uses slightly *less* water than the MPC.
3. **"400,000 L per day per hectare" is a first-day number.** About 3,000 L of the first day is a one-off refill from 20% to 25.5%, and the timer's figure repeats only because it keeps overwatering. Report several days.
4. **Evapotranspiration looks nearly absent in Fig. 3.** The timer's soil rises at close to the pumping rate, and the small loss matches drainage alone. Check the units of ETc in the original script.
5. **Pumping happens in weak sun.** The cost function is meant to shift load to midday, yet the main run is 06:30 to 09:00. With the soil that dry, the tracking term wins. This is reasonable agronomy, but the text says the opposite.
6. **The rain rule is reactive.** The introduction criticises threshold systems for ignoring rain "in the next hour"; eq. 10 also waits until rain is falling, and the optimiser looks one step ahead.
7. **Eq. 11 does not contain the bus voltage.** If the output is a PWM duty cycle, a cloud lowers the motor voltage and the flow sags just as it does with plain PI, until the integrator catches up. "Millisecond-level" rejection and a 1.2 s rise time also need reconciling.
8. **Eq. 5 drains at any moisture.** Free drainage should stop near field capacity.
9. **Text slips.** Table II has no values in the Word file, one cross-reference prints as "Fig. ??", stray `**` marks remain around three numbers, and the abstract says Penman-Monteith while the method uses Hargreaves-Samani. Reference 3 is cited for the soil bucket model but is an MPC textbook.

## What was upgraded

| Paper | Here |
|---|---|
| Fixed pump, whole field gets the same water | Rover carries the pump, controller, battery and panel; 25 cells are treated separately |
| One-step search | 24 h receding horizon, 96 steps, solved by projected gradient. Cost within 0.5% of an independent SciPy solver |
| Stops when rain falls | Also leaves room for likely rain, scaled by how far you trust it |
| Hargreaves-Samani | Hourly Penman-Monteith from the sensors already on the parts list, with a default wind speed |
| One soil probe | Probe dips in every cell plus a Kalman observer per cell, which also rejects impossible readings |
| Feedforward + PI | Adds a load-torque observer and division by the measured bus voltage |
| Drainage always on | Drainage above field capacity, finite infiltration, ponding and runoff |
| "Battery status check" box | Battery, panel, driving and pump energy are all modelled |

The paper's system stays in the simulator unchanged in principle, as "Paper HMPC". Two of its numbers were never published, so they are my choices: the weights (w1 = 10,000 and w2 = 1, with flow in L/min and sun in W/m²), and a rule that it pumps only above 100 W/m², which matches its 06:30 start.

## Assumptions

Not in the paper, and chosen by me:

- **Motor:** L 1.5 mH, J 0.0015 kg·m², B 0.0002, Ke = Kt, load torque 0.509 + 3.7e-6·ω² N·m, 0.2 L/min per rad/s. Tuned so 20 and 15 L/min draw the power implied by the paper's energy totals. Gains Kp 0.01, Ki 0.11. The start-up gain from feedforward is therefore illustrative: 1.8 s here against 3.8 s to reach 90% flow, where the paper reports 1.2 s against 3.0 s rise time.
- **Soil:** infiltration at the middle of FAO's ranges (25, 15, 7.5 mm/h). Drainage rates, field-capacity values for sandy and clay loam, and the 10 mm the furrow dikes can hold are typical values.
- **Paper scenario drainage:** 0.0035 per hour, read from the night-time slope in Fig. 3.
- **Rover:** about 60 kg, 12 W plus 55 W per m/s to drive, 6 W electronics, 8 s per probe dip, 1.4 m clearance.
- **Rain look-ahead:** the simulated future, scaled by your reliability setting. It never raises a false alarm, so it is optimistic.
- **Fixed systems:** perfectly even sprinklers and no wind drift, which favours them.
- **Growth-stage lengths:** typical FAO-56 Table 11 values. Check them against your region.

## Known limits

- Maize outgrows the 1.4 m frame at about day 52. The page warns when this happens.
- Runoff and drainage leave the plot; water never moves between cells.
- Positioning is a simple slip-and-correct model, not a full navigation simulation.
