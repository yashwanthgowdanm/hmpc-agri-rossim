"""Films the simulator frame by frame into media/hmpc-robot-demo.mp4.
Needs: pip install playwright, a Chrome or Chromium, and ffmpeg.
  python tools/render_video.py            render everything
  python tools/render_video.py stills     one check frame per scene into /tmp/stills
  python tools/render_video.py 3 4        render only scenes 3 and 4, then join all
"""
import base64, json, os, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT, WORK, FPS, W, HGT = ROOT / "media", Path("/tmp/film"), 30, 1920, 1080
CHROME = os.environ.get("CHROME", "/usr/bin/google-chrome")
bench = json.loads((ROOT / "results" / "benchmark.json").read_text())["scenarios"]["Patchy field with a 12 mm storm, 3 days"]
pct = lambda a, b: round(100 * abs(1 - a / b))
rob, tim = bench["robot"], bench["timer"]
assert rob[7] == min(v[7] for v in bench.values())

# start: hour of day. rate: simulated seconds per film second. cam: [yaw, pitch, dist, x, y, z] from -> to, or follow offsets.
SCENES = [
    dict(sec=6, start=6.60, rate=6, cam=[[-.75, .30, 26, -2, 1.2, 1.5], [-.5, .26, 20, -1.5, 1.4, 1.2]], title="HMPC irrigation robot", cap="A solar rover that waters only the soil that needs it"),
    dict(sec=9, start=5.812, rate=6, follow=[[-1.0, .30, 6.8, 0, .9, 0], [-.6, .36, 6.2, 0, .8, 0]], light=6.9, cap="At dawn it pushes a probe into all 25 cells"),
    dict(sec=9, start=5.99, rate=12, cam=[[-.55, .34, 15, 5.4, .8, 1.0], [-.42, .34, 14, 5.6, .8, 1.0]], card="plan", cap="Every 15 minutes it plans the next 24 hours"),
    dict(sec=10, start=7.05, rate=9, follow=[[-.95, .24, 7.4, .2, 1.0, 0], [-.35, .30, 7.0, 0, .9, 0]], cap="It drives slower to put down more water"),
    dict(sec=10, start=5.95, rate=1350, cam=[[0, 1.35, 23, 2.6, 0, .9], [0, 1.35, 22, 2.6, 0, .7]], heat=1, card="soil", cap="Four hours in ten seconds: dry soil comes up to target"),
    dict(sec=10, start=7.52, rate=8, follow=[[-.6, .28, 8.4, 1.9, 1.1, 0], [-.75, .26, 8.0, 1.9, 1.1, 0]], poke=["cloud", 3.2], card="motor", cap="A cloud cuts the supply voltage. The flow holds"),
    dict(sec=10, start=8.10, rate=12, cam=[[-.6, .34, 22, -2, 1, 1.4], [-.45, .32, 20, -2.6, 1, 2.2]], poke=["rain", 2.2], cap="Rain on the gauge: pump off, back to the dock"),
    dict(sec=11, start=9.4, rate=4, cam=[[-.5, .30, 27, 1.6, .6, 1], [-.42, .30, 26, 1.8, .6, 1]], card="score",
         cap=f"{pct(rob[0], tim[0])}% less water than a timer, and the fewest dry hours of the four"),
    dict(sec=5, start=10.05, rate=4, cam=[[-.5, .26, 20, -1.5, 1.4, 1.2], [-.62, .24, 23, -1.8, 1.8, 1.3]], title="Try your own field", cap="Open index.html and change the crop, soil, weather or controller"),
]
CSS = """#time,aside,#stage header,#views,#poke{display:none!important}#app{display:block}#stage{position:fixed;inset:0;height:100vh!important;z-index:9}
#cap{position:fixed;z-index:20;left:0;bottom:70px;background:#fff;color:#152024;padding:20px 40px 22px 70px;font:600 42px/1.15 Barlow;max-width:1500px}#cap b{display:block;font:700 92px/1 "Barlow Semi Condensed";margin-bottom:12px}
#hud{position:fixed;z-index:20;right:0;top:50px;background:#fff;color:#152024;padding:14px 60px 16px 28px;font:600 30px/1.2 Barlow;font-variant-numeric:tabular-nums;display:flex;gap:34px}#hud span{min-width:118px}
#card{position:fixed;z-index:20;right:60px;top:180px;width:760px;background:#fff;color:#152024;padding:28px 32px 26px;font:500 26px/1.35 Barlow}#card h3{font:700 34px/1.15 "Barlow Semi Condensed";margin:0 0 14px}#card canvas{display:block;width:696px;height:380px}
.r{display:grid;grid-template-columns:172px 1fr 130px;align-items:center;gap:14px;margin:9px 0}.r i{display:block;height:34px}.r b{font-weight:600;text-align:right}.k{display:flex;flex-wrap:wrap;gap:4px 26px;font-size:23px;margin-top:12px}.k i{display:inline-block;width:26px;height:8px;margin-right:9px;vertical-align:middle}"""
JS = r"""
(() => { const S = SIM, H = S.H, C = {timer:'#7a7f86',threshold:'#8a3fb0',paper:'#0b8a6a',robot:'#c93f0d',water:'#0f62c4',sun:'#f2b91d',ink:'#152024',dim:'#516067',line:'#d5dcda'};
 for (const id of ['cap','hud','card']) { const e = document.createElement('div'); e.id = id; document.body.append(e); }
 const cap = document.getElementById('cap'), hud = document.getElementById('hud'), card = document.getElementById('card'); let sc, acc, clock = 0, prev, poked, lab, foll;
 const ease = u => u*u*(3-2*u), mix = (a,b,u) => a.map((v,i) => v+(b[i]-v)*u);
 const ctx = () => { const c = card.querySelector('canvas'); c.width = 696; c.height = 380; const x = c.getContext('2d'); x.font = '500 21px Barlow'; x.lineJoin = 'round'; return x; };
 const path = (x,p,c,w) => { x.strokeStyle=c; x.lineWidth=w; x.beginPath(); p.forEach((q,i)=>i?x.lineTo(...q):x.moveTo(...q)); x.stroke(); };
 const key = a => '<div class="k">'+a.map(([c,t])=>`<span><i style="background:${c}"></i>${t}</span>`).join('')+'</div>';
 const cards = {
  plan(u) { if (!card.innerHTML) card.innerHTML = '<h3>Its plan, right now</h3><canvas></canvas>'+key([[C.robot,'Pumping'],[C.sun,'Expected sun'],[C.ink,'Water shortfall']]); const x = ctx(), p = S.sim.robot.plan, n = Math.max(2, Math.ceil(96*Math.min(1,u*2.2))), X = k => 70+620*k/96, m = 190;
   x.fillStyle = C.sun; x.globalAlpha=.55; x.beginPath(); x.moveTo(X(0),m); for (let k=0;k<n;k++) x.lineTo(X(k), m-170*p.G[k]/900); x.lineTo(X(n-1),m); x.fill(); x.globalAlpha=1; x.fillStyle=C.robot; for (let k=0;k<n;k++) x.fillRect(X(k), m-170*p.q[k]/2.6, 5.4, 170*p.q[k]/2.6);
   const mx = Math.max(6,p.d0), Y = v => 225+100*v/mx; path(x,[[70,Y(0)],[690,Y(0)]],C.line,2); path(x,[[70,Y(p.d0)],...Array.from(p.d).slice(0,n-1).map((v,k)=>[X(k+1),Y(v)])],C.ink,4); x.fillStyle=C.dim; x.textAlign='right'; x.fillText('0',58,Y(0)+7); x.fillText(p.d0.toFixed(0)+' mm',62,Y(p.d0)+7); for (const h of [0,6,12,18,24]) { x.textAlign = h===24?'right':h?'center':'left'; const q=(p.t/3600+h)%24; x.fillText(String(Math.floor(q)).padStart(2,'0')+':'+String(Math.round(q%1*60)).padStart(2,'0'),X(h*4),372); } },
  soil() { if (!card.innerHTML) card.innerHTML = '<h3>Average soil moisture</h3><canvas></canvas>'+key([[C.robot,'Robot'],[C.paper,'Fixed MPC system'],[C.timer,'Timer']]); const x = ctx(), X = h => 78+(h-6)/4*606, Y = v => 335-(v-.19)/.08*300; path(x,[[78,Y(.255)],[684,Y(.255)]],C.line,3); x.fillStyle=C.dim; x.textAlign='right'; x.fillText('25.5%',68,Y(.255)+7); x.fillText('20%',68,Y(.2)+7); x.textAlign='left'; x.fillText('Target',88,Y(.255)-10); for (const h of [6,7,8,9,10]) { x.textAlign=h===10?'right':h===6?'left':'center'; x.fillText('0'.repeat(h<10)+h+':00',X(h),372); }
   for (const k of ['timer','paper','robot']) path(x, S.sim[k].log.filter(l=>l.h>=6).map(l=>[X(l.h),Y(l.th)]), C[k], k==='robot'?6:4); },
  motor(u) { if (!card.innerHTML) { card.innerHTML = '<h3>Pump flow as the voltage drops, 24 V to 17 V</h3><canvas></canvas>'+key([[C.timer,'Standard PI'],[C.paper,'Paper controller'],[C.robot,'With voltage compensation']]); lab = S.labRuns(); } const x = ctx(), T = 6*Math.min(1,u*1.25), X = t => 60+630*t/6, Y = q => 340-310*q/22; x.fillStyle='#e6ebe9'; x.fillRect(X(1),20,X(4)-X(1),320); x.fillStyle=C.dim; x.textAlign='center'; x.fillText('Cloud',X(2.5),325); x.textAlign='right'; x.fillText('15',48,Y(15)+7); x.fillText('0',48,Y(0)); x.textAlign='left'; x.fillText('L/min',4,20); for (const t of [0,2,4,6]) { x.textAlign=t===6?'right':'center'; x.fillText(t+' s',X(t),372); }
   lab.forEach((r,j)=>path(x,r.t.map((t,i)=>[X(t),Y(r.q[i])]).filter((_,i)=>r.t[i]<=T),[C.timer,C.paper,C.robot][j],[11,4,6][j])); },
  score(u) { const B = window.BENCH, K = [['timer','Timer'],['threshold','Threshold'],['paper','Fixed MPC'],['robot','Robot']], g = ease(Math.min(1,u*3)), bars = (j,f) => { const mx = Math.max(...K.map(k=>B[k[0]][j])); return K.map(([k,n])=>`<div class="r"><span>${n}</span><i style="background:${C[k]};width:${100*g*B[k][j]/mx}%"></i><b>${f(B[k][j])}</b></div>`).join(''); };
   card.innerHTML = '<h3>Water pumped in 3 days</h3>'+bars(0,v=>Math.round(v).toLocaleString('en-US')+' L')+'<h3 style="margin-top:22px">Hours an average cell was too dry</h3>'+bars(7,v=>v.toFixed(1)+' h')+`<p style="margin:18px 0 0;font-size:23px;color:${C.dim}">Average of 30 simulated patchy fields with a 12 mm storm. The robot used ${Math.round(100*B.robot[1]/B.paper[1]-100)}% more energy than the fixed MPC system, because it also drives.</p>`; }
 };
 window.filmStart = s => { sc = s; acc = 0; poked = false; foll = null; S.set({}); S.rebuild(Math.round(s.start*3600)); prev = S.pose(); S.heat(!!s.heat); card.innerHTML=''; card.style.display = s.card?'':'none'; cap.innerHTML = (s.title?`<b>${s.title}</b>`:'')+s.cap; };
 window.filmFrame = (f, n) => { const u = f/(n-1), e = ease(u), dt = 1/30; if (f) { acc += sc.rate*dt; clock += dt; }
  if (sc.poke && !poked && f*dt >= sc.poke[1]) { poked = true; H.disturb(S.weather, S.sim.robot.now(), 60, sc.poke[0], 12); }
  while (acc >= 1) { prev = S.pose(); S.tick(); acc--; } const p = S.pose(), L = (a,b)=>a+(b-a)*acc, ps = {x:L(prev.x,p.x),y:L(prev.y,p.y),lat:p.lat,steer:L(prev.steer,p.steer)}, r = S.sim.robot, c = S.scene.cam, w = S.scene.want;
  const k = mix(...(sc.follow||sc.cam), e); if (sc.follow) { const T = [ps.x, -ps.y]; if (!foll) foll = T; foll = foll.map((v,i)=>v+(T[i]-v)*.12); k[3]+=foll[0]; k[5]+=foll[1]; } w.mode='film'; ['yaw','pitch','dist','tx','ty','tz'].forEach((q,i)=>{c[q]=w[q]=k[i];});
  const t0 = r.t; if (sc.light) { const o = r.now, m = Math.round(sc.light*60); r.now = () => m; r.t = sc.light*3600; } S.scene.render(r, ps, clock, dt, {heat:sc.heat, hideCrop:sc.heat, pick:-1}); if (sc.light) { delete r.now; r.t = t0; }
  if (f===0) for (let i=0;i<25;i++) S.scene.render(r, ps, clock, .1, {heat:sc.heat, hideCrop:sc.heat, pick:-1});
  const h = r.t/3600; hud.innerHTML = `<span>${String(Math.floor(h)).padStart(2,'0')}:${String(Math.floor(h%1*60)).padStart(2,'0')}</span><span>${r.Q.toFixed(0)} L/min</span><span>Battery ${Math.round(r.soc*100)}%</span>`; if (sc.card) cards[sc.card](u);
  const q = ease(Math.min(1, f/12)); cap.style.transform = `translateX(${(q-1)*110}%)`; card.style.opacity = q; };
})();"""


def main():
    a = sys.argv[1:]
    stills = a[:1] == ["stills"]
    pick = [int(x) for x in a if x.isdigit()] or range(len(SCENES))
    WORK.mkdir(exist_ok=True); OUT.mkdir(exist_ok=True); Path("/tmp/stills").mkdir(exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
        pg = b.new_page(viewport=dict(width=W, height=HGT)); pg.on("pageerror", lambda e: print("ERR", e))
        pg.add_init_script("window.HMPC_FILM=true;window.BENCH=" + json.dumps(bench))
        pg.goto((ROOT / "index.html").as_uri()); pg.add_style_tag(content=CSS); pg.evaluate(JS); pg.evaluate("document.fonts.load('600 42px Barlow').then(()=>document.fonts.load('500 21px Barlow'))"); pg.evaluate("document.fonts.load('700 92px \"Barlow Semi Condensed\"')")
        cdp = pg.context.new_cdp_session(pg)
        shot = lambda: base64.b64decode(cdp.send("Page.captureScreenshot", dict(format="jpeg", quality=92))["data"])
        for j in pick:
            s = SCENES[j]; n = s["sec"] * FPS; t0 = time.time(); pg.evaluate("s=>filmStart(s)", s)
            if stills:
                m = int(n * .72)
                pg.evaluate("([m,n])=>{const o=SIM.scene.render;SIM.scene.render=()=>{};for(let f=0;f<m-12;f++)filmFrame(f,n);SIM.scene.render=o;for(let f=m-12;f<m;f++)filmFrame(f,n);}", [m, n])
                Path(f"/tmp/stills/{j}.jpg").write_bytes(shot()); print(j, round(time.time() - t0, 1), flush=True); continue
            tmp = WORK / f"{j}.part.mp4"
            ff = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", str(FPS), "-i", "-", "-vf", f"fade=in:0:8,fade=out:{n-8}:8,format=yuv420p", "-c:v", "libx264", "-crf", "20", "-preset", "veryfast", "-r", str(FPS), str(tmp)], stdin=subprocess.PIPE)
            for f in range(n):
                pg.evaluate("([f,n])=>filmFrame(f,n)", [f, n]); ff.stdin.write(shot())
            ff.stdin.close()
            if ff.wait() == 0: tmp.rename(WORK / f"{j}.mp4"); print("scene", j, round(time.time() - t0), "s", flush=True)
        b.close()
    parts = [WORK / f"{j}.mp4" for j in range(len(SCENES))]
    if not stills and all(x.exists() for x in parts):
        (WORK / "list.txt").write_text("".join(f"file '{x}'\n" for x in parts))
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(WORK / "list.txt"), "-c", "copy", "-movflags", "+faststart", str(OUT / "hmpc-robot-demo.mp4")], check=True); print("done")


main()
