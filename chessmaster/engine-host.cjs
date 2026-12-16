'use strict';

// Stockfish WASM host running in an Electron utility process. It loads the
// bundled stockfish npm package (or a re-downloaded copy) and forwards UCI
// lines to the main process.

const stockfishFactory = require('stockfish');

const profile = process.argv[2] || 'stockfish-19-lite';
const customPath = process.argv[3] || '';
const profiles = {
  'stockfish-19-lite': 'lite-single',
  'stockfish-19-full': 'single'
};

function post(message) {
  try {
    process.parentPort.postMessage(message);
  } catch {}
}

let engine = null;

try {
  const source = customPath || profiles[profile] || 'lite-single';
  engine = stockfishFactory(source, (line) => {
    post({ type: 'line', line: String(line) });
  });
  post({ type: 'status', state: 'ready', profile });
} catch (error) {
  post({ type: 'error', message: String((error && error.message) || error) });
}

if (process.parentPort) {
  process.parentPort.on('message', (event) => {
    const message = event && event.data ? event.data : event;
    if (!message || typeof message !== 'object') return;
    if (message.type === 'command' && engine) {
      try {
        engine.processCommand(String(message.command));
      } catch (error) {
        post({ type: 'error', message: String((error && error.message) || error) });
      }
    } else if (message.type === 'terminate') {
      try {
        if (engine && typeof engine.terminate === 'function') engine.terminate();
      } catch {}
      process.exit(0);
    }
  });
}
