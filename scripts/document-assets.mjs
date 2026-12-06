import {cp,mkdir,access} from 'node:fs/promises';
const root = new URL('../',import.meta.url);
const files = {
  'pdfjs-dist/build/pdf.min.mjs':'pdf/pdf.mjs',
  'pdfjs-dist/build/pdf.worker.min.mjs':'pdf/pdf.worker.mjs',
  'pdfjs-dist/wasm':'pdf/wasm',
  'pdfjs-dist/cmaps':'pdf/cmaps',
  'pdfjs-dist/standard_fonts':'pdf/standard_fonts',
  'tesseract.js/dist/tesseract.esm.min.js':'ocr/tesseract.mjs',
  'tesseract.js/dist/worker.min.js':'ocr/worker.min.js',
  'tesseract.js-core/tesseract-core-lstm.js':'ocr/tesseract-core-lstm.js',
  'tesseract.js-core/tesseract-core-lstm.wasm':'ocr/tesseract-core-lstm.wasm',
  '@tesseract.js-data/kor/4.0.0_best_int/kor.traineddata.gz':'ocr/kor.traineddata.gz'
};
const licenses=['pdfjs-dist/LICENSE','tesseract.js/LICENSE.md','tesseract.js-core/LICENSE','@tesseract.js-data/kor/LICENSE'];
await Promise.all(['pdf','ocr','licenses'].map(dir=>mkdir(new URL('dist/vendor/'+dir+'/',root),{recursive:true})));
await Promise.all(Object.entries(files).map(async ([src,dst])=>{
  const input = new URL('node_modules/'+src,root);
  try { await access(input); }
  catch { throw new Error('문서 분석 구성 요소를 찾지 못했습니다. npm install 후 다시 실행해 주세요. ('+src+')'); }
  await cp(input,new URL('dist/vendor/'+dst,root),{recursive:true});
}));
await Promise.all(licenses.map(async src=>{
  const location=new URL('node_modules/'+src,root);
  if(await access(location).then(()=>true,()=>false))await cp(location,new URL('dist/vendor/licenses/'+src.replaceAll('/','-').replace('@',''),root));
}));
