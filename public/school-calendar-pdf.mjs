const columns = {date:[.055,.119],time:[.119,.223],description:[.223,.67],location:[.67,.947]};
const clean = value => String(value??'').normalize('NFKC').replace(/[‐‑‒–—−]/g,'-');
const dateMonth = /(?<!\d)(20\d{2})\s*[-./년]\s*(0?[1-9]|1[0-2])(?!\d)/;
const validMonth = /^20\d{2}-(0[1-9]|1[0-2])$/;
const axis=(word,d)=>(word.bbox[d+'0']+word.bbox[d+'1'])/2;
const inLane=(x,range,w)=>x>=range[0]*w&&x<range[1]*w;
function readMonth(words, width, height) {
  const top=words.filter(w=>axis(w,'x')<width*.27&&axis(w,'y')<height*.135).sort((a,b)=>axis(a,'y')-axis(b,'y'));
  for(const item of top) {
    const y=axis(item,'y'), line=top.filter(w=>Math.abs(axis(w,'y')-y)<height*.012).sort((a,b)=>a.bbox.x0-b.bbox.x0).map(w=>w.text).join(' ');
    const match=clean(line).match(dateMonth);
    if(match) return match[1]+'-'+match[2].padStart(2,'0');
  }
  return '';
}

function calendarBands(image) {
  const {data,width,height}=image;
  const isLine = (x0,x1,y) => {
    let shaded=0;
    for(let n=0;n<22;n++){
      const x=Math.floor((x0+(x1-x0)*(n+.5)/22)*width), i=(y*width+x)*4;
      if(data[i]>=160&&data[i]<=250&&Math.abs(data[i]-data[i+1])<=12&&Math.abs(data[i]-data[i+2])<=12) shaded++;
    }
    return shaded>=18;
  };
  const lines=[];
  let streak=null;
  for(let y=Math.floor(height*.02);y<height*.98;y++){
    if(isLine(.237,.649,y)) {
      if(!streak) streak={first:y,last:y,date:false};
      streak.last=y;
      streak.date ||= isLine(.059,.113,y);
    } else if(streak) {
      if(streak.last-streak.first<height*.0045) lines.push({y:(streak.first+streak.last)/2,date:streak.date});
      streak=null;
    }
  }
  if(streak&&streak.last-streak.first<height*.0045)lines.push({y:(streak.first+streak.last)/2,date:streak.date});
  const dedup=lines.filter((line,index)=>index===0||line.y-lines[index-1].y>height*.013);
  if(!dedup.length)return [];
  // A continuation page may begin inside a date group without a top table rule.
  if(dedup[0].y>height*.072) {
    const x=Math.round(width*.055);
    let top=0;
    for(let y=Math.floor(height*.025);y<dedup[0].y;y++){
      for(let dx=-3;dx<=3;dx++){
        const pix=data[(y*width+x+dx)*4];
        if(pix>=160&&pix<=248) {top=y;break;}
      }
      if(top)break;
    }
    if(top&&dedup[0].y-top>height*.02)dedup.unshift({y:top,date:false});
  }
  if(dedup.length===1&&dedup[0].y>height*.07)dedup.unshift({y:height*.036,date:false});
  return dedup.slice(0,-1).map((line,i)=>({top:line.y,bottom:dedup[i+1].y,resetsDate:line.date}));
}

function compoundText(words) {
  let out='';
  const lines=[];
  for(const word of [...words].sort((a,b)=>a.bbox.y0-b.bbox.y0)){
    const center=axis(word,'y');
    const line=lines.find(x=>Math.abs(x.center-center)<Math.max(4,(word.bbox.y1-word.bbox.y0)*.62));
    if(line)line.words.push(word);
    else lines.push({center,words:[word]});
  }
  for(const {words:line} of lines) {
    const arranged=line.sort((a,b)=>a.bbox.x0-b.bbox.x0);
    let previous=null,piece='';
    for(const word of arranged) {
      if(previous&&word.bbox.x0-previous.bbox.x1>Math.max(3,(word.bbox.y1-word.bbox.y0)*.19))piece+=' ';
      piece+=word.text;
      previous=word;
    }
    out+=' '+piece;
  }
  return out.trim();
}

export function extractCalendarPage(words, image, state, pageNumber, suppliedMonth='') {
  const {width,height}=image;
  const found=readMonth(words,width,height);
  if(found) {
    if(suppliedMonth&&found!==suppliedMonth)throw new Error('PDF 제목의 연월과 직접 지정한 연월이 다릅니다.');
    if(found!==state.month)state.day='';
    state.month=found;
  } else if(suppliedMonth&&!state.month) state.month=suppliedMonth;
  const bands=calendarBands(image), output=[];
  if(!bands.length) return {entries:[],recognized:false};
  for(const band of bands){
    const cells=Object.fromEntries(Object.keys(columns).map(name=>[name,[]]));
    for(const word of words) {
      const x=axis(word,'x'),y=axis(word,'y');
      if(y<band.top||y>=band.bottom)continue;
      const lane=Object.keys(columns).find(name=>inLane(x,columns[name],width));
      if(lane) cells[lane].push(word);
    }
    const day=clean(compoundText(cells.date)).trim();
    if(/^\d{1,2}$/.test(day)&&+day>=1&&+day<=31)state.day=day.padStart(2,'0');
    else if(band.resetsDate||day)state.day='';
    const description=compoundText(cells.description);
    if(!description) continue;
    const date=validMonth.test(state.month)&&state.day ? state.month+'-'+state.day:'';
    const checked=date?new Date(date+'T00:00:00Z'):null;
    const confidence=(cells.description.reduce((sum,word)=>sum+Number(word.confidence??100),0)/cells.description.length)||0;
    output.push({date:checked&&Number.isFinite(+checked)&&checked.toISOString().slice(0,10)===date?date:'',time:compoundText(cells.time),description,location:compoundText(cells.location),confidence,page:pageNumber});
  }
  return {entries:output,recognized:true};
}

function pdfWords(content, viewport) {
  return content.items.filter(item=>item.str?.trim()).map(item=>{
    const [x,y]=viewport.convertToViewportPoint(item.transform[4],item.transform[5]);
    const h=Math.max(8,item.height*viewport.scale);
    return {text:item.str,confidence:100,bbox:{x0:x,x1:x+item.width*viewport.scale,y0:y-h,y1:y}};
  });
}

export async function extractSchoolPdf(file, suppliedMonth='', progress=()=>{}) {
  if(file.size>12*1024*1024)throw new Error('학교 일정 PDF는 12 MB 이하로 올려 주세요.');
  if(suppliedMonth&&!validMonth.test(suppliedMonth))throw new Error('학교 일정의 연월을 확인해 주세요.');
  const pdfjs=await import('/vendor/pdf/pdf.mjs');
  const asset=name=>new URL('/vendor/'+name,location.origin).href;
  pdfjs.GlobalWorkerOptions.workerSrc=asset('pdf/pdf.worker.mjs');
  const loading=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,enableXfa:false,useWorkerFetch:true,wasmUrl:asset('pdf/wasm/'),standardFontDataUrl:asset('pdf/standard_fonts/'),cMapUrl:asset('pdf/cmaps/')});
  let worker;
  try {
    const pdf=await loading.promise;
    if(pdf.numPages>35)throw new Error('한 번에 최대 35쪽까지 분석할 수 있습니다.');
    const state={day:'',month:''}, entries=[],unread=[];
    let scanned=0;
    for(let pageNum=1;pageNum<=pdf.numPages;pageNum++) {
      progress('학교 일정 '+pageNum+' / '+pdf.numPages+'쪽 분석 중');
      const page=await pdf.getPage(pageNum);
      const base=page.getViewport({scale:1});
      const scale=Math.min(2.6,2200/Math.max(base.width,base.height));
      const viewport=page.getViewport({scale}), canvas=document.createElement('canvas');
      canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
      const context=canvas.getContext('2d',{willReadFrequently:true});
      await page.render({canvas,canvasContext:context,viewport,background:'#fff'}).promise;
      const image=context.getImageData(0,0,canvas.width,canvas.height);
      let words=pdfWords(await page.getTextContent(),viewport);
      if(!words.length){
        if(!worker){
          const ocr=await import('/vendor/ocr/tesseract.mjs');
          const {createWorker,PSM}=ocr.default??ocr;
          worker=await createWorker('kor',1,{workerPath:asset('ocr/worker.min.js'),corePath:asset('ocr/tesseract-core-lstm.js'),langPath:asset('ocr'),workerBlobURL:false});
          await worker.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT});
        }
        scanned++;
        const mask=context.createImageData(image.width,image.height);
        for(let i=0;i<image.data.length;i+=4){
          const tone=(image.data[i]*2+image.data[i+1]*5+image.data[i+2])/8;
          const value=tone>180?255:Math.round(tone*.84);
          mask.data[i]=mask.data[i+1]=mask.data[i+2]=value;mask.data[i+3]=255;
        }
        context.putImageData(mask,0,0);
        const {data}=await worker.recognize(canvas,{}, {text:false,blocks:true});
        words=(data.blocks??[]).flatMap(block=>block.paragraphs.flatMap(p=>p.lines.flatMap(line=>line.words)));
      }
      const result=extractCalendarPage(words,image,state,pageNum,suppliedMonth);
      entries.push(...result.entries);
      if(!result.recognized)unread.push(pageNum);
      page.cleanup();canvas.width=canvas.height=0;
    }
    if(!state.month)throw new Error('PDF의 연월을 읽지 못했습니다. 문서 가져오기 화면에서 기준 연월을 선택해 주세요.');
    return {entries,month:state.month,scanned,unread};
  } finally {
    if(worker)await worker.terminate();
    await loading.destroy();
  }
}
