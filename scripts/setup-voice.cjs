const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const {pipeline}=require("node:stream/promises");
const {Readable}=require("node:stream");
const {spawnSync}=require("node:child_process");
const os=require("node:os");
const expected={archive:"b07ea0b1b4115a38e1a7b07debf581f0b77d999925f8acb8f39d322b0ba0a822",model:"be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21"};
const urls={archive:"https://github.com/ggml-org/whisper.cpp/releases/download/v1.8.6/whisper-bin-x64.zip",model:"https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin",license:"https://raw.githubusercontent.com/ggml-org/whisper.cpp/v1.8.6/LICENSE"};
const target=path.resolve(__dirname,"..","voice-runtime"), tar=path.join(process.env.SystemRoot??"C:/Windows","System32","tar.exe");
async function digest(file){const h=crypto.createHash("sha256");for await(const c of fs.createReadStream(file))h.update(c);return h.digest("hex");}
async function download(url,file,sha){
 const res=await fetch(url,{signal:AbortSignal.timeout(180000)});
 if(!res.ok||!res.body)throw Error("Download failed "+res.status);
 await pipeline(Readable.fromWeb(res.body),fs.createWriteStream(file,{flags:"wx"}));
 if(sha&&await digest(file)!==sha)throw Error("SHA-256 mismatch");
}
async function main(){
 if(process.platform!=="win32"||process.arch!=="x64")throw Error("Voice setup supports Windows x64 only.");
 fs.mkdirSync(target,{recursive:true});
 if(fs.existsSync(path.join(target,"whisper-cli.exe"))&&fs.existsSync(path.join(target,"ggml-tiny.bin"))&&(await digest(path.join(target,"ggml-tiny.bin"))===expected.model)){console.log("Local voice runtime is ready.");return;}
 if(fs.readdirSync(target).length!==0)throw Error("Voice runtime folder is not empty. Confirm its contents before replacing anything.");
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"t3-voice-setup-")),archive=path.join(tmp,"engine.zip"),model=path.join(tmp,"ggml-tiny.bin"),license=path.join(tmp,"LICENSE.whisper.cpp.txt");
 try{
  await Promise.all([download(urls.archive,archive,expected.archive),download(urls.model,model,expected.model),download(urls.license,license)]);
  const list=spawnSync(tar,["-tf",archive],{encoding:"utf8",windowsHide:true});
  if(list.status!==0)throw Error("Cannot list verified archive");
  const names=list.stdout.trim().split(/\r?\n/);const cli=names.find(n=>path.posix.basename(n)==="whisper-cli.exe");
  if(!cli)throw Error("CLI not in archive");const parent=path.posix.dirname(cli);
  const allow=names.filter(n=>path.posix.dirname(n)===parent&&/^(whisper-cli\.exe|[A-Za-z0-9._-]+\.dll)$/.test(path.posix.basename(n)));
  for(const name of allow){const data=spawnSync(tar,["-xOf",archive,name],{windowsHide:true,maxBuffer:16000000});if(data.status!==0)throw Error("Could not read runtime artifact");fs.writeFileSync(path.join(target,path.posix.basename(name)),data.stdout,{flag:"wx"});}
  fs.copyFileSync(model,path.join(target,"ggml-tiny.bin"),fs.constants.COPYFILE_EXCL);fs.copyFileSync(license,path.join(target,path.basename(license)),fs.constants.COPYFILE_EXCL);
  console.log("Installed local Whisper.cpp 1.8.6 + tiny multilingual.");
 }finally{for(const f of [archive,model,license]){if(fs.existsSync(f))fs.unlinkSync(f);}fs.rmdirSync(tmp);}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});