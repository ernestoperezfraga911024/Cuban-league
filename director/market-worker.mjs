import {optimize} from './optimizer.mjs?v=317';
self.onmessage=({data:{r,options}})=>{
  try{self.postMessage(optimize(r,options));}
  catch{self.postMessage({error:'No se pudo evaluar este plan. Revisa las operaciones y vuelve a calcular.'});}
};
