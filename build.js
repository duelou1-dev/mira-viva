const fs=require('fs');
const html=fs.readFileSync('src/index.html','utf8'), src=fs.readFileSync('src/worker.src.js','utf8');
for (const [n,t] of [['html',html],['worker',src]]) { if (t.includes('`')||t.includes('${')) throw new Error(n+' tem crase ou ${'); }
fs.mkdirSync('dist',{recursive:true});
fs.writeFileSync('dist/worker.js',src.replace('__HTML__',()=>JSON.stringify(html)));
console.log('html',html.length,'worker.src',src.length,'bs html',(html.match(/\\/g)||[]).length,'bs src',(src.match(/\\/g)||[]).length);
