// Whisper (ears) and Kokoro (voice) run here, on this computer. The first use downloads the models; the browser keeps them.
const TRANSFORMERS = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.4.0/dist/transformers.min.js';
const KOKORO = 'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js';
let ears, mouth;
const progress = what => p => { if (p.status === 'progress' && p.total) postMessage({ progress: what, file: p.file, loaded: p.loaded, total: p.total }); };

const loadEars = () => ears ??= import(TRANSFORMERS)
  .then(({ pipeline }) => pipeline('automatic-speech-recognition', 'onnx-community/whisper-base', { dtype: 'q8', progress_callback: progress('listening') }))
  .catch(e => { ears = null; throw e; });
const loadMouth = () => mouth ??= import(KOKORO)
  .then(({ KokoroTTS }) => KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'wasm', progress_callback: progress('speaking') }))
  .catch(e => { mouth = null; throw e; });

onmessage = async ({ data: { id, hear, say, voice } }) => {
  try {
    if (hear) {
      const out = await (await loadEars())(hear, { task: 'transcribe' });
      postMessage({ id, text: out.text.trim() });
    } else {
      const audio = await (await loadMouth()).generate(say, { voice });
      postMessage({ id, audio: audio.audio, rate: audio.sampling_rate });
    }
  } catch (e) { postMessage({ id, error: e.message }); }
};
