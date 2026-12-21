const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const root=path.resolve(__dirname,'..'), out=path.join(root,'tauri-probe','dist');
fs.mkdirSync(out,{recursive:true});
const sourceAssets=path.join(root,'dist','assets'),targetAssets=path.join(out,'assets');
if(fs.existsSync(targetAssets)){const fresh=new Set(fs.readdirSync(sourceAssets));for(const e of fs.readdirSync(targetAssets,{withFileTypes:true})){if(e.isFile()&&!fresh.has(e.name)&&/^[A-Za-z0-9._-]+\.(js|css|svg|png)$/.test(e.name))fs.unlinkSync(path.join(targetAssets,e.name));}}
fs.cpSync(sourceAssets,targetAssets,{recursive:true});
let pet=fs.readFileSync(path.join(root,'dist','pet.html'),'utf8');
pet=pet.replace(/<meta[^>]*Content-Security-Policy[^>]*>/i,'').replace(/(<script type="module")/,'<script src="./bridge.js"></script>$1');
fs.writeFileSync(path.join(out,'pet.html'),pet);
fs.writeFileSync(path.join(out,'task.html'),pet);
fs.writeFileSync(path.join(out,'limits.html'),pet);
fs.copyFileSync(path.join(root,'dist','tauri.html'),path.join(out,'tauri.html'));
fs.copyFileSync(path.join(root,'dist','tauri-fixture.html'),path.join(out,'tauri-fixture.html'));
for(const n of ['bridge.js','voice.html','voice.js','voice.css'])fs.copyFileSync(path.join(root,'tauri-probe',n),path.join(out,n));
const dest=path.join(out,'voice-src');const result=cp.spawnSync(process.execPath,[path.join(root,'node_modules/typescript/bin/tsc'),'--ignoreConfig','--skipLibCheck','--target','ES2022','--module','ESNext','--rootDir','src','--outDir',dest,'src/renderer/voice-capture.ts','src/shared/voice-audio.ts'],{cwd:root,stdio:'inherit'});if(result.status!==0)throw Error('Voice compilation failed');
fs.copyFileSync(path.join(dest,'shared','voice-audio.js'),path.join(out,'voice-audio.js'));
fs.writeFileSync(path.join(out,'voice-capture.js'),fs.readFileSync(path.join(dest,'renderer','voice-capture.js'),'utf8').replace('../shared/voice-audio','./voice-audio.js'));
console.log('Prepared Tauri WebView2 test assets; no Electron runtime needed.');