// Put into the page of the Mac's app by its test build: tells the test what the page is doing.
const Real = RTCPeerConnection;
window.RTCPeerConnection = class extends Real { constructor(...a) { super(...a); window.peer = this; } };
setInterval(async () => {
  const peer = window.peer, voice = document.getElementById("voice");
  const stats = peer ? [...(await peer.getStats()).values()] : [];
  const sound = stats.find(s => s.type === "inbound-rtp" && s.kind === "audio") || {};
  window.webkit.messageHandlers.callbar.postMessage(JSON.stringify({
    near: { state: peer?.connectionState, energy: sound.totalAudioEnergy || 0 },
    text: document.getElementById("note")?.innerText ?? "",
    playing: !!voice?.srcObject && !voice.paused,
    muted: peer?.getSenders()[0]?.track?.enabled === false,
    visible: document.visibilityState,
  }));
}, 250);
