// A tiny synchronous ONNX reader and evaluator for the bot's macro model (story 12): enough protobuf to read a graph's
// nodes, initializers and input/output names, and the few float ops a small MLP export uses (Gemm, MatMul, Add, Relu,
// Softmax, Identity, Constant). Pure JavaScript, no DOM, no async runtime: the sim runs it inside a step and a match stays
// the same for the same seed. Any other op throws at load, so an export with something new fails loudly, never quietly.
// Tensors are {dims, data: Float64Array}; float32 weights are widened (tests/onnx.test.js compares with onnxruntime-node).

const OPS = new Set(['Gemm', 'MatMul', 'Add', 'Relu', 'Softmax', 'Identity', 'Constant']);

/** A protobuf reader over `buf` (Uint8Array) from `pos` to `end`. Every read is bounds-checked: a broken file throws, never hangs. */
function reader(buf, pos = 0, end = buf.length) {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const bad = (what) => { throw new Error(`onnx: malformed file (${what})`); };
  /** Moves past `n` bytes (checked); returns the old position. */
  const take = (n) => { if (!(n >= 0) || pos + n > end) bad('length past the end'); const at = pos; pos += n; return at; };
  const r = {
    get done() { return pos >= end; },
    varint() { // int64 as a Number (negative ints are 10-byte two's complement); at most 10 bytes
      let v = 0n, shift = 0n, b, i = 0;
      do { if (pos >= end || i++ >= 10) bad('varint'); b = buf[pos++]; v |= BigInt(b & 0x7f) << shift; shift += 7n; } while (b & 0x80);
      return Number(BigInt.asIntN(64, v));
    },
    bytes() { const n = r.varint(), at = take(n); return buf.subarray(at, at + n); },
    string() { return new TextDecoder().decode(r.bytes()); },
    f32() { return view.getFloat32(take(4), true); },
    sub() { const n = r.varint(), at = take(n); return reader(buf, at, at + n); },
    skip(wire) {
      if (wire === 0) r.varint();
      else if (wire === 1) take(8);
      else if (wire === 2) take(r.varint());
      else if (wire === 5) take(4);
      else bad(`wire type ${wire}`);
    },
    /** Calls fn(field, wire) for every field; fn returns false to skip it. */
    each(fn) { while (pos < end) { const tag = r.varint(), field = tag >>> 3, wire = tag & 7; if (fn(field, wire) === false) r.skip(wire); } },
  };
  return r;
}

const MAX_ELEMENTS = 1 << 22; // floats in one tensor at most (the bot's model has ~5000): a sanity cap, not a limit of the format
const FLOAT = 1;
function tensor(r) {
  const t = { name: '', dims: [], type: 0, floats: [], raw: null };
  r.each((f, w) => {
    if (f === 1) { if (w === 2) { const s = r.sub(); while (!s.done) t.dims.push(s.varint()); } else t.dims.push(r.varint()); }
    else if (f === 2) t.type = r.varint();
    else if (f === 4) { if (w === 2) { const s = r.sub(); while (!s.done) t.floats.push(s.f32()); } else t.floats.push(r.f32()); }
    else if (f === 8) t.name = r.string();
    else if (f === 9) t.raw = r.bytes();
    else return false;
  });
  if (t.type !== FLOAT) throw new Error(`onnx: tensor ${t.name} is not float32 (type ${t.type})`);
  if (t.dims.some((d) => !Number.isInteger(d) || d < 0)) throw new Error(`onnx: tensor ${t.name} has a bad shape`);
  const n = t.dims.reduce((a, b) => a * b, 1);
  if (n > MAX_ELEMENTS) throw new Error(`onnx: tensor ${t.name} is too big`);
  if ((t.raw ? t.raw.byteLength : t.floats.length * 4) !== n * 4) throw new Error(`onnx: tensor ${t.name} has ${t.raw ? t.raw.byteLength / 4 : t.floats.length} values for ${n}`);
  const data = new Float64Array(n);
  if (t.raw) { const v = new DataView(t.raw.buffer, t.raw.byteOffset, t.raw.byteLength); for (let i = 0; i < n; i++) data[i] = v.getFloat32(i * 4, true); }
  else for (let i = 0; i < n; i++) data[i] = t.floats[i];
  return { name: t.name, dims: t.dims, data };
}

function attribute(r) {
  const a = { name: '', f: 0, i: 0, t: null };
  r.each((f, w) => {
    if (f === 1) a.name = r.string();
    else if (f === 2 && w === 5) a.f = r.f32();
    else if (f === 3) a.i = r.varint();
    else if (f === 5) a.t = tensor(r.sub());
    else return false;
  });
  return a;
}

function node(r) {
  const n = { inputs: [], outputs: [], op: '', attrs: {} };
  r.each((f) => {
    if (f === 1) n.inputs.push(r.string());
    else if (f === 2) n.outputs.push(r.string());
    else if (f === 4) n.op = r.string();
    else if (f === 5) { const a = attribute(r.sub()); n.attrs[a.name] = a; }
    else return false;
  });
  if (!OPS.has(n.op)) throw new Error(`onnx: op ${n.op} is not supported by the bot's evaluator`);
  return n;
}

const valueName = (r) => { let name = ''; r.each((f) => { if (f !== 1) return false; name = r.string(); }); return name; };

/** Reads the model bytes (Uint8Array): {nodes, init: Map name -> tensor, input, output}. Throws on an op it cannot run. */
export function parseOnnx(bytes) {
  const r = reader(bytes);
  let g = null;
  r.each((f) => {
    if (f !== 7) return false;
    const gr = r.sub(), nodes = [], init = new Map(), inputs = [], outputs = [];
    gr.each((gf) => {
      if (gf === 1) nodes.push(node(gr.sub()));
      else if (gf === 5) { const t = tensor(gr.sub()); init.set(t.name, t); }
      else if (gf === 11) inputs.push(valueName(gr.sub()));
      else if (gf === 12) outputs.push(valueName(gr.sub()));
      else return false;
    });
    g = { nodes, init, input: inputs.find((n) => !init.has(n)), output: outputs[0] };
  });
  if (!g || !g.input || !g.output) throw new Error('onnx: no graph with an input and an output');
  return g;
}

function gemm(a, b, c, { alpha = 1, beta = 1, transA = 0, transB = 0 } = {}) {
  if (a?.dims.length !== 2 || b?.dims.length !== 2) throw new Error('onnx: Gemm/MatMul needs 2-d inputs');
  const [m, k] = transA ? [a.dims[1], a.dims[0]] : a.dims, n = transB ? b.dims[0] : b.dims[1];
  if ((transB ? b.dims[1] : b.dims[0]) !== k) throw new Error(`onnx: Gemm shapes ${a.dims} x ${b.dims} do not fit`);
  const out = new Float64Array(m * n);
  for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) {
    let s = 0;
    for (let p = 0; p < k; p++) s += a.data[transA ? p * m + i : i * k + p] * b.data[transB ? j * k + p : p * n + j];
    out[i * n + j] = alpha * s;
  }
  const y = { dims: [m, n], data: out };
  return c ? add(y, c, beta) : y;
}
/** y + beta * c, c broadcast over the rows (shape [n], [1, n] or [m, n]) or a scalar. */
function add(y, c, beta = 1) {
  const out = new Float64Array(y.data.length), n = c.data.length;
  if (!n || out.length % n) throw new Error(`onnx: Add cannot broadcast ${c.dims} onto ${y.dims}`);
  for (let i = 0; i < out.length; i++) out[i] = y.data[i] + beta * c.data[n === out.length ? i : i % n];
  return { dims: y.dims, data: out };
}
function softmax(x, axis) {
  const n = x.dims[x.dims.length - 1];
  if (axis !== -1 && axis !== x.dims.length - 1) throw new Error('onnx: Softmax only over the last axis');
  const out = new Float64Array(x.data.length);
  for (let r = 0; r < out.length; r += n) {
    let max = -Infinity, sum = 0;
    for (let i = 0; i < n; i++) max = Math.max(max, x.data[r + i]);
    for (let i = 0; i < n; i++) sum += (out[r + i] = Math.exp(x.data[r + i] - max));
    for (let i = 0; i < n; i++) out[r + i] /= sum;
  }
  return { dims: x.dims, data: out };
}
const attr = (n, k, d) => (n.attrs[k] ? (k === 'alpha' || k === 'beta' ? n.attrs[k].f : n.attrs[k].i) : d); // the float attributes are alpha and beta

/** The model's output (a Float64Array) for one input vector (batch 1). */
export function runOnnx(g, input) {
  const env = new Map(g.init);
  env.set(g.input, { dims: [1, input.length], data: Float64Array.from(input) });
  for (const n of g.nodes) {
    const x = n.inputs.map((k) => { if (!k) return null; const t = env.get(k); if (!t) throw new Error(`onnx: unknown tensor ${k}`); return t; });
    let y;
    if (n.op === 'Gemm') y = gemm(x[0], x[1], x[2], { alpha: attr(n, 'alpha', 1), beta: attr(n, 'beta', 1), transA: attr(n, 'transA', 0), transB: attr(n, 'transB', 0) });
    else if (n.op === 'MatMul') y = gemm(x[0], x[1], null);
    else if (n.op === 'Add') y = x[0].data.length >= x[1].data.length ? add(x[0], x[1]) : add(x[1], x[0]);
    else if (n.op === 'Relu') y = { dims: x[0].dims, data: x[0].data.map((v) => (v > 0 ? v : 0)) };
    else if (n.op === 'Softmax') y = softmax(x[0], attr(n, 'axis', -1));
    else if (n.op === 'Identity') y = x[0];
    else if (n.attrs.value?.t) y = n.attrs.value.t; // Constant
    else throw new Error('onnx: Constant without a tensor value');
    env.set(n.outputs[0], y);
  }
  if (!env.has(g.output)) throw new Error(`onnx: no tensor ${g.output}`);
  return env.get(g.output).data;
}
