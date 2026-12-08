import assert from 'node:assert/strict';
import test from 'node:test';
import { buildLocalMessages, generateLocalReply, LocalChatError } from './local-model.js';
import { parseChatSettings, localChatModel, chatSettingsLabel } from '../../../shared/chat-settings.mjs';

test('local settings are explicit and never inherit hosted Fast mode', () => {
  assert.deepEqual(parseChatSettings({ model: localChatModel, speed: 'standard' }), { model: localChatModel, speed: 'standard' });
  assert.throws(() => parseChatSettings({ model: localChatModel, speed: 'fast' }));
  assert.throws(() => parseChatSettings({ model: 'local:arbitrary-model', speed: 'standard' }));
  assert.match(chatSettingsLabel({ model: localChatModel, speed: 'standard' }), /Local/);
});
test('local context preserves current text, recent role boundaries, and a conservative byte budget', () => {
  const history = Array.from({ length: 12 }, (_, i) => ({ seq: i, prompt: `question ${i}: ${'ü'.repeat(600)}`, response: 'answer '.repeat(100) }));
  const messages = buildLocalMessages('current instruction', history, 'memory '.repeat(1000));
  assert.equal(messages.at(-1)?.content, 'current instruction');
  assert.equal(messages.at(-2)?.role, 'assistant');
  assert.ok(messages.some(message => message.content.startsWith('question 11')));
  assert.ok(!messages.some(message => message.content.startsWith('question 0')));
  assert.ok(messages.reduce((sum, message) => sum + Buffer.byteLength(message.content) + 64, 0) < 12500);
  assert.match(messages[0].content, /NO tools/);
  assert.throws(() => buildLocalMessages('🙂'.repeat(3000)), LocalChatError);
});
function fakeStream(lines: unknown[], split = false) {
  const bytes = new TextEncoder().encode(lines.map(line => JSON.stringify(line)).join('\n'));
  return new Response(new ReadableStream({ start(controller) {
    if (split) { controller.enqueue(bytes.slice(0, 7)); controller.enqueue(bytes.slice(7, 31)); controller.enqueue(bytes.slice(31)); }
    else controller.enqueue(bytes);
    controller.close();
  } }));
}
test('native streaming uses localhost, pinned weights, no tools, bounded context and no cloud fallback', async () => {
  const partial: string[] = [];
  const result = await generateLocalReply({ messages: buildLocalMessages('hello'), signal: new AbortController().signal,
    onPartialText: text => partial.push(text) }, async (url, init) => {
    assert.equal(url, 'http://127.0.0.1:11434/api/chat');
    const request = JSON.parse(init?.body as string);
    assert.equal(request.model, 'qwen3.5:9b-q4_K_M');
    assert.equal(request.think, false);
    assert.equal(request.tools, undefined);
    assert.equal(request.options.num_ctx, 16384);
    return fakeStream([{ message: { content: 'Hé' } }, { message: { content: 'llo' } },
      { done: true, prompt_eval_count: 11, eval_count: 3 }], true);
  });
  assert.equal(result.text, 'Héllo');
  assert.deepEqual(partial, ['Hé', 'Héllo']);
  assert.equal(result.model, localChatModel);
});
test('offline, missing weights, incomplete streams, tools and output truncation fail explicitly', async () => {
  const options = { messages: buildLocalMessages('hello'), signal: new AbortController().signal };
  await assert.rejects(generateLocalReply(options, async () => { throw new Error('offline'); }), /No hosted model was used/);
  await assert.rejects(generateLocalReply(options, async () => new Response('', { status: 404 })), /not installed/);
  for (const stream of [
    [{ message: { content: 'partial' } }],
    [{ message: { tool_calls: [{ function: { name: 'exec' } }] } }],
    [{ done: true, done_reason: 'length' }],
    [{ model: 'unexpected', done: true }],
  ]) await assert.rejects(generateLocalReply(options, async () => fakeStream(stream)), LocalChatError);
});
