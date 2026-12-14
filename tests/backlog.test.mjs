import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildBacklog, meetingSchedule, meetingMoment, syncHealthCopy, WEEKLY_MEETING_MARKER } from '../backlog.js';
import { MEETING_FOLDER } from '../meetingNote.js';
import { bodyWithText, changedFields } from '../noteTidy.js';

const mainSrc=fs.readFileSync(new URL('../main.js',import.meta.url),'utf8');
const method = name => {
  const m=new RegExp(`\\n    (async )?${name}\\(`).exec(mainSrc); assert.ok(m, `${name} 없음`);
  const a=m.index+1,b=mainSrc.indexOf('\n    }\n',a)+6;
  return eval('('+mainSrc.slice(a,b).trim().replace(new RegExp(`^(async )?${name}\\(`),(_,as)=>`${as||''}function ${name}(`)+')');
};

const now = new Date('2026-12-10T03:00:00Z'); // 목 12:00 KST
const base = { now, today: '2026-12-10', brands: [{ id:'l', name:'로하이스튜디오' }], viewer:{role:'MASTER',name:'Boss'} };

test('피드 7/14/28일은 주의/경고/긴급이며 수집 실패는 오판하지 않는다', () => {
  const acc = [{ id:'a', brand_id:'l' }];
  const run = day => buildBacklog({ ...base, igAccounts:acc, feedLoaded:true, posts:[{ brand_id:'l', published_at:day }] }).find(x=>x.kind==='feed_gap');
  assert.equal(run('2026-12-03').severity,'warn');
  assert.equal(run('2026-11-26').severity,'danger');
  assert.equal(run('2026-11-12').severity,'critical');
  assert.equal(buildBacklog({ ...base, igAccounts:acc, feedLoaded:true, feedError:true }).some(x=>x.kind==='feed_gap'), false);
  const stale=buildBacklog({ ...base, igAccounts:acc, feedLoaded:true, feedFreshByAccount:{a:false}, posts:[] });
  assert.equal(stale.some(x=>x.kind==='feed_gap'),false);
  assert.equal(stale.some(x=>x.kind==='sync_health'&&x.roles?.includes('MASTER')),true);
});

test('회의 기본 월요일 11시와 관리자 설정을 따른다', () => {
  assert.deepEqual(meetingSchedule([]), { weekday:1,time:'11:00',row:null });
  const row={ id:'r', memo:WEEKLY_MEETING_MARKER, weekdays:[4], time_of_day:'15:30:00' };
  assert.equal(meetingSchedule([row]).time,'15:30');
  assert.equal(meetingMoment(now,{weekday:4,time:'11:00'}).week,'2026-12-07');
  assert.equal(buildBacklog({ ...base, meetingSchedule:{weekday:4,time:'11:00'}, notes:[] }).some(x=>x.kind==='weekly_meeting'),true);
  assert.equal(buildBacklog({ ...base, meetingSchedule:{weekday:4,time:'13:00'}, notes:[] }).some(x=>x.kind==='weekly_meeting'),false);
});

test('회의 설정은 활성 MASTER 생성 행만 신뢰한다', () => {
  const rows=[
    { id:'staff', memo:WEEKLY_MEETING_MARKER, active:true, creator_user_id:'staff', weekdays:[5], time_of_day:'18:00' },
    { id:'off', memo:WEEKLY_MEETING_MARKER, active:false, creator_user_id:'master', weekdays:[6], time_of_day:'19:00' },
    { id:'master', memo:WEEKLY_MEETING_MARKER, active:true, creator_user_id:'master', weekdays:[2], time_of_day:'10:30' },
  ];
  assert.deepEqual(meetingSchedule(rows, new Set(['master'])), { weekday:2,time:'10:30',row:rows[2] });
});

test('회의록을 만들면 회의 알림이 사라진다', () => {
  const notes=[{ body:'<!--p {"kind":"meeting","week":"2026-12-07"}-->\n본문' }];
  assert.equal(buildBacklog({ ...base, meetingSchedule:{weekday:1,time:'11:00'}, notes }).some(x=>x.kind==='weekly_meeting'),false);
});

test('촬영·시즌·재고·CS·생산·수집 조건은 일을 하면 사라진다', () => {
  const dirty=buildBacklog({ ...base,
    shoot:{ missing:[{id:'s',name:'26SS',noShoot:true,noOpen:true}], upcoming:[{id:'n',title:'촬영',d:1,stage:'D-1',notReady:2,warn:true}] },
    seasons:[{id:'s',name:'26SS'}], notes:[],
    inventoryCounts:{negative:[{id:'i',name:'티',on_hand:-1}],reorder:[]},
    cs:[{id:'c',kind:'반품',status:'접수',occurred_on:'2026-12-08'}],
    vendors:[{name:'공장',jobs:[{id:'j',title:'생산',status:'doing'}]}],
    channelHealth:[{mall_key:'m',brand:'하이헤이호',status:'down'}]
  });
  for (const k of ['shoot_date','open_date','sample_check','season_home','inventory_negative','cs_due','vendor_due','sync_health']) assert.ok(dirty.some(x=>x.kind===k),k);
  const clean=buildBacklog({ ...base, shoot:{missing:[],upcoming:[]}, seasons:[], notes:[{body:'<!--p {"kind":"meeting","week":"2026-12-07"}-->\n'}], inventoryCounts:{negative:[],reorder:[]}, cs:[],vendors:[],channelHealth:[] });
  assert.equal(clean.length,0);
});

test('D-2 미도착 샘플도 처리 전에는 사라지지 않는다', () => {
  const rows=buildBacklog({ ...base, shoot:{missing:[],upcoming:[{id:'n',src:'note',title:'촬영',d:2,stage:'D-3',notReady:3,warn:true}]} });
  assert.equal(rows.find(x=>x.kind==='sample_check')?.ref,'n');
});

test('담당자는 at 배열까지 따르고 담당 밖 MASTER·무배정 브랜드 STAFF에 노출하지 않는다', () => {
  const todo={id:'t',title:'지연',due:'2026-12-09',at:['Alice'],brand_id:'b'};
  const alice=buildBacklog({...base,todos:[todo],viewer:{role:'STAFF',name:'Alice'},allowedBrandIds:['b']});
  const bob=buildBacklog({...base,todos:[todo],viewer:{role:'STAFF',name:'Bob'},allowedBrandIds:['b']});
  const master=buildBacklog({...base,todos:[todo],viewer:{role:'MASTER',name:'Boss'},allowedBrandIds:[]});
  assert.equal(alice.some(x=>x.kind==='todo_due'),true);
  assert.equal(bob.some(x=>x.kind==='todo_due'),false);
  assert.equal(master.some(x=>x.kind==='todo_due'),false);
  const brandOnly=buildBacklog({...base,todos:[{id:'b',title:'브랜드 일',due:'2026-12-09',brand_id:'b'}],viewer:{role:'STAFF',name:'Bob'},allowedBrandIds:[]});
  assert.equal(brandOnly.some(x=>x.kind==='todo_due'),false);
  const assignedWrongBrand=buildBacklog({...base,todos:[{...todo,at:['Bob']}],viewer:{role:'STAFF',name:'Bob'},allowedBrandIds:[]});
  assert.equal(assignedWrongBrand.some(x=>x.kind==='todo_due'),false);
});

test('회의 시스템 루틴은 별도 routine_due로 남지 않고 자료 미준비는 거짓 알림을 만들지 않는다', () => {
  const routine={id:'r',memo:WEEKLY_MEETING_MARKER};
  const rows=buildBacklog({...base,notesReady:false,routinesReady:false,seasons:[{id:'s',name:'시즌'}],notes:[],routineRows:[{routine,date:'2026-12-08',title:'주간 회의'}]});
  assert.equal(rows.some(x=>x.kind==='weekly_meeting'||x.kind==='season_home'||x.kind==='routine_due'),false);
});

test('출고 완료 시즌은 시즌페이지 누락 경고 대상이 아니다', () => {
  const rows=buildBacklog({...base,seasons:[{id:'s',name:'끝난 시즌',currentStage:'shipping'}],notes:[]});
  assert.equal(rows.some(x=>x.kind==='season_home'),false);
});

test('전 화면 띠는 중앙 창 렌더에서 공통으로 붙고 클릭 상태는 화면 이동 전에 정한다', async () => {
  const src=await import('node:fs/promises').then(fs=>fs.readFile(new URL('../main.js',import.meta.url),'utf8'));
  assert.match(src,/body = this\._withBacklog\(w\.view, body\)/);
  const go=src.slice(src.indexOf('goBacklog(id)'),src.indexOf('//  C4.',src.indexOf('goBacklog(id)')));
  assert.ok(go.indexOf("if (r.view === 'calendar' && r.date)") < go.indexOf("this.switchView(r.view || 'home')"));
  assert.match(src,/if \(r\.view === 'sns'\) \{ this\.snsMode = 'posts'/);
  assert.match(src,/\.from\('ig_media'\)\.select\('media_id,account_id,brand_id,posted_at,fetched_at'\)/);
  assert.match(src,/\.\.\.\(this\._backlogNotes \|\| \[\]\), \.\.\.\(this\.noteList \|\| \[\]\)/);
  assert.match(src,/todosReady: true/);
  assert.match(src,/this\._routineOccurrencesError = !!oo\.error/);
  assert.match(src,/if \(this\._devPreviewBacklog\) \{ this\._igLoaded = true/);
  assert.match(src,/if \(this\._devPreviewBacklog\) \{ this\._snsPosts\.loaded = true/);
  assert.match(src,/if \(this\._devPreviewBacklog\) \{ this\._backlogLoaded = true/);
  assert.match(src,/id: 'preview-meeting-routine', creator_user_id: this\.currentUser\.id/);
  assert.match(src,/this\._reconcileBacklogNotes\(/);
  assert.match(src,/if \(force && this\._canMenu\('reminders'\)\)/);
});

test('모바일 홈 KPI 제목은 카드 폭 안에서 줄바꿈한다', async () => {
  const css=await import('node:fs/promises').then(fs=>fs.readFile(new URL('../style.css',import.meta.url),'utf8'));
  assert.match(css,/@media screen and \(max-width: 430px\)[\s\S]*?\.home-sales-kpis \.hk-label\{[^}]*white-space:normal[^}]*word-break:keep-all;overflow-wrap:normal/);
  assert.match(css,/\.home-sales-kpis \.hk-card\{[^}]*width:100%;max-width:100%/);
  assert.match(css,/@container \(max-width:480px\)[\s\S]*?\.hk-grid5\.home-sales-kpis\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css,/\.backlog-drawer \.hk-top\{display:flex;align-items:flex-start;justify-content:space-between/);
});

test('강제 갱신 메모 병합은 서버 최신·삭제를 반영하고 현재 편집만 보호한다', () => {
  const reconcile=method('_reconcileBacklogNotes');
  const local=[
    {id:'newer',folder:MEETING_FOLDER,body:'[ ] 옛값',updated_at:'2026-12-10T00:00:00Z'},
    {id:'gone',folder:MEETING_FOLDER,body:'[ ] 삭제됨',updated_at:'2026-12-10T00:00:00Z'},
    {id:'other',folder:'일반',body:'유지'},
  ];
  const ctx={noteList:local,_curNote:()=>null,_backlogNotes:[]};
  reconcile.call(ctx,[{id:'newer',folder:MEETING_FOLDER,body:'[x] 최신',updated_at:'2026-12-11T00:00:00Z'}]);
  assert.equal(ctx.noteList.find(n=>n.id==='newer').body,'[x] 최신');
  assert.equal(ctx.noteList.some(n=>n.id==='gone'),false);
  assert.equal(ctx.noteList.some(n=>n.id==='other'),true);

  const dirty={id:'dirty',folder:MEETING_FOLDER,title:'원래',body:'[ ] 편집 전',updated_at:'2026-12-10T00:00:00Z'};
  const oldDocument=globalThis.document;
  globalThis.document={getElementById:()=>({dataset:{id:'dirty'},value:'화면에서 편집'})};
  try {
    const editing={noteList:[dirty],_curNote:()=>dirty,_noteTyped:()=>'[ ] 입력 중',_backlogNotes:[]};
    reconcile.call(editing,[{...dirty,title:'서버',body:'[x] 서버 완료',updated_at:'2026-12-11T00:00:00Z'}]);
    assert.equal(editing.noteList[0],dirty);
  } finally { globalThis.document=oldDocument; }
});

test('프로젝트 할 일은 1000행씩 전수조회하고 중간 실패를 성공으로 오판하지 않는다', async () => {
  const fetchTodos=method('_fetchBacklogProjectTodos');
  const rows=Array.from({length:1001},(_,i)=>({id:String(i).padStart(4,'0')}));
  const calls=[];
  const ctx={supabase:{from:()=>({select(){return this},order(){return this},range(a,b){calls.push([a,b]);return Promise.resolve({data:rows.slice(a,b+1),error:null})}})}};
  assert.equal((await fetchTodos.call(ctx)).length,1001);
  assert.deepEqual(calls,[[0,999],[1000,1999]]);
  const bad={supabase:{from:()=>({select(){return this},order(){return this},range(a){return Promise.resolve(a?{data:null,error:new Error('page2')}:{data:rows.slice(0,1000),error:null})}})}};
  await assert.rejects(()=>fetchTodos.call(bad),/page2/);
});

test('접어도 지우는 상태가 없고 심각한 일이 맨 위다', () => {
  const x=buildBacklog({ ...base, inventoryCounts:{negative:[{id:'i',name:'A',on_hand:-2}],reorder:[]}, channelHealth:[{mall_key:'m',status:'late'}] });
  assert.equal(x[0].severity,'critical');
  assert.ok(x.every(r=>!('dismissed' in r)&&!('read' in r)));
});

test('수집 경고는 채널·관측 사유·마지막 정상일을 사람 말로 보여준다', () => {
  assert.deepEqual(syncHealthCopy({brand:'로하이스튜디오',channel:'29cm',mall_key:'29cm-rohi',status:'down',last_sync_at:'2026-12-10T01:00:00Z',failure_reason:'아이디 또는 비밀번호가 일치하지 않습니다'}), {
    title:'로하이스튜디오 · 29CM 수집을 확인하세요',
    detail:'로그인 거절(아이디/비밀번호 불일치 응답) · 마지막 정상 수집 12/10 · 수집 끊김',
  });
  assert.equal(syncHealthCopy({channel:'eland',status:'down',last_sync_at:'2026-11-24',failure_reason:'FAILED_PASSWORD_EXPIRATION'}).detail,
    '비밀번호 만료 · 마지막 정상 수집 11/24 · 수집 끊김');
  assert.equal(syncHealthCopy({channel:'cafe24',status:'late',last_sync_at:'2026-12-14',failure_reason:'unknown text'}).detail,
    '마지막 정상 수집 12/14 · 수집 지연');
  assert.equal(syncHealthCopy({channel:'instagram',status:'down',failure_reason:'앱 권한 없음(#10) — Meta 앱 설정 확인 필요'}).detail,
    'Meta 앱 권한 없음(#10) · 수집 끊김');
});

test('홈 진입 자동 팝업은 같은 방문에 한 번이고 다른 팝업을 덮지 않는다', () => {
  const sync=method('_syncBacklogHomeVisit'), close=method('closeGlobalModal');
  const oldDocument=globalThis.document, oldTimeout=globalThis.setTimeout;
  const box={style:{display:'none'},innerHTML:'',querySelector:sel=>sel==='.backlog-drawer'&&box.innerHTML.includes('backlog-drawer')?{}:null};
  const queued=[]; globalThis.setTimeout=fn=>{queued.push(fn);return 1}; globalThis.document={getElementById:()=>box};
  try {
    const ctx={macMode:false,currentView:'home',_backlogItems:()=>[{id:'a'}],_backlogHomeIsOpen:method('_backlogHomeIsOpen'),_scheduleBacklogHomePopup:method('_scheduleBacklogHomePopup'),_openBacklog(){box.style.display='flex';box.innerHTML='<div class="backlog-drawer"></div>';return true}};
    sync.call(ctx,'home',ctx._backlogItems()); queued.shift().call(ctx);
    assert.equal(ctx._backlogHomeShown,true);
    close.call(ctx); assert.equal(queued.length,0,'밀린 일 닫기는 즉시 재등장 금지');
    ctx.currentView='orders'; sync.call(ctx,'orders',ctx._backlogItems());
    ctx.currentView='home'; sync.call(ctx,'home',ctx._backlogItems()); assert.equal(queued.length,1,'홈 재진입은 다시 예약');
    box.style.display='flex'; box.innerHTML='<input value="작성 중">'; queued.shift().call(ctx);
    assert.equal(box.innerHTML,'<input value="작성 중">','다른 입력 팝업 보존');
  } finally { globalThis.document=oldDocument; globalThis.setTimeout=oldTimeout; }
});
