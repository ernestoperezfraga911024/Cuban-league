'use strict';
// Build the Edge deployment in memory from the exact browser sources at this commit.
const fs=require('node:fs'),path=require('node:path');
function deployment(target='director-last-xi'){
  if(!['regular-xi','director-last-xi','director-push','director-league-push'].includes(target))throw Error('unknown_target');
  const files=new Map();
  function add(name,source=name){
    if(files.has(name))return;
    const content=fs.readFileSync(path.join(__dirname,'..',source),'utf8').replace(/\.mjs\?v=\d+/g,'.mjs');
    files.set(name,{name,content});
    for(const [,ref] of content.matchAll(/from ['"](\.\/[^'"]+\.mjs)['"]/g))
      add(path.posix.join(path.posix.dirname(name),ref));
  }
  if(target==='regular-xi'){
    add('confirmed/profiles.json','supabase/functions/official-xi-reader/profiles.json');
  }
  add('index.ts','supabase/functions/'+target+'/index.ts');
  return [...files.values()];
}
module.exports={deployment};
if(require.main===module)console.log(JSON.stringify(deployment(process.argv[2])));
