// Optional: the bot's macro model through onnxruntime-web in a worker (ai/web/aiWorker.js), asynchronously. For non-sim use
// only (see aiWorker.js): the game's sim never awaits; it runs src/sim/onnx.js in the step (src/sim/bot_brain.js).
// Same contract as everywhere (ai/ai_schema.json): build the observation in schema order, mask, sample with a temperature.
//   const bot = await BotController.create('/ai/rts_bot.onnx');
//   const action = await bot.decide(observation, mask, 0.5); // an index into the schema's actions
import { sample } from '../../src/sim/bot_brain.js';

export class BotController {
  /** Starts the worker and loads the model at `modelUrl`. */
  static async create(modelUrl, { workerUrl = new URL('./aiWorker.js', import.meta.url), rng = Math.random } = {}) {
    const c = new BotController(new Worker(workerUrl), rng);
    await c.#call({ type: 'load', url: new URL(modelUrl, location.href).href }, 'ready');
    return c;
  }

  #worker; #rng; #next = 1; #waiting = new Map();
  constructor(worker, rng) {
    this.#worker = worker; this.#rng = rng;
    worker.onmessage = ({ data }) => {
      const key = data.type === 'ready' ? 'ready' : data.id, w = this.#waiting.get(key);
      if (!w) return;
      this.#waiting.delete(key);
      if (data.type === 'error') w.reject(new Error(data.message)); else w.resolve(data);
    };
  }

  #call(msg, key = msg.id) {
    return new Promise((resolve, reject) => { this.#waiting.set(key, { resolve, reject }); this.#worker.postMessage(msg); });
  }

  /** action_probs for one observation (schema order). */
  async probs(observation) { const id = this.#next++; return (await this.#call({ type: 'run', id, observation: Array.from(observation) })).probs; }

  /** The action index drawn from the model with `mask` (booleans, schema order) and `temperature`. */
  async decide(observation, mask, temperature = 0.5) { return sample(await this.probs(observation), mask, temperature, this.#rng); }

  dispose() { this.#worker.terminate(); }
}
