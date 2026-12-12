import { test } from 'node:test';
import assert from 'node:assert/strict';
import { takeNumbers, takesToMake, buildRequest, parseStream, wav, voiceSounds, spoken } from '../tools/audio/voice.mjs';

const files = ['vo_a_t01.wav', 'vo_a_t01.json', 'vo_a_t03.wav', 'vo_ab_t01.wav', 'vo_b_t01.json'];

test('take numbers are per line, from the .wav files only', () => {
  assert.deepEqual(takeNumbers(files, 'vo_a'), [1, 3]);
  assert.deepEqual(takeNumbers(files, 'vo_b'), []);
});

test('new takes go above the highest number and a complete line makes none', () => {
  assert.deepEqual(takesToMake(files, 'vo_a', 4), [4, 5]);
  assert.deepEqual(takesToMake(files, 'vo_a', 2), []);
  assert.deepEqual(takesToMake(files, 'vo_b', 3), [1, 2, 3]);
});

test('the request asks for streamed audio and speaks exactly the line', () => {
  const r = buildRequest({ model: 'm', voice: 'v', format: 'pcm16', instruction: 'Be gruff.' }, { text: 'Unit down.' });
  assert.equal(r.stream, true);
  assert.deepEqual(r.modalities, ['text', 'audio']);
  assert.deepEqual(r.audio, { voice: 'v', format: 'pcm16' });
  assert.equal(r.messages.at(-1).content, 'Read aloud: "Unit down."');
  assert.match(r.messages[0].content, /Be gruff\./);
});

test('a stream is assembled: audio chunks, transcript, id, usage', () => {
  const sse = ['data: {"id":"g1","choices":[{"delta":{"audio":{"data":"AAA=","transcript":"Hi"}}}]}',
    'data: {"choices":[{"delta":{"audio":{"data":"BBB="}}}],"usage":{"cost":0.01}}', 'data: [DONE]'].join('\n');
  assert.deepEqual(parseStream(sse), { audio: ['AAA=', 'BBB='], transcript: 'Hi', id: 'g1', usage: { cost: 0.01 } });
  assert.throws(() => parseStream('data: {"error":{"message":"x"}}'));
  assert.equal(wav(Buffer.alloc(10)).length, 54);
});

test('a line with takes becomes a late manifest sound with one candidate, all its good takes as variants', () => {
  const recipe = { category: 'voice', bus: 'interface', gain: 1, lead: 0.07, voiceAf: 'x', af: 'y', squelchStart: {}, squelchEnd: {}, tail: 0.01, fade: 0.05 };
  const s = voiceSounds(recipe, [{ id: 'vo_a', text: 'A.', when: 'w' }, { id: 'vo_b', text: 'B.', when: 'w' }], files, () => ({ audio: { sha256: 'h' }, response: { transcript: 'A.' } }));
  assert.equal(s.length, 1);
  assert.deepEqual(Object.keys(s[0].candidates), ['all']);
  assert.equal(s[0].pick, 'all');
  assert.equal(s[0].manifest, true);
  assert.equal(s[0].late, true);
  assert.deepEqual(s[0].candidates.all.variants.map((v) => v.layers[1].file), ['art/voice/raw/vo_a_t01.wav', 'art/voice/raw/vo_a_t03.wav']);
});

test('spoken: a take counts only when the transcript is the line; misses are not made into sounds and are made again', () => {
  assert.equal(spoken('Ready for orders.', 'Ready for orders'), true);
  assert.equal(spoken("We can't afford that.", 'we can\'t afford that!'), true);
  assert.equal(spoken('Ready for orders.', 'Roger. Stand by for incoming coordinates.'), false);
  const files = ['vo_a_t01.wav', 'vo_a_t01.json', 'vo_a_t02.wav', 'vo_a_t02.json'];
  assert.deepEqual(takesToMake(files, 'vo_a', 2, (n) => n !== 1), [3], 'take 1 missed: one new take, numbered after the last');
  const meta = (name) => ({ audio: { sha256: 'h' }, response: { transcript: name.endsWith('t01') ? 'Something else.' : 'A.' } });
  const s = voiceSounds({ af: '', voiceAf: '' }, [{ id: 'vo_a', text: 'A.', when: 'w' }], files, meta);
  assert.deepEqual(s[0].candidates.all.variants.map((v) => v.layers[1].file), ['art/voice/raw/vo_a_t02.wav']);
  const noJson = (name) => (name.endsWith('t01') ? {} : meta(name)); // a run that died between the .wav and the .json
  assert.equal(voiceSounds({ af: '', voiceAf: '' }, [{ id: 'vo_a', text: 'A.', when: 'w' }], files, noJson)[0].candidates.all.variants.length, 1);
});
