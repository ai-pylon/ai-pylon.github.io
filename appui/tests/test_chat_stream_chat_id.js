// The sidebar's stream request carries the SAVED chat's id (chat_id) next to the pool: llm_server keys background work started by the
// assistant's `parallel` tool on it. A field the serializer does not copy never reaches the server (it was missing once).
const assert = require('assert');
global.window = global;
global.document = {createElement() { return {}; }, addEventListener() {}};
require('../ui/content/chat-stream.js');

const t = window.AppUIChatStream.transports.systemLlm('/apps/ai/llm_server/v1');
const req = t.buildRequest('', {messages: [{role: 'user', content: 'hi'}], pool: 'tools/tool_runner.assistant', chat_id: 'ab12cd34ef56ab12'});
const body = JSON.parse(req.body);
assert.strictEqual(body.chat_id, 'ab12cd34ef56ab12');
assert.strictEqual(body.pool, 'tools/tool_runner.assistant');
assert.strictEqual(JSON.parse(t.buildRequest('', {messages: [], pool: 'p'}).body).chat_id, undefined, 'no chat_id when the page has none');
console.log('ok test_chat_stream_chat_id');
