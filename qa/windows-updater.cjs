'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const u=require('../lib/updater');
(async()=>{
  assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.platform,'win32');
  const src=process.env.TWEAKS_QA_SETUP,sha=process.env.TWEAKS_QA_SETUP_SHA;
  assert.equal(await u.sha256File(src),sha);const stat=fs.statSync(src);
  const server=http.createServer((req,res)=>{
    if(req.url!=='/fixture-setup'){res.writeHead(404).end();return;}
    res.writeHead(200,{'Content-Length':stat.size});fs.createReadStream(src).pipe(res);
  });
  await new Promise((r,j)=>server.listen(0,'127.0.0.1',r).once('error',j));
  let result;
  try{
    const url=`http://127.0.0.1:${server.address().port}/fixture-setup`;
    const name='Bplus-Windows-Tweaks-Setup-0.3.20-QA.exe';
    const selected=await u.latest('0.3.17',true,async()=>({ok:true,json:async()=>[{tag_name:'v0.3.20',body:'SHA-256: '+sha,prerelease:true,assets:[{name,browser_download_url:url,size:stat.size}]}]}));
    assert.equal(selected.newer,true);
    const dir=path.join(path.dirname(src),'staged');
    await assert.rejects(u.download({...selected.latest,sha256:'a'.repeat(64)},dir,()=>{},{tries:1}),e=>e.code==='checksum');
    assert.ok(!fs.existsSync(path.join(dir,name)),'Bad copy committed as final file');
    const f=await u.download(selected.latest,dir,()=>{},{tries:1});
    assert.equal(await u.sha256File(f),sha);
    const noLaunch=async()=>{throw Error('Incorrect checksum unexpectedly reached launch');};
    for(const bad of ['', 'a'.repeat(64)])assert.equal((await u.installVerified({file:f,sha256:bad},{launch:noLaunch})).reason,'checksum');
    result=await u.installVerified({file:f,sha256:sha},{},1);assert.ok(result.ok,'Windows installer launch was not confirmed');
  }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
  console.log('PASS Windows updater: synthetic release selection, actual local HTTP transfer, wrong/missing checksum refusal, matching installer launched via '+result.via+'. Installed version checked independently next.');
})().catch(e=>{console.error('Updater smoke failed:',e.message);process.exitCode=1;});
