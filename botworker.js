// خيط منفصل لحسابات البوتات حتى ما يتجمد السيرفر
const { parentPort } = require('worker_threads');
const CE = require('../shared/engine.js');
parentPort.on('message', ({ id, state, level }) => {
  try { parentPort.postMessage({ id, mv: CE.pickMove(state, level) }); }
  catch (e) { parentPort.postMessage({ id, mv: null, err: String(e) }); }
});
