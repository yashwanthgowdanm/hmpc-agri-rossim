"""Rebuild the paper's Fig. 3 and print its totals. Run: python python/reproduce_paper.py"""
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

from hmpc import paper_day  # noqa: E402

r = paper_day()
t, m = r["timer"], r["mpc"]
print(f"Timer      {t['L']:6.0f} L  {t['Wh']:5.0f} Wh")
print(f"Paper HMPC {m['L']:6.0f} L  {m['Wh']:5.0f} Wh")
print(f"Saving     {t['L'] - m['L']:6.0f} L ({100 * (1 - m['L'] / t['L']):.0f}%)")
plt.rcParams.update({"font.size": 11, "axes.spines.top": False, "axes.spines.right": False})
fig, ax = plt.subplots(3, 1, figsize=(9, 7.5), sharex=True, constrained_layout=True)
h = [a[0] for a in m["log"]]
ax[0].fill_between(h, [a[3] for a in m["log"]], color="#f2b91d", alpha=.6, lw=0)
ax[0].bar([a[0] for a in m["log"] if a[4]], [900] * 4, width=.24, align="edge", color="#0f62c4", alpha=.8)
ax[0].set_ylabel("Sun, W/m²"); ax[0].text(15.2, 780, "Rain, 5 mm/h", color="#0f62c4")
for q, c, name in ((t, "#7a7f86", "Timer"), (m, "#0b8a6a", "Paper HMPC")):
    ax[1].step(h, [a[2] for a in q["log"]], where="post", color=c, lw=2)
    ax[2].plot(h, [100 * a[1] for a in q["log"]], color=c, lw=2.2)
    ax[2].text(20, 100 * q["log"][80][1] + .6, name, color=c, weight="bold")
ax[1].set_ylabel("Flow, L/min"); ax[2].set_ylabel("Soil moisture, %"); ax[2].set_xlabel("Hour of day")
ax[2].axhline(25.5, color="#999", lw=1, ls=":"); ax[2].text(.2, 25.8, "Target 25.5%", color="#666"); ax[2].set_xticks(range(0, 25, 3)); ax[2].set_xlim(0, 24)
fig.suptitle("The paper's 24 h scenario, rebuilt from its equations", x=.01, ha="left", weight="bold")
out = Path(__file__).resolve().parents[1] / "docs" / "paper_fig3_rebuilt.png"
fig.savefig(out, dpi=130)
print("Wrote", out)
