(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const canvas = el('artboard');
  const ctx = canvas.getContext('2d');
  const heights = {'1:1':1080,'4:5':1350,'9:16':1920};
  const scenes = {lake:'블루 웨이브',dune:'오렌지 바이닐',forest:'그린 테이프'};
  const design = {scene:'lake',image:null,caption:'BLUE\nPHASE',ratio:'1:1',fontSize:150,color:'#ffffff',
    x:0,y:0,align:'left',font:'sans',weight:'900',shade:0};
  const grapheme = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('ko',{granularity:'grapheme'}) : null;
  const units = s => grapheme ? Array.from(grapheme.segment(s),part=>part.segment) : Array.from(s);
  const clamp = (n,min,max) => Math.max(min,Math.min(n,max));
  const maxBytes = 16*1024*1024;
  const imageCache = new Map();
  let background = null;
  let lastLayout = null;
  let loadSequence = 0;
  let loading = false;
  function notify(text,type='info') {
    el('notice').textContent=text; el('notice').dataset.type=type;
  }
  function download(blob,filename) {
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');
    a.href=url; a.download=filename; document.body.append(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  function checkCaption(text) {
    if(typeof text!=='string' || text.length>30000 || units(text).length>1200 || text.split('\n').length>80)
      throw new Error('문구는 1,200자, 80줄 이내로 입력해 주세요. 기존 문구를 유지했습니다.');
  }
  function decodeImage(src) {
    return new Promise((resolve,reject)=>{
      const img=new Image(); img.onload=()=>resolve(img);
      img.onerror=()=>reject(new Error('이미지를 읽을 수 없습니다. 손상되지 않은 PNG 또는 JPEG 파일을 선택해 주세요.'));
      img.src=src;
    });
  }
  function presetImage(scene) {
    if(!imageCache.has(scene)) imageCache.set(scene,decodeImage('assets/'+scene+'.webp').catch(e=>{imageCache.delete(scene);throw e;}));
    return imageCache.get(scene);
  }
  function checkDimensions(w,h) {
    if(w<1 || h<1 || w*h>40000000 || Math.max(w,h)>32768) throw new Error('이미지는 4,000만 픽셀 이하, 한 변 32,768px 이하여야 합니다.');
  }
  const crcTable=Uint32Array.from({length:256},(_,index)=>{
    let value=index;
    for(let i=0;i<8;i++) value=(value>>>1)^((value&1)?0xedb88320:0);
    return value>>>0;
  });
  function requireCompletePng(bytes,view) {
    let pos=8,hasPixels=false;
    while(pos+12<=bytes.length){
      const length=view.getUint32(pos),type=view.getUint32(pos+4);
      const end=pos+8+length;
      if(end+4>bytes.length) break;
      let crc=0xffffffff;
      for(let j=pos+4;j<end;j++) crc=crcTable[(crc^bytes[j])&255]^(crc>>>8);
      if(((crc^0xffffffff)>>>0)!==view.getUint32(end)) break;
      if(type===0x49444154) hasPixels=true;
      pos=end+4;
      if(type===0x49454e44 && length===0 && hasPixels && pos===bytes.length) return;
    }
    throw new Error('PNG 파일이 손상되었거나 일부만 저장되었습니다. 기존 작업을 유지했습니다.');
  }
  function inspectBytes(bytes) {
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    if(bytes.length>=24 && view.getUint32(0)===0x89504e47 && view.getUint32(4)===0x0d0a1a0a && view.getUint32(12)===0x49484452) {
      checkDimensions(view.getUint32(16),view.getUint32(20)); requireCompletePng(bytes,view); return 'image/png';
    }
    if(bytes[0]===255 && bytes[1]===216 && bytes[2]===255){
      let pos=2;
      while(pos+4<=bytes.length){
        if(bytes[pos++]!==255) break;
        while(bytes[pos]===255) pos++;
        const code=bytes[pos++];
        if(code===0xd9 || code===0xda) break;
        if((code>=0xd0 && code<=0xd7) || code===0x01) continue;
        if(pos+2>bytes.length) break;
        const len=view.getUint16(pos);
        if(len<2 || pos+len>bytes.length) break;
        if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(code) && len>=8){
          checkDimensions(view.getUint16(pos+5),view.getUint16(pos+3));
          let hasEnd=false;
          for(let j=bytes.length-1;j>pos+len;j--){if(bytes[j]===0xd9&&bytes[j-1]===0xff){hasEnd=true;break;}}
          if(!hasEnd) throw new Error('JPEG 파일의 끝을 읽을 수 없습니다. 기존 작업을 유지했습니다.');
          return 'image/jpeg';
        }
        pos+=len;
      }
      throw new Error('JPEG 이미지 정보를 읽을 수 없습니다. 기존 작업을 유지했습니다.');
    }
    throw new Error('PNG와 JPEG 형식만 지원합니다. 파일 내용을 확인해 주세요. 기존 작업을 유지했습니다.');
  }
  async function normalizeImage(src) {
    const img=await decodeImage(src);
    checkDimensions(img.naturalWidth,img.naturalHeight);
    const scale=Math.min(1,2160/Math.max(img.naturalWidth,img.naturalHeight));
    const clean=document.createElement('canvas');
    clean.width=Math.max(1,Math.round(img.naturalWidth*scale));clean.height=Math.max(1,Math.round(img.naturalHeight*scale));
    const g=clean.getContext('2d');g.imageSmoothingQuality='high';
    g.drawImage(img,0,0,clean.width,clean.height);
    return {src:clean.toDataURL('image/png'),img:clean};
  }
  async function validateDesign(raw) {
    const fail=()=>{throw new Error('편집 설정의 필수 값 또는 범위가 올바르지 않습니다.');};
    if(!raw || typeof raw!=='object' || Array.isArray(raw)) fail();
    const values={};
    for(const k of Object.keys(design)){if(!Object.hasOwn(raw,k)) fail();values[k]=raw[k];}
    if(typeof values.ratio!=='string'||typeof values.scene!=='string'||!Object.hasOwn(heights,values.ratio) || !(Object.hasOwn(scenes,values.scene)||values.scene==='upload') ||
      !['left','center','right'].includes(values.align)||!['sans','serif'].includes(values.font)||
      !['700','900'].includes(values.weight)|| typeof values.color!=='string'||!/^#[0-9a-f]{6}$/i.test(values.color)) fail();
    checkCaption(values.caption);
    for(const [key,min,max] of [['fontSize',18,180],['x',0,100],['y',0,100],['shade',0,70]]){
      if(!Number.isInteger(values[key])||values[key]<min||values[key]>max) fail();
    }
    if(values.scene==='upload'){
      const prefix='data:image/png;base64,';
      if(typeof values.image!=='string'||values.image.length>28*1024*1024||!values.image.startsWith(prefix)) fail();
      if(!(values.image===design.image && background && design.scene==='upload')){
        let bytes;
        try {bytes=Uint8Array.from(atob(values.image.slice(prefix.length)),c=>c.charCodeAt(0));}catch{fail();}
        if(inspectBytes(bytes)!=='image/png') fail();
        values.image=(await normalizeImage(values.image)).src;
      }
    } else if(values.image!==null) fail();
    return values;
  }
  function fontAt(size) {
    const stack=design.font==='serif' ? 'Georgia,"Noto Serif CJK KR","Batang",serif'
      : 'Arial,"Apple SD Gothic Neo","Malgun Gothic","Noto Sans CJK KR",sans-serif';
    ctx.font=design.weight+' '+size+'px '+stack;
  }
  function breakLines(text,width) {
    const result=[];
    for(const paragraph of text.split('\n')){
      if(!paragraph){result.push(''); continue;}
      let line='';
      // Retain explicit newlines and ordinary word boundaries; long tokens wrap at graphemes.
      for(const token of paragraph.match(/\s+|\S+/gu)||[]){
        if(ctx.measureText(line+token).width<=width){line+=token;continue;}
        if(line.trim()){result.push(line.trimEnd());line='';}
        if(!token.trim()) continue;
        if(ctx.measureText(token).width<=width){line=token;continue;}
        for(const unit of units(token)){
          if(line && ctx.measureText(line+unit).width>width){result.push(line);line='';}
          line+=unit;
        }
      }
      result.push(line.trimEnd());
    }
    return result;
  }
  function layout(){
    const pad=Math.round(canvas.width*.052);
    const width=canvas.width-2*pad, height=canvas.height-2*pad;
    function sized(size){
      fontAt(size);
      const lines=breakLines(design.caption,width);
      const baseline=Math.ceil(size*.92), step=Math.ceil(size*1.13);
      const blockH=baseline+(lines.length-1)*step+Math.ceil(size*.28);
      const blockW=Math.max(0,...lines.map(s=>ctx.measureText(s).width));
      return {lines,size,step,baseline,blockW,blockH};
    }
    let fit=sized(design.fontSize);
    if(fit.blockH>height || fit.blockW>width){
      let low=1,high=design.fontSize-1;
      while(low<=high){
        const mid=Math.floor((low+high)/2), trial=sized(mid);
        if(trial.blockH<=height&&trial.blockW<=width){fit=trial;low=mid+1;}else high=mid-1;
      }
    }
    fontAt(fit.size);
    const freeX=Math.max(0,width-fit.blockW),freeY=Math.max(0,height-fit.blockH);
    return {...fit,pad,freeX,freeY,left:pad+freeX*design.x/100,top:pad+freeY*design.y/100};
  }
  function render(){
    if(!background) return;
    const targetH=heights[design.ratio];
    if(canvas.height!==targetH) canvas.height=targetH;
    const w=canvas.width,h=canvas.height;
    const iw=background.naturalWidth||background.width,ih=background.naturalHeight||background.height;
    const f=Math.max(w/iw,h/ih);
    ctx.clearRect(0,0,w,h);ctx.imageSmoothingQuality='high';
    ctx.drawImage(background,(w-iw*f)/2,(h-ih*f)/2,iw*f,ih*f);
    if(design.shade){
      ctx.save();ctx.globalCompositeOperation='source-atop';ctx.fillStyle='rgba(0,0,0,'+design.shade/100+')';ctx.fillRect(0,0,w,h);ctx.restore();
    }
    lastLayout=layout();
    const box=lastLayout;
    ctx.textBaseline='alphabetic'; ctx.textAlign=design.align;
    const ax=box.left+(design.align==='left'?0:design.align==='center'?box.blockW/2:box.blockW);
    ctx.fillStyle=design.color;
    box.lines.forEach((line,i)=>{if(line)ctx.fillText(line,ax,box.top+box.baseline+i*box.step);});
    ctx.textAlign='left';
    el('sizeOut').textContent=box.size<design.fontSize ? design.fontSize+' → '+box.size+' px':design.fontSize+' px';
    el('dimensions').textContent=w+' × '+h+' px';
    fitSheet();
  }
  function fitSheet(){
    const area=el('stage'),s=getComputedStyle(area);
    const w=area.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight);
    const h=area.clientHeight-parseFloat(s.paddingTop)-parseFloat(s.paddingBottom);
    const f=Math.min(w/canvas.width,h/canvas.height);
    el('sheet').style.width=Math.max(1,canvas.width*f)+'px';
    el('sheet').style.height=Math.max(1,canvas.height*f)+'px';
  }
  function sync(){
    for(const id of ['caption','fontSize','font','weight','align','x','y','shade','color']) el(id).value=design[id];
    el('hex').textContent=design.color.toUpperCase();
    for(const key of ['x','y','shade'])el(key+'Out').textContent=design[key]+'%';
    document.querySelectorAll('[data-ratio]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.ratio===design.ratio)));
    document.querySelectorAll('[data-scene]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.scene===design.scene)));
    document.querySelectorAll('[data-color]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.color===design.color.toLowerCase())));
  }
  function busy(value){
    loading=value;el('exportPng').disabled=value||!background;
  }
  async function changeBackground(load,commit,message){
    const ticket=++loadSequence;busy(true);
    try{
      const result=await load();
      if(ticket!==loadSequence)return;
      commit(result);sync();render();notify(message());
    }catch(error){if(ticket===loadSequence) notify(error.message||'이미지를 읽을 수 없습니다.','error');}
    finally{if(ticket===loadSequence)busy(false);}
  }
  async function applyDesign(d){
    const next=await validateDesign(d);
    const ticket=++loadSequence;busy(true);
    try{
      const img=next.scene==='upload'?await decodeImage(next.image):await presetImage(next.scene);
      if(ticket!==loadSequence)throw new Error('다른 배경을 선택해 불러오기를 취소했습니다.');
      Object.assign(design,next);background=img;sync();render();
    }finally{if(ticket===loadSequence)busy(false);}
  }
  function getDesign(){if(loading||!background) throw new Error('배경을 불러온 뒤 다시 시도해 주세요.');return {...design};}
  window.press={getDesign,validateDesign,applyDesign,notify,download};
  for(const b of document.querySelectorAll('[data-scene]'))b.addEventListener('click',()=>{
    const key=b.dataset.scene;
    changeBackground(()=>presetImage(key),img=>{background=img;design.scene=key;design.image=null;},()=>scenes[key]+' 배경을 적용했습니다.');
  });
  el('imageFile').addEventListener('change',event=>{
    const file=event.target.files[0];event.target.value='';if(!file)return;
    changeBackground(async()=>{
      if(!file.size||file.size>maxBytes)throw new Error('PNG·JPEG 파일은 16 MiB 이하여야 합니다. 기존 작업을 유지했습니다.');
      const bytes=new Uint8Array(await file.arrayBuffer());const type=inspectBytes(bytes);
      const url=URL.createObjectURL(new Blob([bytes],{type}));
      try{return await normalizeImage(url);}finally{URL.revokeObjectURL(url);}
    },v=>{background=v.img;design.scene='upload';design.image=v.src;},()=> '내 이미지를 불러왔습니다. 배경은 선택한 비율에 맞춰 가운데를 기준으로 잘립니다.');
  });
  document.querySelectorAll('[data-ratio]').forEach(b=>b.addEventListener('click',()=>{
    design.ratio=b.dataset.ratio;sync();render();notify(design.ratio+' 출력 비율을 적용했습니다.');
  }));
  function updateField(id){
    const value=el(id).value;
    if(id==='caption'){
      try{checkCaption(value);}catch(e){el(id).value=design.caption;notify(e.message,'error');return;}
    }
    design[id]=['x','y','shade','fontSize'].includes(id)?Number(value):value;
    sync();render();
    if(id==='caption'&&lastLayout?.size<design.fontSize)notify('문구 전체가 보이도록 출력 글자 크기를 '+lastLayout.size+'px로 맞췄습니다.');
    else notify('변경한 설정을 미리보기에 적용했습니다.');
  }
  for(const id of ['caption','fontSize','color','x','y','shade','font','weight','align'])
    el(id).addEventListener(['font','weight','align'].includes(id)?'change':'input',()=>updateField(id));
  const colors=[['#ffffff','흰색'],['#151620','먹색'],['#aabeff','연보라'],['#ffb875','살구색']];
  for(const [color,label] of colors){
    const b=document.createElement('button');b.type='button';b.className='swatch';
    b.dataset.color=color;b.style.background=color;b.setAttribute('aria-label',label+' 적용');
    b.addEventListener('click',()=>{el('color').value=color;updateField('color');});el('swatches').append(b);
  }
  el('exportPng').addEventListener('click',()=>{
    if(loading||!background)return;
    const label=design.ratio.replace(':','x'); render();
    canvas.toBlob(blob=>{
      if(!blob){notify('PNG를 만들 수 없습니다. 다시 시도해 주세요.','error');return;}
      download(blob,'layerpress-'+label+'.png');notify('미리보기와 같은 해상도의 PNG를 다운로드했습니다.');
    },'image/png');
  });
  let drag=null;
  function positionOnCanvas(event){
    const r=canvas.getBoundingClientRect();
    return {x:(event.clientX-r.left)*canvas.width/r.width,y:(event.clientY-r.top)*canvas.height/r.height};
  }
  canvas.addEventListener('pointerdown',event=>{
    if(!lastLayout||!design.caption.trim()||event.button!==0)return;
    const p=positionOnCanvas(event),b=lastLayout;
    if(p.x<b.left-12||p.x>b.left+b.blockW+12||p.y<b.top-12||p.y>b.top+b.blockH+12)return;
    drag={point:p,x:design.x,y:design.y,freeX:b.freeX,freeY:b.freeY,id:event.pointerId};
    canvas.setPointerCapture(event.pointerId);canvas.classList.add('dragging');
  });
  canvas.addEventListener('pointermove',event=>{
    if(!drag||event.pointerId!==drag.id)return;
    const p=positionOnCanvas(event);
    if(drag.freeX>0)design.x=clamp(Math.round(drag.x+(p.x-drag.point.x)/drag.freeX*100),0,100);
    if(drag.freeY>0)design.y=clamp(Math.round(drag.y+(p.y-drag.point.y)/drag.freeY*100),0,100);
    sync();render();
  });
  function finishDrag(){drag=null;canvas.classList.remove('dragging');}
  canvas.addEventListener('lostpointercapture',finishDrag);
  new ResizeObserver(fitSheet).observe(el('stage'));
  sync();
  changeBackground(()=>presetImage('lake'),img=>{background=img;},()=> '블루 웨이브 배경을 불러왔습니다.');
})();
