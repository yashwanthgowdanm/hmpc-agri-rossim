// PC test: g++ -std=c++17 -O2 -Wall -Wextra -Ifirmware/include firmware/test/test_core.cpp -o /tmp/t && /tmp/t tests/vectors.txt
#include "hmpc_core.h"
#include <cstdio>
#include <fstream>
#include <sstream>
#include <string>
using namespace hmpc;
int main(int argc, char **argv) {
  std::ifstream f(argc > 1 ? argv[1] : "tests/vectors.txt"); std::string line; int n = 0, bad = 0, mode = 0; Pump pump; static Mpc m;
  auto chk = [&](const char *w, double a, double b, double tol) { n++; if (!(fabs(a - b) <= tol)) { bad++; printf("FAIL %s: %g vs %g\n", w, a, b); } };
  while (std::getline(f, line)) {
    std::istringstream s(line); std::string k; s >> k; double a[8];
    if (k == "E") { for (int i = 0; i < 6; i++) s >> a[i]; chk("et0", et0(a[0], a[1], a[2], a[3], a[4]), a[5], 1e-5); }
    if (k == "K") { for (int i = 0; i < 3; i++) s >> a[i]; chk("kc", kc(CROPS[(int)a[0]], a[1]), a[2], 1e-5); }
    if (k == "M") {
      double d0, w1, w2, v; s >> d0 >> w1 >> w2; m.w1 = w1; m.w2 = w2;
      for (float *p : {m.etc, m.rain, m.sun, m.qmax}) for (int i = 0; i < N; i++) { s >> v; p[i] = v; }
      for (float &q : m.q) q = 0;
      m.solve(d0); double e = 0; for (int i = 0; i < N; i++) { s >> v; e = fmax(e, fabs(v - m.q[i])); } chk("mpc worst step, mm", e, 0, 0.03);
    }
    if (k == "B") { float nd[NZ]; double v; for (float &q : nd) { s >> v; q = v; } for (int i = 0; i < 3; i++) s >> a[i]; chk("bed", pickBed(nd, a[0], a[1], 20, .35f, 8), a[2], 0); }
    if (k == "R") { s >> mode; pump = Pump(); }
    if (k == "L") { for (int i = 0; i < 5; i++) s >> a[i]; chk("duty", pump.stepW(a[0], a[1], a[2], a[3], 1e-3f, mode), a[4], 1e-4); }
  }
  printf("%d checks, %d failed\n", n, bad); return bad || n < 200;
}
