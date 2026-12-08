'use strict';
const profiles = require('../../data/forecast-club-weights-v1.json');
const WEIGHT_POLICY = 'club-weights-v1';

function clubWeights(team) {
  if (!Object.hasOwn(profiles,team)) throw Error('El club carece de pesos aprobados: ' + team);
  return profiles[team];
}

module.exports = {clubWeights,WEIGHT_POLICY};
