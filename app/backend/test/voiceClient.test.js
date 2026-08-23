import test from 'node:test';
import assert from 'node:assert/strict';
import { createVoiceController } from '../src/voiceClient.js';

test('voice controller transcribes final speech into the chat input', () => {
  class Recognition {
    start() { this.onstart(); }
    stop() { this.onend(); }
  }
  const input = { value: '', focusCalled: false, focus() { this.focusCalled = true; } };
  const states = [];
  const voice = createVoiceController({ Recognition, input, onState: state => states.push(state) });

  voice.toggle();
  voice.recognition.onresult({
    resultIndex: 0,
    results: [{ 0: { transcript: 'check the Ubuntu server health' }, isFinal: true }]
  });

  assert.equal(input.value, 'check the Ubuntu server health');
  assert.equal(input.focusCalled, true);
  assert.deepEqual(states, ['listening', 'idle']);
});

test('voice controller reports unsupported browsers without claiming to listen', () => {
  const states = [];
  const voice = createVoiceController({ Recognition: undefined, input: { value: '' }, onState: state => states.push(state) });

  assert.equal(voice.supported, false);
  assert.equal(voice.toggle(), false);
  assert.deepEqual(states, ['unavailable']);
});
