// Optional browser runtime for the bot's macro model (story 12): runs ai/rts_bot.onnx with onnxruntime-web (wasm) in a Web
// Worker, for non-sim use (tools, experiments, a future client-side helper). NOT used by the game's deterministic sim: the
// sandbox and the server run src/sim/onnx.js synchronously inside the step, so a match stays the same for the same seed.
// onnxruntime-web is no dependency of the game: the worker loads it from a CDN (pin the version you test with).
//   messages in:  {type: 'load', url} | {type: 'run', id, observation: number[]}
//   messages out: {type: 'ready', inputs, outputs} | {type: 'probs', id, probs: number[]} | {type: 'error', id, message}
/* global ort */
importScripts('https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/ort.wasm.min.js');

let session = null;
self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'load') {
      ort.env.wasm.numThreads = 1;
      session = await ort.InferenceSession.create(data.url, { executionProviders: ['wasm'] });
      self.postMessage({ type: 'ready', inputs: session.inputNames, outputs: session.outputNames });
    } else if (data.type === 'run') {
      const x = Float32Array.from(data.observation);
      const out = await session.run({ observation: new ort.Tensor('float32', x, [1, x.length]) });
      self.postMessage({ type: 'probs', id: data.id, probs: Array.from(out.action_probs.data) });
    }
  } catch (e) {
    self.postMessage({ type: 'error', id: data.id, message: String(e?.message ?? e) });
  }
};
