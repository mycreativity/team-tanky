// A link without a socket (#267), for made-up states (?screen=) and tests: the interface followLink and createActions use (store.js).
//   fake.say(type, message)   as if the server sent it
//   fake.answers[do]          (args) => answer; without one: {ok: true}. fake.asked: [{do, args}]
export function createFakeLink(answers = {}) {
  const listeners = new Map();
  const asked = [];
  return {
    answers, asked,
    async ask(what, args = {}) { asked.push({ do: what, args }); return (await answers[what]?.(args)) ?? { ok: true }; },
    on(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      return () => listeners.get(type).delete(fn);
    },
    say(type, message = {}) { for (const fn of [...(listeners.get(type) ?? [])]) fn(type === 'conn' ? message : { type, ...message }); },
    emote(id) { this.say('emote', { battle: null, mine: true, id }); return true; },
    connect: null,
  };
}
