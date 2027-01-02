// Two pages in one Chrome: Callbar's own tab, and the far end of the call that plays ChatGPT.
// Usage: node browser.mjs <page url>. Talks to the test over HTTP on the port that it prints.
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { execSync } from "node:child_process";

const require = createRequire(import.meta.url);
const playwright = require(execSync("npm root -g").toString().trim() + "/playwright-core");

const browser = await playwright.chromium.launch({
  channel: "chrome",
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
         "--autoplay-policy=document-user-activation-required",
         "--disable-features=WebRtcHideLocalIpsWithMdns"],
});
const context = await browser.newContext({ locale: "ko-KR" });
const far = await context.newPage();
await far.goto("about:blank");

async function pickUp(offer) {
  await far.mouse.click(5, 5); // Chrome lets a page make sound only after a click.
  return far.evaluate(async offer => {
    const peer = window.peer = new RTCPeerConnection();
    window.notes = [];
    window.sound = new AudioContext();
    const tone = sound.createOscillator(), out = sound.createMediaStreamDestination();
    tone.connect(out); tone.start();
    await sound.resume();
    // Chrome measures sound that comes in only while something plays it.
    peer.ontrack = event => { window.ear = new Audio(); ear.srcObject = event.streams[0]; ear.play(); };
    out.stream.getTracks().forEach(track => peer.addTrack(track, out.stream));
    peer.ondatachannel = event => { window.line = event.channel; line.onmessage = message => notes.push(message.data); };
    await peer.setRemoteDescription({ type: "offer", sdp: offer });
    await peer.setLocalDescription(await peer.createAnswer());
    await new Promise(done => {
      if (peer.iceGatheringState === "complete") return done();
      peer.onicegatheringstatechange = () => peer.iceGatheringState === "complete" && done();
      setTimeout(done, 2000);
    });
    return peer.localDescription.sdp;
  }, offer);
}

const heardIn = async page => page.evaluate(async () => {
  const stats = [...(await window.peer.getStats()).values()];
  const sound = stats.find(s => s.type === "inbound-rtp" && s.kind === "audio") || {};
  return { state: window.peer.connectionState, energy: sound.totalAudioEnergy || 0, packets: sound.packetsReceived || 0 };
});

let tab;
const server = createServer(async (request, response) => {
  let body = "";
  for await (const piece of request) body += piece;
  let answer = {};
  try {
    if (request.url === "/open") {
      tab = await context.newPage();
      // The page keeps its peer to itself, so remember every one it makes.
      await tab.addInitScript(() => {
        const Real = RTCPeerConnection;
        window.RTCPeerConnection = class extends Real { constructor(...a) { super(...a); window.peer = this; } };
      });
      await tab.goto(body);
    } else if (request.url === "/pick-up") answer = { sdp: await pickUp(body) };
    else if (request.url === "/say") await far.evaluate(said => line.send(said), body);
    else if (request.url === "/drop") await far.evaluate(() => peer.close());
    else if (request.url === "/look") {
      answer = { far: await heardIn(far), notes: await far.evaluate(() => notes) };
      if (tab) answer = {
        ...answer, near: await heardIn(tab),
        text: await tab.innerText("#note"),
        playing: await tab.evaluate(() => { const v = document.getElementById("voice"); return !!v.srcObject && !v.paused; }),
        muted: await tab.evaluate(() => peer?.getSenders()[0].track?.enabled === false),
      };
    } else if (request.url === "/note") answer = { text: await tab.innerText("#note") };
  } catch (error) { answer = { error: String(error) }; }
  response.end(JSON.stringify(answer));
}).listen(0, "127.0.0.1", () => console.log(server.address().port));
process.stdin.on("end", async () => { await browser.close(); process.exit(0); }).resume();
