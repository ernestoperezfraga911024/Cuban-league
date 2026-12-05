'use strict';
function runnerOptions(args) {
  let fileMode=false,prepareOnly=false,teams=null;
  const positional=[];
  for(let i=0;i<args.length;i++) {
    const arg=args[i];
    if(arg==='--file-bridge'){if(fileMode)throw Error('Repeated --file-bridge');fileMode=true;}
    else if(arg==='--prepare-only'){if(prepareOnly)throw Error('Repeated --prepare-only');prepareOnly=true;}
    else if(arg==='--teams') {
      if(teams!==null)throw Error('Repeated --teams');
      teams=(args[++i]||'').split(',');
      if(!teams.length||teams.length>20||new Set(teams).size!==teams.length||teams.some(t=>! /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(t)))throw Error('Invalid --teams list');
    } else positional.push(arg);
  }
  if(prepareOnly) {
    if(fileMode||teams!==null||positional.length)throw Error('--prepare-only cannot open a sporting run');
    return {prepareOnly:true};
  }
  const [flag,runKey,recoveryRequest,...extra]=positional;
  if(flag!=='--existing-run'||!/^season-[a-z0-9-]+$/.test(runKey||'')||extra.length||
    recoveryRequest!==undefined&&!/^[a-f0-9-]{36}$/.test(recoveryRequest))throw Error('Usage: --file-bridge --existing-run RUN_KEY [RECOVERY_UUID] [--teams TEAM,TEAM]');
  return {fileMode,prepareOnly:false,runKey,recoveryRequest,teams};
}
module.exports={runnerOptions};
