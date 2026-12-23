'use strict';

const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'home.js'), 'utf8');
const storage = new Map();
const fakeElement = () => ({
  textContent: '',
  innerHTML: '',
  style: {},
  classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
  setAttribute: () => {},
  removeAttribute: () => {},
  replaceChildren: () => {},
  appendChild: () => {},
  addEventListener: () => {},
  querySelector: () => null,
  querySelectorAll: () => [],
});
const sandbox = {
  console,
  document: { getElementById: fakeElement, querySelector: () => null, querySelectorAll: () => [] },
  localStorage: { getItem: (key) => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) },
  window: { addEventListener: () => {}, xuanwoApp: {} },
  setTimeout,
  clearTimeout,
};

vm.runInNewContext(`${source}\nthis.__deleteExports = { applyConfirmedWechatSessionDeletion, upsertAnalysisSession, state };`, sandbox, { filename: 'home.js' });

const { applyConfirmedWechatSessionDeletion, upsertAnalysisSession, state } = sandbox.__deleteExports;
state.user = { email: 'delete-test@example.com' };
state.selectedSessionId = 'session-a';
state.sessions = [{ id: 'session-a' }, { id: 'session-b' }];
state.previewRequestBodies.set('session-a', 'prepared');
state.previewRequestBodies.set('session-a:support', 'support');

// A failed request never invokes this confirmation-only transition, so both
// the visible session and its local references remain available for retry.
assert.equal(state.sessions.length, 2);
assert.equal(state.previewRequestBodies.has('session-a'), true);

applyConfirmedWechatSessionDeletion('session-a');
assert.deepEqual(state.sessions.map((session) => session.id), ['session-b']);
assert.equal(state.selectedSessionId, null);
assert.equal(state.previewRequestBodies.has('session-a'), false);
assert.equal(state.previewRequestBodies.has('session-a:support'), false);
assert.match(storage.get('xuanwo-local-analysis-sessions-v1'), /session-b/);
assert.doesNotMatch(storage.get('xuanwo-local-analysis-sessions-v1'), /session-a/);

state.sessions = [];
upsertAnalysisSession({ account: { wxid: 'account-a' }, conversation: { username: 'same-contact' }, server: { sessionId: 'source-a' } });
upsertAnalysisSession({ account: { wxid: 'account-b' }, conversation: { username: 'same-contact' }, server: { sessionId: 'source-b' } });
assert.equal(state.sessions.length, 2, '不同微信账号的同名联系人不能合并');
const deleting = state.sessions.find(session => session.accountWxid === 'account-a');
state.debugEvents = [{ payload: { server: { sessionId: 'source-a' } } }, { payload: { server: { sessionId: 'source-b' } } }];
applyConfirmedWechatSessionDeletion(deleting.id);
assert.equal(state.sessions[0].accountWxid, 'account-b');
assert.equal(state.debugEvents.length, 1);
assert.equal(state.debugEvents[0].payload.server.sessionId, 'source-b');

console.log('private session delete state tests passed');
