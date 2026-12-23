'use strict';

const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const homeSource = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'home.js'), 'utf8');
const sandbox = {
  console,
  document: { getElementById: () => null },
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  window: { addEventListener: () => {}, xuanwoApp: {} },
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
};

vm.runInNewContext(`${homeSource}
this.__noticeExports = { getAnalysisFailureNoticeKey, shouldShowAnalysisFailureNotice };`, sandbox, {
  filename: 'home.js',
});

const { getAnalysisFailureNoticeKey, shouldShowAnalysisFailureNotice } = sandbox.__noticeExports;
const failed = {
  type: 'xuanwo.analysis.failed',
  createdAt: '2026-08-06T12:00:00.000Z',
  error: { code: 'SOURCE_STORE_FAILED', message: '聊天记录保存失败，请检查网络后重试' },
};

assert.equal(getAnalysisFailureNoticeKey(failed), '2026-08-06T12:00:00.000Z|SOURCE_STORE_FAILED|聊天记录保存失败，请检查网络后重试');
assert.equal(shouldShowAnalysisFailureNotice(failed), true);
assert.equal(shouldShowAnalysisFailureNotice(failed), false);
assert.equal(shouldShowAnalysisFailureNotice({
  ...failed,
  error: { code: 'ACCOUNT_SYNC_FAILED', message: '微信账号同步失败' },
}), true);
assert.equal(shouldShowAnalysisFailureNotice({ ...failed, userNoticeHandled: true }), false);
assert.equal(getAnalysisFailureNoticeKey({ error: failed.error }), '');

assert.match(homeSource,/if \(result\.error\) return showToast\(result\.error\)/);

console.log('source failure notice mock tests passed');
