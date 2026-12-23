'use strict';

const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const homeSource = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'home.js'), 'utf8');
const homeSandbox = {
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
this.__homeFailureExports = { getAiErrorMessage };`, homeSandbox, { filename: 'home.js' });

const { getAiErrorMessage } = homeSandbox.__homeFailureExports;
assert.equal(getAiErrorMessage({code:'ANALYSIS_TASK_INVALID'}),'分析任务信息无效，请重新分析');
const {importText}=require('./import_text');
const {test}=require('node:test');
test('读取失败不暴露系统路径，不触发分析',async()=>{
  const ai={getSettings:()=>({baseUrl:'https://example.com/v1',model:'mock'}),storeSource:assert.fail};
  const dialog={showOpenDialog:async()=>({filePaths:[path.join(__dirname,'missing-private-file.txt')]}),showMessageBox:assert.fail};
  const result=await importText(dialog,null,ai);
  assert.match(result.error,/无法导入/);
  assert.doesNotMatch(result.error,/missing-private|ENOENT/);
  assert.equal(result.analysis,undefined);
});
test('解析成功但本地保存失败，界面只返回通用错误',async()=>{
  const ai={getSettings:()=>({baseUrl:'https://example.com/v1',model:'mock'}),storeSource(){throw new Error('private-data');}};
  const dialog={showOpenDialog:async()=>({filePaths:[path.resolve(__dirname,'../../../examples/sample.txt')]}),showMessageBox:async()=>({response:1})};
  const result=await importText(dialog,null,ai);
  assert.match(result.error,/本机存储/);
  assert.doesNotMatch(result.error,/private-data/);
  assert.equal(result.analysis,undefined);
});
