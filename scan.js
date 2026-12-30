'use strict';
// Scan someone's invite code with the camera. Pictures are read on this device and never saved or sent.
// The window sits outside the page's main area, so a redraw while it is open can't stop the camera.
const readInviteCode = text => /#join=([0-9a-f]{32})$/.exec(text.trim())?.[1];
let qrReader = null;
const loadReader = () => qrReader ||= new Promise((ok, fail) => {
  const s = document.createElement('script'); s.src = 'jsqr.js'; s.onload = ok;
  s.onerror = () => { qrReader = null; s.remove(); fail(new TypeError('offline')); };
  document.head.append(s);
});
function cameraProblem(e) {
  if (e.name === 'NotAllowedError' || e.name === 'SecurityError') return 'The camera is blocked. Allow it for this app in your phone or browser settings, then try again.';
  if (e.name === 'NotFoundError' || e.name === 'OverconstrainedError') return 'No camera was found on this device.';
  if (e.name === 'NotReadableError') return 'Another app is using the camera. Close it and try again.';
  if (e instanceof TypeError) return 'The scanner couldn’t load. Check your internet and try again.';
  return 'The camera didn’t start. Please try again.';
}
function openScanner() {
  if (document.querySelector('.scanner')) return;
  const box = document.createElement('dialog'); box.className = 'scanner'; box.setAttribute('aria-labelledby', 'scan-title');
  box.innerHTML = `<div class="topbar"><button type="button" aria-label="Close">${arrow('M6 6l12 12M18 6L6 18')}</button><h2 id="scan-title">Scan a code</h2></div>
    <div class="finder"><video playsinline muted></video><i></i></div><p role="status">Starting the camera…</p>`;
  const video = box.querySelector('video'), note = box.querySelector('p'), canvas = document.createElement('canvas'), draw = canvas.getContext('2d', { willReadFrequently: true });
  let stream = null, timer = 0, open = true;
  const tell = text => { if (note.textContent !== text) note.textContent = text; };
  const hide = () => { if (document.visibilityState === 'hidden') box.close(); };
  function look() {
    const side = Math.min(video.videoWidth, video.videoHeight);
    if (side) {
      const n = canvas.width = canvas.height = Math.min(side, 600);
      draw.drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2, side, side, 0, 0, n, n);
      const found = jsQR(draw.getImageData(0, 0, n, n).data, n, n, { inversionAttempts: 'dontInvert' });
      const code = found?.data && readInviteCode(found.data);
      if (code) { localStorage.setItem(INVITE, JSON.stringify(code)); box.close(); scrollTo(0, 0); checkInvite(); return; }
      if (found?.data) tell('That isn’t an invite code. Ask them to tap Show my code in this app.');
    }
    timer = setTimeout(look, 150);
  }
  box.querySelector('button').onclick = () => box.close();
  box.addEventListener('close', () => {
    open = false; clearTimeout(timer); stream?.getTracks().forEach(t => t.stop());
    document.removeEventListener('visibilitychange', hide); box.remove();
    document.querySelector('[data-act="scan-code"]')?.focus({ preventScroll: true });
  });
  document.addEventListener('visibilitychange', hide);
  document.body.append(box); box.showModal();
  (async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NotFoundError');
      await loadReader(); if (!open) return;
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } });
      if (!open) { stream.getTracks().forEach(t => t.stop()); return; }
      video.srcObject = stream; await video.play();
      if (open) { tell('Point your camera at the code on their screen.'); look(); }
    } catch (e) { if (open) { box.classList.add('stuck'); tell(cameraProblem(e)); } }
  })();
}
// Opens after the page has redrawn, so the redraw doesn't take keyboard focus back.
shareActions['scan-code'] = () => { setTimeout(openScanner); };
