'use strict';

// 全部图标共用 24 像素坐标、圆头描边和随文字颜色变化的淡色填充。
(()=>{
  const line=d=>'<path d="'+d+'"/>';
  const tint=(d,opacity='.14')=>'<path d="'+d+'" fill="currentColor" fill-opacity="'+opacity+'"/>';
  const dot=(x,y,r=1.2)=>'<circle fill="currentColor" stroke="none" cx="'+x+'" cy="'+y+'" r="'+r+'"/>';
  const ring=(x,y,r)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'"/>';
  const box=(x,y,w,h,r=2.4,fill=false)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'"'+
    (fill?' fill="currentColor" fill-opacity=".14"':'')+'/>';
  const face=ring(12,12,9.25)+dot(8.5,10)+dot(15.5,10);
  const page=box(4,3,16,18,3);
  const clock=ring(12,12,9.25)+line('M12 6.6V12l3.6 2.2');
  const voice=line('M3 10v4m4.5-7.5v11M12 3v18m4.5-13v8M21 10v4');
  const pair=ring(8.5,8,3.6)+tint('M2 20c0-3.7 2.5-5.7 6.5-5.7s6.5 2 6.5 5.7Z')+
    line('M15.1 4.5a3.5 3.5 0 0 1 0 7M17.7 14.7c2.8.6 4.3 2.4 4.3 5.3h-3.5');
  const chat=tint('M7.2 4h9.6A4.7 4.7 0 0 1 21.5 8.7v4.6a4.7 4.7 0 0 1-4.7 4.7h-6.4l-5.8 3 .8-3.4a4.7 4.7 0 0 1-2.9-4.3V8.7A4.7 4.7 0 0 1 7.2 4Z');
  const leaf=tint('M4.5 14c0-5.6 4-8.3 9-8.7C16 5.1 19 4 20.5 2.7 21 14 17.8 19 11.6 19.5 7 20 4.5 17.5 4.5 14Z')+
    line('M3 21C6 17.1 10 13.3 14.5 10.5');
  const pen=tint('M4 20l1.2-5.2L16.4 3.6a2.8 2.8 0 0 1 4 4L9.2 18.8Z')+line('m14.2 5.8 4 4M14 20h6.5');
  const shield=tint('M12 2.5c2.5 1.6 5.4 2.6 8.3 3v5c0 5.5-3.6 9.2-8.3 11-4.7-1.8-8.3-5.5-8.3-11v-5c2.9-.4 5.8-1.4 8.3-3Z');
  const symbols={
    'ico-home':tint('M3.2 10.8a2 2 0 0 1 .75-1.6l6.5-5.4a2.4 2.4 0 0 1 3.1 0l6.5 5.4a2 2 0 0 1 .75 1.6v7.4A2.8 2.8 0 0 1 18 21H6a2.8 2.8 0 0 1-2.8-2.8Z')+line('M9.3 16.7h5.4'),
    'ico-folder':tint('M2.5 7a3 3 0 0 1 3-3h3.6c1.9 0 2.6 2.6 4.6 2.6h4.8a3 3 0 0 1 3 3V17a3 3 0 0 1-3 3h-13a3 3 0 0 1-3-3Z')+line('M2.5 10h19M6.5 14.3h5'),
    'ico-new':line('M12 4v16M4 12h16'),
    'ico-settings':tint('M9.3 4.1 10 2h4l.7 2.1 2.1 1.2 2.2-.4 2 3.5-1.5 1.7v3.8l1.5 1.7-2 3.5-2.2-.4-2.1 1.2L14 22h-4l-.7-2.1-2.1-1.2-2.2.4-2-3.5 1.5-1.7v-3.8L3 8.4l2-3.5 2.2.4Z')+ring(12,12,3.4),
    'ico-shield':shield+line('m8.4 11.8 2.5 2.5 4.9-5.1'),
    'ico-eye':line('M2 12Q5.4 5 12 5t10 7q-3.4 7-10 7T2 12Z')+ring(12,12,3.1),
    'ico-eye-off':line('m3 3 18 18M9 5.4A10 10 0 0 1 12 5q6.6 0 10 7a16 16 0 0 1-2.6 3.7M5.1 7.6A17 17 0 0 0 2 12q3.4 7 10 7a10 10 0 0 0 4.6-1.1M9 10a3.4 3.4 0 0 0 4.9 4.8'),
    'ico-search':ring(10.4,10.4,7.3)+line('m16 16 5 5'),
    'ico-clock':clock,
    'ico-report':page+line('M8 7h8M8 16v-2m4 2v-5m4 5v-3'),
    'ico-bubble':chat+dot(7.8,11)+dot(12,11)+dot(16.2,11),
    'ico-context':box(2.5,4,19,16,3)+tint('M14.5 4h4a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3h-4Z','.22'),
    'ico-fullscreen':line('M3.5 9V5.5q0-2 2-2H9m6 0h3.5q2 0 2 2V9m0 6v3.5q0 2-2 2H15m-6 0H5.5q-2 0-2-2V15'),
    'ico-restore':line('M9 3v4q0 2-2 2H3m12-6v4q0 2 2 2h4M3 15h4q2 0 2 2v4m6 0v-4q0-2 2-2h4'),
    'ico-wave':line('M2 12h4.4L10 4l4.2 16 3.4-8H22'),
    'ico-user':ring(12,7.4,4.1)+tint('M4.2 20.5c0-4 3-6.1 7.8-6.1s7.8 2.1 7.8 6.1Z'),
    'ico-plug':tint('M5.5 8h13v3a6.5 6.5 0 0 1-13 0Z')+line('M9 2.8V8m6-5.2V8m-3 9.5v4M4 8h16'),
    'ico-clipboard':line('M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M8 12h8m-8 4h5')+box(8,2.5,8,5,2,true),
    'ico-close':line('m6 6 12 12M18 6 6 18'),
    'ico-delete':line('M3 6h18M9 6V4q0-1.5 1.5-1.5h3Q15 2.5 15 4v2m-5 5v5m4-5v5')+tint('M5.5 6h13l-.9 12.6q-.2 2.4-2.6 2.4H9q-2.4 0-2.6-2.4Z'),
    'ico-edit':pen,
    'ico-history':line('M3.2 9.4A9.3 9.3 0 1 1 3.5 16m8.5-9v5l3.3 2')+dot(3,12.5),
    'ico-practice':box(3,3,14,14,3)+line('M7 8h6m-6 4h4m10-5v10a4 4 0 0 1-4 4H7'),
    'ico-talk':line('M12 3.6C5.1 3.6 0 9.5 4 16l-1 5 5.2-2a9.3 8.6 0 0 0 12.8-7')+
      tint('M18 2q.6 3.4 4 4-3.4.6-4 4-.6-3.4-4-4 3.4-.6 4-4Z','.24')+line('M7.5 10h4m-4 3.5h8'),
    'report-overview':box(3,3,7,10,2,true)+box(14,3,7,6,2)+box(3,17,7,4,1.6)+box(14,13,7,8,2,true),
    'report-spark':tint('M9.5 3c.9 5.1 2.9 7.1 8 8-5.1.9-7.1 2.9-8 8-.9-5.1-2.9-7.1-8-8 5.1-.9 7.1-2.9 8-8Z')+line('M18.5 2v5M16 4.5h5M19 15v6m-3-3h6'),
    'report-pair':pair,
    'report-dialogue':tint('M6 3.5h7a3.5 3.5 0 0 1 3.5 3.5v3.5A3.5 3.5 0 0 1 13 14H9l-5 3 .6-3.4A3.5 3.5 0 0 1 2.5 10.5V7A3.5 3.5 0 0 1 6 3.5Z')+
      line('M19.7 8.5q2 1 2 3.5v3q0 2-2 3l.6 3.4-5.2-3H12q-2 0-3-1.4M7 8.8h5'),
    'report-timeline':ring(5.5,5.5,2.5)+ring(18.5,18.5,2.5)+line('M8 5.5h9a3.25 3.25 0 1 1 0 6.5H7a3.25 3.25 0 1 0 0 6.5h9'),
    'report-heart':tint('M12 21S2.5 15 2.5 8.8a5.3 5.3 0 0 1 9.5-3.2 5.3 5.3 0 0 1 9.5 3.2C21.5 15 12 21 12 21Z','.17'),
    'report-chart':box(2.8,11.5,4,9,1.4,true)+box(10,3.5,4,17,1.4,true)+box(17.2,7.5,4,13,1.4,true),
    'report-sun':tint('M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0Z')+line('M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5'),
    'report-leaf':leaf,
    'report-hour':line('M5 3h14M5 21h14M7 3v2.5c0 3 2.5 4.4 5 6.5-2.5 2.1-5 3.5-5 6.5V21m10 0v-2.5c0-3-2.5-4.4-5-6.5 2.5-2.1 5-3.5 5-6.5V3')+line('M8.2 7.8h7.6M8 17.7h8'),
    'report-calendar':box(3,5,18,16,3)+line('M7.5 2.5v5m9-5v5M3 10.5h18')+dot(8,14.5)+dot(12,14.5)+dot(16,14.5)+dot(8,18),
    'report-smile':face+line('M8 14a4.8 4.8 0 0 0 8 0'),
    'report-sad':face+line('M8.2 16a4.6 4.6 0 0 1 7.6 0'),
    'report-image':box(2.5,4,19,16,3)+tint('m3 17 5-5a1.5 1.5 0 0 1 2 0l4.7 4.5L17 14a1.5 1.5 0 0 1 2 0l2.5 2.5v.5a3 3 0 0 1-3 3h-13Q3 20 3 17Z')+dot(15.7,9,1.7),
    'report-voice':voice,
    'report-link':line('m10.3 7.2 2.3-2.4a4.8 4.8 0 0 1 6.8 6.8L17 14m-6.6 5.1a4.8 4.8 0 0 1-6.8-6.8L6.2 9.7m4.2 9.4 2.5-2.5M8.5 15.5l7-7'),
    'report-question':ring(12,12,9.4)+line('M9.2 9a2.9 2.9 0 1 1 4.2 2.6q-1.4.8-1.4 2.1')+dot(12,17),
    'report-check':ring(12,12,9.4)+line('m7.6 12.2 3 3 5.9-6.1'),
    'report-flag':tint('M5 4.5q3.6-2.8 8-1c3 1.2 4.5 1 7.5-.5v10c-3 1.5-4.5 1.7-7.5.5q-4.4-1.8-8 1Z')+line('M5 3v18'),
    'report-hash':line('M5 8.5h16M3 15.5h16M10 3 7 21M17 3l-3 18'),
    'report-text':line('M3.5 5h17M3.5 9.7h12M3.5 14.3h17M3.5 19h8'),
    'report-book':tint('M2.5 5.2q4.5-2.4 9.5.5v14q-5-2.9-9.5-.5Z')+line('M12 5.7q5-2.9 9.5-.5v14q-4.5-2.4-9.5.5'),
    'report-pie':line('M10 3a9 9 0 1 0 11 11H10Z')+tint('M14 2.5V10h7.5A9 9 0 0 0 14 2.5Z','.27'),
    'report-money':ring(12,12,9.7)+line('m8.4 7.2 3.6 4.3 3.6-4.3M8.4 11.7h7.2m-7.2 3h7.2M12 12v5.5'),
    'report-call':tint('M8 3H5a2 2 0 0 0-2 2 17 17 0 0 0 16 16 2 2 0 0 0 2-2v-3l-5.4-2.2-2.4 2a13 13 0 0 1-5-5l2-2.4Z'),
    'report-bolt':tint('m13.7 2-10 12h7.4l-.8 8 10-12h-7.4Z','.2'),
    'report-alert':tint('M10.2 4.2a2 2 0 0 1 3.6 0L22 18a2 2 0 0 1-1.8 3H3.8A2 2 0 0 1 2 18Z')+line('M12 9v4')+dot(12,17),
    'report-table':box(3,4,18,16,2.6)+line('M3 9h18M3 14.5h18M9 9v11'),
    'report-quote':tint('M3.5 12.5V8A2 2 0 0 1 5.5 6H10v7c0 3.4-2.2 5-5.5 5.5L7 13H4a.5.5 0 0 1-.5-.5ZM14 12.5V8a2 2 0 0 1 2-2h4.5v7c0 3.4-2.2 5-5.5 5.5l2.5-5.5h-3a.5.5 0 0 1-.5-.5Z'),
    'report-pattern':ring(6,6,3.3)+ring(18,6,3.3)+ring(12,18,3.3)+line('M9.5 6h5M7.5 9l3 6m3 0 3-6'),
    'report-topic':tint('M3 4.5A1.5 1.5 0 0 1 4.5 3h7.2l9.1 9.1a2 2 0 0 1 0 2.8l-5.9 5.9a2 2 0 0 1-2.8 0L3 11.7Z')+dot(7.6,7.6,1.5),
    'report-star':tint('m12 2.5 3 6 6.7 1-4.8 4.7 1.2 6.6-6.1-3.1-6.1 3.1 1.2-6.6-4.8-4.7 6.7-1Z'),
    'report-card':box(2.5,4.5,19,15,2.8)+ring(8.4,10.4,2.1)+line('M5.3 15.6c.8-2.6 5.4-2.6 6.2 0m2.5-6h4m-4 4h3'),
    'report-streak':tint('M12 21.5c-6.2 0-9.3-6.1-6.1-11.9L8.5 13c2.2-3 2.7-6.9 2.2-10.5 5.7 3.1 8.8 7.9 8.8 12a7.4 7.4 0 0 1-7.5 7Z')+line('M10 20.5q-1.4-3 2.8-6.4 3.3 3.9 1.6 6.4'),
    'report-peace':tint('M12 20.8S2.5 15.2 2.5 8.8A5.4 5.4 0 0 1 12 5.5a5.4 5.4 0 0 1 9.5 3.3C21.5 15.2 12 20.8 12 20.8Z')+line('m8 11 2.6 2.6 5.2-5'),
    'compass':ring(12,12,9.6)+tint('m16.5 7.5-2.8 6.2-6.2 2.8 2.8-6.2Z','.35')+dot(12,12,1),
    voice,clock,
    'copy':box(8,8,13,13,2.8,true)+line('M15.5 4.5A2.8 2.8 0 0 0 13 3H5.8A2.8 2.8 0 0 0 3 5.8V13a2.8 2.8 0 0 0 1.5 2.5'),
    'check':line('m5 12 4.5 4.5L19 7'),
    'context':pair,
    'notes':line('M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6')+tint('M9 15l.9-4 8-8A2.2 2.2 0 0 1 21 6l-8 8Z'),
  };
  const sprite=document.querySelector('svg[data-icons] defs');
  sprite.innerHTML=Object.entries(symbols).map(([key,value])=>
    '<symbol id="'+key+'" viewBox="0 0 24 24">'+value+'</symbol>').join('');
})();
