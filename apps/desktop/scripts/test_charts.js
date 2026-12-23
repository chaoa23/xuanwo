'use strict';

const assert=require('node:assert/strict');
const {normalize}=require('../renderer/charts');
const labels=['一月','二月','三月','四月','五月','六月'];
const series=[{name:'你',values:[50,83,95,90,53,69]},{name:'对方',values:[40,65,73,92,99,85]}];
const specs=[
  {type:'line',title:'发言趋势',subtitle:'2026/1/1 – 2026/6/30 · 每月',labels,series,unit:'条'},
  {type:'stacked',title:'消息类型',labels,series:[{...series[0],name:'文字'},{...series[1],name:'语音'},{name:'图片',values:[21,32,16,23,42,56]}],unit:'条'},
  {type:'donut',title:'消息占比',subtitle:'全部非系统消息',labels:['你','对方','未知'],unit:'条',series:[{values:[1483,1025,5]}]},
  {type:'radar',title:'表达习惯',labels:['≤6 字','≥20 字','带问号','带表情','图音视频'],unit:'%',max:100,
    subtitle:'占各自消息的比例 · 各项可重叠',
    series:[{name:'你',values:[47.5,2.8,3.5,15.8,13.4]},{name:'对方',values:[50.4,3.2,5.1,17.2,5.5]}]},
  {type:'bubble',title:'每天的发言量',xLabel:'你',yLabel:'对方',unit:'条',points:labels.map((name,i)=>({name,x:series[0].values[i],y:series[1].values[i],size:i+1}))},
  {type:'heatmap',title:'聊天热度日历',labels:[...'一二三四五六日'],unit:'条',series:series.map((r,i)=>({name:'9/'+(i*7+1),values:[...r.values,i===1?null:0]}))},
  {type:'funnel',title:'每天聊了多少轮',unit:'天',labels:['有消息','双方发言','至少 4 轮','至少 10 轮'],series:[{values:[64,55,35,12]}]},
  {type:'rings',title:'聊天天数占比',labels:['你发言','对方发言','双方发言'],ratios:['3 / 4 天','4 / 4 天','1 / 4 天'],series:[{values:[75,100,25]}]},
];
for (const raw of specs) {
  const clean=normalize(raw);
  assert.equal(clean.type,raw.type);
  assert.deepEqual(normalize(clean),clean);
  assert.equal(normalize({...raw,title:''}),null);
}
const radar=normalize(specs[3]);
assert.equal(radar.max,50.4,'旧数据的 max=100 不压缩雷达图');
assert.deepEqual(radar.series,specs[3].series);
assert.equal(normalize({...specs[3],max:undefined}).max,50.4);
assert.equal(normalize({...specs[3],series:[{values:[0,0,0,0.0456,0]}]}).max,.0456);
assert.equal(normalize({...specs[3],series:[{values:[0,0,0,0,0]}]}),null);
assert.equal(normalize({...specs[3],series:[{values:[0,0,0,0,100]}]}).max,100);
assert.equal(normalize({...specs[0],max:200}).max,200,'不改变其他图表的固定上限');
for (const invalid of [undefined,{},null,{type:'constructor'},{type:'__proto__'},
  {...specs[0],labels:[]},{...specs[0],series:[{values:[1,2]}]},
  {...specs[1],series:[{values:[1,2,3,4,5,-6]}]},
  {...specs[4],points:[{x:1e-320,y:0,size:1}]},{...specs[4],points:[{x:Infinity,y:0,size:1}]},
  {...specs[5],series:[{name:'空',values:Array(7).fill(null)}]},
  {...specs[6],series:[{values:[90,80,81,70]}]},{...specs[7],series:[{values:[101,80,21]}]},
]) assert.equal(normalize(invalid),null);
console.log('图表数据校验通过');

if (process.versions.electron && process.env.XUANWO_CHART_TEST_DIR) {
  const {app,BrowserWindow}=require('electron');
  const path=require('node:path'),fs=require('node:fs');
  const dir=process.env.XUANWO_CHART_TEST_DIR;
  app.setPath('userData',dir);
  app.whenReady().then(async()=>{
    const file=name=>fs.readFileSync(path.resolve(__dirname,'../renderer',name),'utf8');
    const win=new BrowserWindow({width:900,height:1370,useContentSize:true,show:false,
      webPreferences:{backgroundThrottling:false,offscreen:true,nodeIntegration:false,contextIsolation:true}});
    const html='<meta charset="utf-8"><style>'+file('home.css')+file('charts.css')+
      'body{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;padding:16px;background:#EDF3F2;height:auto}.session-chart{background:white;border-radius:16px;padding:16px;}</style><script>'+
      file('charts.js')+'</script><body><script>for(const s of '+JSON.stringify(specs)+') document.body.append(SessionCharts.create(s))</script>';
    await win.loadURL('data:text/html;charset=UTF-8,'+encodeURIComponent(html));
    const evaluate=s=>win.webContents.executeJavaScript(s);
    await evaluate('document.fonts.ready.then(()=>true)');
    await new Promise(done=>setTimeout(done,500));
    assert.equal(await evaluate("document.querySelectorAll('.sc-plot').length"),8);
    assert.equal(await evaluate("document.querySelectorAll('.sc-heatmap .sc-point').length"),13);
    assert.equal(await evaluate("document.querySelectorAll('.sc-point').length"),46);
    fs.writeFileSync(path.join(dir,'charts.png'),(await win.webContents.capturePage()).toPNG());
    assert.equal(await evaluate("document.querySelector('.sc-point').dispatchEvent(new Event('pointerenter'));document.querySelector('.sc-tip').hidden"),false);
    assert.equal(await evaluate("document.querySelector('.sc-zoom').click();document.querySelector('.sc-dialog').open"),true);
    await evaluate("document.querySelector('.sc-dialog .sc-zoom').click()");
    assert.equal(await evaluate("!!document.querySelector('.sc-dialog[open]')"),false);
    const checkRadar=selector=>evaluate(`(() => {
      const panel=document.querySelector('${selector}');
      const grid=panel.querySelector('.sc-plot > polygon').points[0];
      const [mine,theirs]=panel.querySelectorAll('.sc-plot > polygon[fill-opacity]');
      const y=panel.querySelector('.sc-plot > line').y1.baseVal.value;
      const ratio=(y-mine.points[0].y)/(y-grid.y);
      const peak=theirs.points[0];
      panel.querySelector('.sc-point').dispatchEvent(new Event('pointerenter'));
      const tooltip=panel.querySelector('.sc-tip').textContent;
      return Math.abs(peak.y-grid.y)<.01 && Math.abs(ratio-47.5/50.4)<.0001 &&
        panel.querySelector('.sc-note').textContent.includes('外圈 50.4%') &&
        tooltip.includes('你 47.5%') && tooltip.includes('对方 50.4%') && !tooltip.includes('/');
    })()`);
    assert.ok(await checkRadar('.sc-radar'),'按共有峰值绘制，悬浮显示原始百分比');
    await evaluate("document.querySelector('.sc-radar .sc-zoom').click()");
    assert.ok(await checkRadar('.sc-dialog .sc-radar'),'放大后保持同一上限');
    await evaluate("document.querySelector('.sc-dialog .sc-zoom').click()");
    console.log('图表交互和放大窗口验证通过');
    win.destroy();
    app.quit();
  }).catch(e=>{console.error(e);app.exit(1);});
}
