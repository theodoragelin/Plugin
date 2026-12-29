export class Voice {
  constructor({ onLevel, onProgress }) { this.onLevel = onLevel; this.onProgress = onProgress; this.jobs = new Map(); this.next = 1; this.turn = 0; }
  call(msg, transfer = []) {
    if (!this.worker) {
      this.worker = new Worker('voice-worker.js', { type: 'module' });
      this.worker.onmessage = ({ data }) => {
        if (data.progress) return this.onProgress(data);
        const job = this.jobs.get(data.id); this.jobs.delete(data.id);
        data.error ? job?.reject(new Error(data.error)) : job?.resolve(data);
      };
      this.worker.onerror = () => { for (const j of this.jobs.values()) j.reject(new Error('The voice engine stopped.')); this.jobs.clear(); this.worker.terminate(); this.worker = null; };
    }
    const id = this.next++;
    return new Promise((resolve, reject) => { this.jobs.set(id, { resolve, reject }); this.worker.postMessage({ ...msg, id }, transfer); });
  }
  meter(node, ctx) {
    const an = ctx.createAnalyser(); an.fftSize = 512; node.connect(an);
    const buf = new Float32Array(an.fftSize);
    return () => { an.getFloatTimeDomainData(buf); return Math.sqrt(buf.reduce((a, x) => a + x * x, 0) / buf.length); };
  }
  /** Records until a 1.3 s pause (or finish()), then returns the words. Null when nothing was said. */
  async listen(onHeard) {
    this.hush();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    const ctx = new AudioContext(), read = this.meter(ctx.createMediaStreamSource(stream), ctx), rec = new MediaRecorder(stream), chunks = [];
    rec.ondataavailable = e => chunks.push(e.data);
    const stopped = new Promise(r => { rec.onstop = r; });
    let spoke = 0, quiet = 0, floor = .01, cancelled = false; const began = performance.now(); let last = began;
    this.finish = () => rec.state !== 'inactive' && rec.stop();
    this.cancel = () => { cancelled = true; this.finish(); };
    rec.start();
    const timer = setInterval(() => {
      const v = read(), now = performance.now(), dt = now - last; last = now;
      if (now - began < 300) floor = Math.max(.006, Math.min(.03, v * 2.2));
      this.onLevel(Math.min(1, v * 7));
      if (v > floor * 1.4) { spoke += dt; quiet = 0; } else quiet += dt;
      if ((spoke > 200 && quiet > 1300) || (spoke <= 200 && now - began > 8000) || now - began > 60_000) this.finish();
    }, 50);
    await stopped;
    clearInterval(timer); stream.getTracks().forEach(t => t.stop()); this.onLevel(0); ctx.close(); this.finish = this.cancel = null;
    if (cancelled || spoke <= 200) return null;
    onHeard?.();
    const pcm = (await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await new Blob(chunks, { type: rec.mimeType }).arrayBuffer())).getChannelData(0).slice();
    return (await this.call({ hear: pcm }, [pcm.buffer])).text;
  }
  /** Kokoro speaks English. Norwegian goes to the computer's own Norwegian voice. */
  async speak(text, voice) {
    this.hush(); const turn = ++this.turn;
    if (/[æøå]/i.test(text) || (text.match(/\b(og|ikke|det|er|på|jeg|har|som|til)\b/gi) ?? []).length > 3) {
      const nb = speechSynthesis.getVoices().find(v => /^(nb|no)\b/i.test(v.lang));
      const say = new SpeechSynthesisUtterance(text); say.lang = 'nb-NO'; if (nb) say.voice = nb;
      return new Promise(r => { say.onend = say.onerror = r; speechSynthesis.speak(say); });
    }
    const parts = text.replace(/[*_`#[\]]/g, '').match(/[^.!?]+[.!?]*\s*/g) ?? [];
    this.out ??= new AudioContext(); await this.out.resume();
    for (const part of parts.map(p => p.trim()).filter(Boolean)) {
      const { audio, rate } = await this.call({ say: part, voice });
      if (turn !== this.turn) return;
      const buf = this.out.createBuffer(1, audio.length, rate); buf.copyToChannel(audio, 0);
      const src = this.playing = this.out.createBufferSource(); src.buffer = buf; src.connect(this.out.destination);
      const read = this.meter(src, this.out), timer = setInterval(() => this.onLevel(Math.min(1, read() * 5)), 40);
      await new Promise(r => { src.onended = r; src.start(); });
      clearInterval(timer); this.onLevel(0);
      if (turn !== this.turn) return;
    }
  }
  hush() { this.turn++; try { this.playing?.stop(); } catch { /* already done */ } speechSynthesis.cancel(); this.onLevel(0); }
}
