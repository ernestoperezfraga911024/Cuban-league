'use strict';
const profiles = require('../../data/forecast-club-weights-v1.json');
const WEIGHT_POLICY = 'club-weights-v1';

function clubWeights(team,profile) {
  if (!Object.hasOwn(profiles,team)) throw Error('El club carece de pesos aprobados: ' + team);
  const base=profiles[team];
  if(profile===undefined)return base;
  const delta=Object.keys(base).map(id=>profile?.[id]-base[id]).sort((a,b)=>a-b);
  if(!profile||Object.keys(profile).length!==4||Object.values(profile).some(v=>!Number.isInteger(v)||v<5)||
     !['0,0,0,0','-5,0,0,5'].includes(delta.join(',')))throw Error('Ajuste de pesos no autorizado');
  return profile;
}

module.exports = {clubWeights,WEIGHT_POLICY};
