'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const {execFile}=require('node:child_process'),{promisify}=require('node:util');
const execute=promisify(execFile);

// Called only under the forecast runner's existing kernel lock. Reuse a complete
// installation; restore the pinned lockfile when a disposable workspace is new.
async function runtimeReady(root) {
  try {
    const lock=JSON.parse(await fs.readFile(path.join(root,'package-lock.json'),'utf8'));
    const pkg=JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8'));
    if(!lock.packages?.[''])return false;
    for(const group of ['dependencies','devDependencies']) {
      if(JSON.stringify(pkg[group]||{})!==JSON.stringify(lock.packages[''][group]||{}))return false;
    }
    for(const [location,entry] of Object.entries(lock.packages)) {
      if(!location)continue;
      if(!/^node_modules\//.test(location)||location.split('/').includes('..')||entry.link)return false;
      const installed=JSON.parse(await fs.readFile(path.join(root,location,'package.json'),'utf8'));
      if(installed.version!==entry.version)return false;
    }
    // Version files alone do not prove that transitive modules can load.
    await execute(process.execPath,['-e',
      "const {createRequire}=require('node:module');const r=createRequire(process.cwd()+'/package.json');const {JSDOM}=r('jsdom');const d=new JSDOM('<p>ready</p>');if(d.window.document.querySelector('p').textContent!=='ready')throw Error('DOM unavailable');d.window.close();r('rrweb-cssom');r('@electric-sql/pglite');"
    ],{cwd:root,timeout:15000,maxBuffer:65536});
    return true;
  } catch {return false;}
}
async function installPinned(root) {
  // No package updates, install scripts, audit calls, credentials or new service.
  return execute('npm',['ci','--ignore-scripts','--include=dev','--prefer-offline','--no-audit','--no-fund'],
    {cwd:root,timeout:120000,maxBuffer:262144});
}
async function ensureRuntime(root,{probe=runtimeReady,install=installPinned}={}) {
  if(await probe(root))return {status:'reused',installed:false};
  await install(root); // One attempt; preserve a concrete failure for the operator.
  if(!await probe(root))throw Error('Forecast runtime is incomplete after pinned installation');
  return {status:'restored',installed:true};
}
module.exports={runtimeReady,ensureRuntime};
