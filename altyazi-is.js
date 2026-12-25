// Konuşmayı yazıya döken dil modeli; ayrı iş parçacığında çalışır ki ekran donmasın. Model ilk seferde iner, sonra tarayıcıda durur.
import { pipeline } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/+esm";

const MODEL = "onnx-community/whisper-large-v3-turbo_timestamped", SIZE = 566e6, sent = new Map();
let model = null;
const load = () => (model ||= pipeline("automatic-speech-recognition", MODEL, { device: "webgpu", dtype: { encoder_model: "q4f16", decoder_model_merged: "q4f16" }, progress_callback: (p) => { if (p.status === "progress") { sent.set(p.file, p.loaded); postMessage({ load: Math.min(1, [...sent.values()].reduce((a, b) => a + b, 0) / SIZE) }); } } }));

onmessage = async ({ data }) => {
  try {
    const r = await (await load())(data.pcm, { language: "turkish", task: "transcribe", return_timestamps: "word" });
    postMessage({ id: data.id, words: r.chunks.map((c) => [c.timestamp[0], c.timestamp[1] ?? c.timestamp[0] + 0.3, c.text]) });
  } catch (e) { postMessage({ error: String(e?.message || e) }); }
};