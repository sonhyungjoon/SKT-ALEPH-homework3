const frame=document.querySelector('iframe'), log=document.querySelector('#log'), outs=document.querySelector('#outputs');
const rows=[],files=new Map();
const fdoc=()=>frame.contentDocument, win=()=>frame.contentWindow, el=id=>fdoc().getElementById(id);
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const assert=(v,msg)=>{if(!v)throw Error(msg);};
async function until(fn,limit=10000){const start=Date.now();while(!fn()){if(Date.now()-start>limit)throw Error('대기 시간 초과: '+String(fn));await delay(20);}}
function input(id,value){const e=el(id);e.value=value;e.dispatchEvent(new Event('input',{bubbles:true}));}
function click(sel){const e=fdoc().querySelector(sel);assert(e&&!e.disabled,'사용 불가 '+sel);e.click();}
function result(id,passed,detail){rows.push({id,passed,detail});log.textContent=JSON.stringify(rows,null,1);}
async function test(id,fn){try{result(id,true,await fn());}catch(e){result(id,false,String(e));}}
function pixelData(c){return c.getContext('2d').getImageData(0,0,c.width,c.height).data;}
function countDiff(a,b){let n=0;for(let i=0;i<a.length;i+=4)if(a[i]!==b[i]||a[i+1]!==b[i+1]||a[i+2]!==b[i+2]||a[i+3]!==b[i+3])n++;return n;}
function compact(t){return t.replace(/\s+/g,'');}
let capture,printed=[];
function observe(){
 const w=win(),orig=w.HTMLAnchorElement.prototype.click;
 w.HTMLAnchorElement.prototype.click=function(){if(this.download&&this.href.startsWith('blob:')&&capture){const done=capture;capture=null;fetch(this.href).then(r=>r.blob()).then(done);return;}return orig.call(this);};
 const paint=w.CanvasRenderingContext2D.prototype.fillText;
 w.CanvasRenderingContext2D.prototype.fillText=function(t,x,y,...extra){if(this.canvas.id==='artboard'){const m=this.measureText(t);printed.push({t,x,y,left:x-m.actualBoundingBoxLeft,right:x+m.actualBoundingBoxRight,top:y-m.actualBoundingBoxAscent,bottom:y+m.actualBoundingBoxDescent});}return paint.call(this,t,x,y,...extra);};
}
async function emitted(id){const p=new Promise(r=>{capture=r;});el(id).click();return Promise.race([p,delay(6000).then(()=>{throw Error('파일 생성 시간 초과 '+id);})]);}
async function png(name){
 const c=el('artboard'), a=pixelData(c),blob=await emitted('exportPng');
 const img=await createImageBitmap(blob);assert(c.width===img.width&&c.height===img.height,'픽셀 크기');const copy=document.createElement('canvas');copy.width=img.width;copy.height=img.height;copy.getContext('2d').drawImage(img,0,0);img.close();
 const b=pixelData(copy),n=countDiff(a,b);assert(!n,'미리보기와 다른 픽셀 '+n);
 let zero=0,mid=0;for(let i=3;i<b.length;i+=4){if(b[i]===0)zero++;if(b[i]!==0&&b[i]!==255)mid++;}
 const buf=await blob.arrayBuffer(),v=new DataView(buf);let pos=8;const chunks=[];while(pos+12<=buf.byteLength){const len=v.getUint32(pos);chunks.push(String.fromCharCode(...new Uint8Array(buf,pos+4,4)));pos+=12+len;}assert(pos===buf.byteLength&&chunks.includes('IEND')&&!chunks.some(k=>['eXIf','tEXt','iTXt','zTXt'].includes(k)),'PNG 청크');
 if(name)files.set(name,blob);
 return {pixels:b.length/4,size:[c.width,c.height],pixel_difference:n,transparent_pixels:zero,translucent_pixels:mid,png_chunks:[...new Set(chunks)],name};
}
async function upload(id,f){const dt=new DataTransfer();dt.items.add(f);el(id).files=dt.files;el(id).dispatchEvent(new Event('change',{bubbles:true}));await delay(60);await until(()=>!el('exportPng').disabled&&!el('saveNew').disabled);}
async function fixture(n){const b=await fetch('fixtures/'+n).then(r=>r.blob());return new File([b],n,{type:b.type});}
async function fileCase(n){await upload('imageFile',await fixture(n));assert(win().press.getDesign().scene==='upload','업로드 실패');return png();}
async function reject(n){const before=JSON.stringify(win().press.getDesign()),pix=pixelData(el('artboard'));await upload('imageFile',await fixture(n));const msg=el('notice');assert(msg.dataset.type==='error'&&before===JSON.stringify(win().press.getDesign())&&!countDiff(pix,pixelData(el('artboard'))),'거부 또는 기존 작업 보존 실패');return msg.textContent;}
function checkText(s){printed=[];input('caption',s);assert(el('caption').value===s&&compact(printed.map(x=>x.t).join(''))===compact(s),'문구 보존');const c=el('artboard');assert(printed.every(t=>t.left>=0&&t.right<=c.width&&t.top>=0&&t.bottom<=c.height),'글자 잘림');}
async function chooseScene(scene){click('[data-scene="'+scene+'"]');await until(()=>!el('exportPng').disabled);assert(win().press.getDesign().scene===scene,'배경 적용');}
function openLib(){if(!el('library').open)el('openLibrary').click();}
function closeLib(){if(el('library').open)el('closeLibrary').click();}
const readyLib=()=>until(()=>!el('saveNew').disabled);
async function newTpl(name){openLib();await readyLib();el('tplName').value=name;click('#saveNew');await readyLib();assert(el('libraryStatus').dataset.kind==='success',el('libraryStatus').textContent);}
const backup=async()=>JSON.parse(await(await emitted('exportJson')).text());
async function load(id){openLib();await readyLib();click('[data-load="'+id+'"]');await readyLib();}
async function importJson(data){await upload('importJson',new File([data],'backup.json',{type:'application/json'}));await readyLib();}
function itemEqual(a,b){return JSON.stringify(a.templates.sort((x,y)=>x.id.localeCompare(y.id)))===JSON.stringify(b.templates.sort((x,y)=>x.id.localeCompare(y.id)));}
function offer(name,blob){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.textContent=name;outs.append(a);}
async function run(){
 await until(()=>win().press&&!el('exportPng').disabled);observe();
 await test('B01',async()=>{await upload('imageFile',await fixture('edge-pattern.png'));for(const [id,val] of [['caption','라이브'],['fontSize',84],['x',50],['y',53],['color','#ff4050']]){const a=pixelData(el('artboard'));input(id,val);assert(countDiff(a,pixelData(el('artboard')))>0,id+' 변화 없음');}return 'PNG 업로드 및 위치·크기·색 입력 직후 픽셀 변경';});
 const cases=['긴 한글 문구가 끝까지 화면 안에 표시됩니다. '.repeat(15),'리듬 MIX 07 · 새로운 Sound','CREATIVESTUDIO'.repeat(11),'첫 번째 행\n\n두 번째 단락\n마지막 행','이모지 👨‍👩‍👧‍👦 🇰🇷 👍🏽 🧑🏽‍🎨',''];
 for(const [i,s] of cases.entries()) await test('E0'+(i+1),async()=>{checkText(s);if(i===3){assert(printed[1].y-printed[0].y>1.45*(printed[2].y-printed[1].y),'빈 줄 누락');}if(i===4){for(const cluster of ['👨‍👩‍👧‍👦','🇰🇷','👍🏽','🧑🏽‍🎨'])assert(printed.some(o=>o.t.includes(cluster)),'이모지 분리');}return await png();});
 await test('E07',()=>fileCase('portrait.jpg'));await test('E08',()=>fileCase('panorama.jpg'));
 await test('E09',async()=>{const v=await fileCase('transparent.png');assert(v.transparent_pixels&&v.translucent_pixels,'투명도 손실');return v;});
 await test('E10',async()=>{for(const n of [0,100]){input('x',n);input('y',n);checkText('가장자리 검증 🌿');}
// Include a combining-mark stress case at the top edge.
 input('x',0);input('y',0);input('fontSize',160);checkText('A'+'\u0301'.repeat(20)+' · 잔향');return await png();});
 await test('E11',()=>reject('unsupported.gif'));await test('E12',async()=>[await reject('damaged.png'),await reject('partial.png')]);await test('B02',()=>reject('wrong-content.png'));
 await test('B03',async()=>{input('caption','보존할 원문');for(const s of ['한'.repeat(1201),'행'+'\n행'.repeat(80)]){input('caption',s);assert(el('caption').value==='보존할 원문'&&el('notice').dataset.type==='error','비정상 입력 보존');}return true;});
 await test('R01',async()=>{const checks=[];await upload('imageFile',await fixture('edge-pattern.png'));for(const ratio of ['1:1','4:5','9:16']){click('[data-ratio="'+ratio+'"]');input('fontSize',121);input('x',100);input('y',100);checkText('가장자리 EDGE 07 / 자르기와 줄바꿈\n두 번째 행 🌿');const v=await png(),rect=el('artboard').getBoundingClientRect();assert(Math.abs(rect.width/rect.height-v.size[0]/v.size[1])<.003,'CSS 비율');checks.push({...v,ratio});}return checks;});
 let ids=[],saved,original;
 await test('T01',async()=>{closeLib();const key=Date.now().toString(36);for(let i=0;i<3;i++){closeLib();input('caption','검사 '+i);await newTpl(key+'-'+i);const d=await backup();ids.push(d.templates.find(r=>r.name===key+'-'+i).id);}assert(new Set(ids).size===3,'ID 중복');await load(ids[0]);closeLib();assert(el('caption').value==='검사 0','불러오기');input('caption','수정한 문구');openLib();await readyLib();click('#overwrite');await readyLib();await load(ids[1]);click('#removeTemplate');await readyLib();await new Promise(r=>{frame.onload=r;frame.contentWindow.location.reload();});await until(()=>win().press&&!el('exportPng').disabled);observe();openLib();await readyLib();const stored=await backup();assert(!stored.templates.some(r=>r.id===ids[1]),'삭제 유지');await load(ids[0]);closeLib();assert(el('caption').value==='수정한 문구','수정 유지');saved=stored.templates.filter(r=>ids.includes(r.id));assert(saved.length===2,'새로고침 개수');return {created_ids:3,after_delete:2,refresh_checked:true};});
 await test('J01',async()=>{openLib();await readyLib();original=await backup();const target=saved[0];await importJson('{"version":1,');const badA=el('libraryStatus').textContent;assert(el('libraryStatus').dataset.kind==='error'&&itemEqual(original,await backup()),'구문 오류 원자성');const malformed={version:1,templates:[{...target,name:'부분 기록 테스트'},{id:'missing-field',name:'누락'}]};await importJson(JSON.stringify(malformed));const badB=el('libraryStatus').textContent;assert(el('libraryStatus').dataset.kind==='error'&&itemEqual(original,await backup()),'필수 필드 오류 원자성');await load(target.id);click('#removeTemplate');await readyLib();await importJson(JSON.stringify({version:1,templates:[target]}));assert(itemEqual(original,await backup()),'기존 ID 데이터와 다름');await importJson(JSON.stringify({version:1,templates:saved}));assert(itemEqual(original,await backup()),'합치기 오류');closeLib();return{valid_restored:saved.length,both_atomic:true,syntax_notice:badA,schema_notice:badB};});
 await test('O01',async()=>{closeLib();const checks=[];for(const [scene,ratio,caption,x,y] of [['lake','1:1','푸른\n주파수',0,0],['dune','4:5','바늘이 닿는\n순간',4,75],['forest','9:16','테이프의\n잔향',4,11]]){await chooseScene(scene);click('[data-ratio="'+ratio+'"]');input('caption',caption);input('fontSize',121);input('color','#ffffff');input('x',x);input('y',y);checks.push({...await png('poster-'+scene+'.png'),scene,ratio,caption});}return checks;});
 for(const [n,b] of files)offer(n,b);
 offer('results.json',new Blob([JSON.stringify({rows})],{type:'application/json'}));
 document.querySelector('#run').textContent='검사 완료'; 
}
document.querySelector('#run').onclick=()=>{document.querySelector('#run').disabled=true;run().catch(e=>{log.textContent+='\n'+e.stack;});};
