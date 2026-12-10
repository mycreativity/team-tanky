// A small writer for FigCraft command scripts: every helper appends steps and returns a step name
// that later steps use as {"$ref": name}.
import { join } from 'node:path';

export function createDoc(root) {
  const steps = [];
  const exports = [];
  let n = 0;
  const id = (p = 'n') => `${p}${++n}`;
  const ref = (name, field) => (field ? { $ref: name, field } : { $ref: name });
  const step = (command, params, as) => {
    const s = { command, params };
    if (as) s.as = as;
    steps.push(s);
    return as;
  };

  const doc = {
    steps, exports, ref, step, id, root,
    asset: (rel) => join(root, rel),
    page(name, first) {
      if (first) step('page.rename', { name });
      else { const p = step('page.add', { name }, id('page')); step('page.select', { id: ref(p) }); }
    },
    /** A layer: {type, name, x, y, width, height, parent, props, text}. Returns its step name. */
    node(type, o = {}) {
      const { parent, props, ...rest } = o;
      const params = { type, ...rest };
      if (parent) params.parent = ref(parent);
      if (props) params.props = props;
      params.select = false;
      return step('node.create', params, id(type.slice(0, 3)));
    },
    frame(o) { return doc.node('frame', o); },
    rect(o) { return doc.node('rectangle', o); },
    ellipse(o) { return doc.node('ellipse', o); },
    /** Text in one of the direction's roles (display, text, label, number). */
    text(dir, role, characters, o = {}) {
      const f = dir.font[role];
      const size = o.size ?? dir.scale[role === 'text' ? 'body' : role] ?? 14;
      const props = {
        fontFamily: f.family, fontWeight: o.weight ?? f.weight, fontSize: size,
        textCase: o.case ?? f.case, letterSpacing: o.tracking ?? f.tracking,
        fill: o.color ?? dir.color.text, ...(o.props ?? {}),
      };
      if (role === 'number') props.features = { tnum: true };
      if (o.width) { props.textAutoResize = 'height'; }
      const params = { type: 'text', text: characters, x: o.x ?? 0, y: o.y ?? 0, props, select: false };
      if (o.width) params.width = o.width;
      if (o.name) params.name = o.name;
      if (o.parent) params.parent = ref(o.parent);
      return step('node.create', params, id('txt'));
    },
    vector(path, o = {}) {
      const { parent, props, ...rest } = o;
      const params = { path, ...rest, props: { fill: 'none', ...(props ?? {}) }, select: false };
      if (parent) params.parent = ref(parent);
      return step('vector.create', params, id('vec'));
    },
    image(path, o = {}) {
      const { parent, ...rest } = o;
      const params = { path, mode: 'fill', ...rest };
      if (parent) params.parent = ref(parent);
      return step('image.place', params, id('img'));
    },
    set(name, props) { step('node.set', { ids: [ref(name)], props }); },
    effect(name, effect) { step('effect.add', { ids: [ref(name)], effect }); },
    shadow(name, { y = 6, blur = 18, color = '#00000066', spread = 0 } = {}) {
      doc.effect(name, { type: 'dropShadow', color, offset: [0, y], radius: blur, spread, visible: true, blend: 'normal', showBehind: false });
    },
    noise(name, { opacity = 0.18, size = 0.5, density = 0.6 } = {}) {
      doc.effect(name, { type: 'noise', mode: 'mono', opacity, size, density, color: '#000000', secondary: '#ffffff', visible: true, blend: 'normal' });
    },
    /** Frames named "Prop=Value, …" become one component set named `name`. Returns the set's step name. */
    variants(name, frames) {
      step('component.createMultiple', { ids: frames.map((f) => ref(f)) });
      const set = step('component.combineVariants', { ids: frames.map((f) => ref(f)) }, id('set'));
      step('node.set', { ids: [ref(set)], props: { name } });
      return set;
    },
    component(name, frame) {
      const c = step('component.create', { ids: [ref(frame)] }, id('cmp'));
      step('node.set', { ids: [ref(c)], props: { name } });
      return c;
    },
    /** An instance of a set or component in `parent`, its variant properties set and its texts replaced. */
    use(component, parent, x, y, { props, texts, size, images, sets } = {}) {
      const inst = step('instance.create', { component: ref(component), parent: ref(parent), x, y }, id('ins'));
      if (props) step('instance.setProperties', { ids: [ref(inst)], properties: props });
      if (size) step('node.set', { ids: [ref(inst)], props: size });
      for (const [from, to] of Object.entries(texts ?? {})) {
        const f = step('node.find', { root: ref(inst), type: 'TEXT', text: from, limit: 1 }, id('find'));
        step('node.set', { ids: [ref(f, 'ids/0')], props: { characters: to } });
      }
      for (const [name, path] of Object.entries(images ?? {})) {
        const f = step('node.find', { root: ref(inst), name, limit: 1 }, id('find'));
        step('image.replace', { ids: [ref(f, 'ids/0')], path });
      }
      // sets: [{ name | text, props }]: change a layer inside the instance (after the text overrides)
      for (const o of sets ?? []) {
        const f = step('node.find', { root: ref(inst), ...(o.text ? { type: 'TEXT', text: o.text } : { name: o.name }), limit: 1 }, id('find'));
        step('node.set', { ids: [ref(f, 'ids/0')], props: o.props });
      }
      return inst;
    },
    exportNode(node, file, scale = 2) { exports.push({ node, file, scale }); },
  };
  return doc;
}

// WCAG contrast of two #rrggbb colours (alpha ignored).
export function contrast(a, b) {
  const lum = (h) => {
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
