'use strict';
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const {spawnSync} = require('node:child_process');
const sharp = require('sharp');
const {makeIcon} = require('./theme_icons');
const dir = path.resolve(__dirname,'..');
const root = path.resolve(dir,'../..');
const cache = path.join(root,'.build-cache');
const dist = path.join(root,'dist');
const manifest = require('../package.json');

function run(cmd,args,options) {
  const result = spawnSync(cmd,args,{stdio:'inherit',windowsHide:true,...options});
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('构建失败，退出码 '+result.status);
}
async function build() {
  if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('请在 Windows x64 上打包');
  const {packager} = await import('@electron/packager');
  const electronVersion = manifest.devDependencies.electron;
  const zipName = 'electron-v'+electronVersion+'-win32-x64.zip';
  const electronZipDir = path.join(cache,'electron');
  const cached = path.join(electronZipDir,zipName);
  if (fs.existsSync(cached)) {
    const expected = require('../node_modules/electron/checksums.json')[zipName];
    if (crypto.createHash('sha256').update(fs.readFileSync(cached)).digest('hex') !== expected)
      throw new Error('Electron 缓存校验失败');
  }
  fs.mkdirSync(cache,{recursive:true});
  fs.mkdirSync(dist,{recursive:true});
  const stage = fs.mkdtempSync(path.join(cache,'public-'));
  const app = path.join(stage,'app');
  const name = 'xuanwo-'+manifest.version+'-text-win-x64';
  const out = path.join(dist,name);
  if (fs.existsSync(out) || fs.existsSync(out+'.zip')) throw new Error('已有同名输出，请先移走旧构建。');
  try {
    fs.mkdirSync(app);
    for (const f of ['package.json','package-lock.json','图标.png','main.js','preload.js','advisor_preload.js','float_preload.js','renderer','scripts']) {
      fs.cpSync(path.join(dir,f),path.join(app,f),{recursive:true,filter:file=>{
        const base=path.basename(file);
        if (fs.lstatSync(file).isSymbolicLink()) throw new Error('不允许符号链接');
        return !base.startsWith('test_') && base!=='build_windows.js' &&
          (fs.statSync(file).isDirectory() || /\.(js|css|html|png|json)$/.test(base));
      }});
    }
    run(process.execPath,[process.env.npm_execpath,'ci','--omit=dev','--ignore-scripts','--no-audit','--no-fund'],{cwd:app});
    const icon = path.join(stage,'icon.ico');
    fs.writeFileSync(icon,await makeIcon(sharp,fs.readFileSync(path.join(app,'图标.png'))));
    const [bundle] = await packager({
      dir:app,out,name:'漩涡情感分析',executableName:'漩涡情感分析',
      platform:'win32',arch:'x64',appVersion:manifest.version,electronVersion,
      ...(fs.existsSync(cached)?{electronZipDir}:{}),
      asar:false,prune:false,icon,
    });
    fs.copyFileSync(path.join(root,'LICENSE'),path.join(bundle,'LICENSE-XUANWO.txt'));
    fs.copyFileSync(path.join(root,'README.md'),path.join(bundle,'README.md'));
    fs.copyFileSync(path.join(root,'examples','sample.txt'),path.join(bundle,'示例聊天.txt'));
    run('powershell.exe',['-NoProfile','-NonInteractive','-Command',
      "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; "+
      '[IO.Compression.ZipFile]::CreateFromDirectory($env:BUNDLE_DIR,$env:BUNDLE_OUT,[IO.Compression.CompressionLevel]::Optimal,$true)'],
      {env:{...process.env,BUNDLE_DIR:bundle,BUNDLE_OUT:out+'.zip'}});
    console.log(out+'.zip');
  } finally {
    if (fs.realpathSync.native(stage)===path.join(fs.realpathSync.native(cache),path.basename(stage)))
      fs.rmSync(stage,{recursive:true,maxRetries:3});
  }
}
build().catch(e=>{console.error(e);process.exitCode=1;});
