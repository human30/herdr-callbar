import http.server, json, os, subprocess, sys, tempfile, threading, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "helper"))
from callbar import mac
said = []
PAGE = b"""<!DOCTYPE html><body>hi<script>
const post = v => fetch("/said", {method:"POST", body: JSON.stringify(v)});
(async () => {
  post({ua: navigator.userAgent, secure: isSecureContext, media: !!navigator.mediaDevices, app: !!window.webkit?.messageHandlers?.callbar, vis: document.visibilityState, focus: document.hasFocus()});
  document.addEventListener("visibilitychange", () => post({vis: document.visibilityState}));
  let n = 0, last = performance.now(); setInterval(() => { const now = performance.now(); if (now - last > 1500) post({slow: now - last}); last = now; if (++n % 10 == 0) post({tick: n, vis: document.visibilityState}); }, 500);
  try {
    const sound = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: true, autoGainControl: true}});
    post({got: sound.getAudioTracks().map(t => [t.label, t.readyState, t.muted, JSON.stringify(t.getSettings())])});
    const a = new RTCPeerConnection(), b = new RTCPeerConnection();
    a.onicecandidate = e => e.candidate && b.addIceCandidate(e.candidate); b.onicecandidate = e => e.candidate && a.addIceCandidate(e.candidate);
    b.ontrack = e => { const v = document.createElement("audio"); v.autoplay = true; document.body.append(v); v.srcObject = e.streams[0]; v.play().then(() => post({plays: true}), x => post({plays: String(x)})); };
    sound.getTracks().forEach(t => a.addTrack(t, sound));
    a.createDataChannel("oai-events");
    await a.setLocalDescription(await a.createOffer()); post({sdp: a.localDescription.sdp});
    await b.setRemoteDescription(a.localDescription); await b.setLocalDescription(await b.createAnswer()); await a.setRemoteDescription(b.localDescription);
    setInterval(async () => { const s = [...(await b.getStats()).values()].find(s => s.type == "inbound-rtp") || {}; post({state: b.connectionState, energy: s.totalAudioEnergy, packets: s.packetsReceived}); }, 3000);
  } catch (e) { post({failed: String(e)}); }
})();
</script>"""
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        self.send_response(200); self.send_header("Content-Type", "text/html"); self.end_headers(); self.wfile.write(PAGE)
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        print(f"{time.monotonic()-t0:6.1f}", self.headers.get("X", ""), str(body)[:700], flush=True); said.append(body)
        self.send_response(200); self.end_headers()
s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H); threading.Thread(target=s.serve_forever, daemon=True).start()
d = tempfile.mkdtemp(); f = os.path.join(d, "address"); open(f, "w").write(f"http://127.0.0.1:{s.server_port}/abc/")
for name, extra in (("Mock", ["-DCALLBAR_TEST"]), ("Real", [])):
    t0 = time.monotonic(); app = os.path.join(d, name + ".app"); print("==", name, flush=True)
    try: mac.build(app, *extra)
    except Exception as e: print("BUILD", e); continue
    print("built in", time.monotonic() - t0, mac.is_current(app), mac.build(app))
    t0 = time.monotonic()
    if name == "Mock":
        p = subprocess.Popen([os.path.join(app, "Contents/MacOS/Callbar"), f], env={**os.environ, "CALLBAR_SCRIPT": "/dev/null"})
        time.sleep(25); print("poll", p.poll()); p.terminate()
    else:
        print("launch", mac.launch(f, app)); time.sleep(20)
        print(subprocess.run("ps aux | grep -i callbar | grep -v grep; codesign -dvv %s 2>&1; log show --last 1m --predicate 'subsystem == \"com.apple.TCC\"' 2>/dev/null | grep -i callbar | tail -8" % app, shell=True, capture_output=True).stdout.decode()[-5000:])
