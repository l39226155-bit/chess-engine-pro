'use strict';

const {
  app,
  BrowserWindow,
  ipcMain,
  protocol,
  net,
  shell,
  utilityProcess,
  nativeTheme
} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const IS_SMOKE_TEST = process.argv.includes('--smoke-test');
const STOCKFISH_VERSION = '19.0.2';
const ENGINE_PROFILES = {
  'stockfish-19-lite': {
    label: 'Stockfish 19 Lite (NNUE, Single-Thread)',
    keyword: 'lite-single',
    files: ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']
  },
  'stockfish-19-full': {
    label: 'Stockfish 19 Full (NNUE, Single-Thread)',
    keyword: 'single',
    files: ['stockfish-19-single.js', 'stockfish-19-single.wasm']
  }
};

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true
    }
  }
]);

let mainWindow = null;
let engineProcess = null;
let engineProfile = 'stockfish-19-lite';
let smokeTimer = null;

// ---------------------------------------------------------------- settings

function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function readSettings() {
  try {
    const raw = fs.readFileSync(settingsPath(), 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeSettings(settings) {
  const target = settingsPath();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temp = `${target}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(settings, null, 2), 'utf8');
  fs.renameSync(temp, target);
}

// ---------------------------------------------------------------- protocol

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.wasm': 'application/wasm'
};

function serveFile(baseDir, relativePath) {
  const base = path.resolve(baseDir);
  const target = path.resolve(base, relativePath);
  if (target !== base && !target.startsWith(base + path.sep)) {
    return new Response('Forbidden', { status: 403 });
  }
  try {
    const data = fs.readFileSync(target);
    const type = MIME_TYPES[path.extname(target).toLowerCase()] || 'application/octet-stream';
    return new Response(data, {
      status: 200,
      headers: { 'Content-Type': type, 'Cache-Control': 'no-store' }
    });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}

function registerAppProtocol() {
  protocol.handle('app', (request) => {
    let url;
    try {
      url = new URL(request.url);
    } catch {
      return new Response('Bad request', { status: 400 });
    }
    if (url.hostname !== 'chessmaster') {
      return new Response('Not found', { status: 404 });
    }
    let relative = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    if (!relative) relative = 'index.html';

    if (relative.startsWith('vendor/')) {
      return serveFile(
        path.join(__dirname, 'node_modules', 'chess.js', 'dist', 'esm'),
        relative.slice('vendor/'.length)
      );
    }
    if (relative.startsWith('data/')) {
      return serveFile(path.join(__dirname, 'data'), relative.slice('data/'.length));
    }
    return serveFile(path.join(__dirname, 'renderer'), relative);
  });
}

// ---------------------------------------------------------------- engine host

function downloadedEngineJs(profile) {
  const def = ENGINE_PROFILES[profile] || ENGINE_PROFILES['stockfish-19-lite'];
  return path.join(app.getPath('userData'), 'engines', profile, def.files[0]);
}

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function stopEngine() {
  if (engineProcess) {
    try {
      engineProcess.postMessage({ type: 'terminate' });
    } catch {}
    try {
      engineProcess.kill();
    } catch {}
    engineProcess = null;
  }
}

function startEngine(requestedProfile) {
  const profile = ENGINE_PROFILES[requestedProfile] ? requestedProfile : 'stockfish-19-lite';
  engineProfile = profile;
  stopEngine();

  const def = ENGINE_PROFILES[profile];
  const downloaded = downloadedEngineJs(profile);
  const enginePath = fs.existsSync(downloaded) ? downloaded : '';

  sendToRenderer('engine:status', {
    state: 'starting',
    profile,
    label: def.label,
    downloaded: Boolean(enginePath)
  });

  const hostScript = path.join(__dirname, 'engine-host.cjs');
  let child;
  try {
    child = utilityProcess.fork(hostScript, [profile, enginePath], {
      serviceName: 'ChessMaster Stockfish'
    });
  } catch (error) {
    sendToRenderer('engine:status', {
      state: 'error',
      profile,
      message: `Engine konnte nicht gestartet werden: ${error.message}`
    });
    return { ok: false, error: String(error.message || error) };
  }

  engineProcess = child;

  child.on('message', (message) => {
    if (!message || typeof message !== 'object') return;
    if (message.type === 'line') {
      sendToRenderer('engine:line', String(message.line));
    } else if (message.type === 'status') {
      sendToRenderer('engine:status', { ...message, profile });
    } else if (message.type === 'error') {
      sendToRenderer('engine:status', {
        state: 'error',
        profile,
        message: String(message.message || 'Unbekannter Engine-Fehler')
      });
    }
  });

  child.on('exit', (code) => {
    if (engineProcess === child) {
      engineProcess = null;
      if (code !== 0) {
        sendToRenderer('engine:status', {
          state: 'error',
          profile,
          message: `Engine-Prozess beendet (Code ${code}).`
        });
      }
    }
  });

  return { ok: true, profile, downloaded: Boolean(enginePath) };
}

function sendEngineCommand(command) {
  if (!engineProcess || typeof command !== 'string') return false;
  try {
    engineProcess.postMessage({ type: 'command', command: command.slice(0, 4096) });
    return true;
  } catch {
    return false;
  }
}

async function downloadEngine(profile, sender) {
  const def = ENGINE_PROFILES[profile];
  if (!def) return { ok: false, error: 'Unbekanntes Engine-Profil.' };

  const dir = path.join(app.getPath('userData'), 'engines', profile);
  fs.mkdirSync(dir, { recursive: true });

  const total = def.files.length;
  let completed = 0;

  const progress = (file, percent, status) => {
    if (sender && !sender.isDestroyed()) {
      sender.send('engine:download-progress', {
        profile,
        file,
        percent,
        status
      });
    }
  };

  try {
    for (const file of def.files) {
      const url = `https://unpkg.com/stockfish@${STOCKFISH_VERSION}/bin/${file}`;
      progress(file, Math.round((completed / total) * 100), 'Lade herunter …');
      const response = await net.fetch(url, { redirect: 'follow' });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} für ${file}`);
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length < 1024) {
        throw new Error(`Unerwartet kleine Datei: ${file}`);
      }
      const destination = path.join(dir, file);
      const temp = `${destination}.tmp`;
      fs.writeFileSync(temp, bytes);
      fs.renameSync(temp, destination);
      completed += 1;
      progress(file, Math.round((completed / total) * 100), 'Gespeichert');
    }
    return { ok: true, profile, directory: dir };
  } catch (error) {
    return { ok: false, error: String(error.message || error) };
  }
}

// ---------------------------------------------------------------- window

function isChessCom(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' &&
      (parsed.hostname === 'chess.com' || parsed.hostname.endsWith('.chess.com'));
  } catch {
    return false;
  }
}

function createWindow() {
  nativeTheme.themeSource = 'dark';

  mainWindow = new BrowserWindow({
    width: 1500,
    height: 940,
    minWidth: 1020,
    minHeight: 660,
    show: false,
    backgroundColor: '#0B0D10',
    title: 'ChessMaster',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
      spellcheck: false
    }
  });

  mainWindow.once('ready-to-show', () => {
    if (!IS_SMOKE_TEST) mainWindow.show();
  });

  mainWindow.loadURL('app://chessmaster/index.html');

  mainWindow.webContents.on('did-finish-load', () => {
    if (IS_SMOKE_TEST) {
      smokeTimer = setTimeout(() => {
        console.error('SMOKE_FAIL timeout');
        app.exit(1);
      }, 45000);
    }
  });

  mainWindow.on('closed', () => {
    stopEngine();
    mainWindow = null;
  });
}

// ---------------------------------------------------------------- IPC

ipcMain.handle('app:info', () => ({
  version: app.getVersion(),
  platform: process.platform,
  smokeTest: IS_SMOKE_TEST,
  stockfishVersion: STOCKFISH_VERSION,
  profiles: Object.entries(ENGINE_PROFILES).map(([id, def]) => ({
    id,
    label: def.label,
    downloaded: fs.existsSync(downloadedEngineJs(id))
  }))
}));

ipcMain.handle('settings:get', () => readSettings());
ipcMain.handle('settings:save', (_event, data) => {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'Ungültige Einstellungen' };
  }
  try {
    writeSettings(data);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: String(error.message || error) };
  }
});

ipcMain.handle('engine:start', (_event, profile) => startEngine(profile));
ipcMain.handle('engine:profiles', () =>
  Object.entries(ENGINE_PROFILES).map(([id, def]) => ({
    id,
    label: def.label,
    downloaded: fs.existsSync(downloadedEngineJs(id))
  }))
);
ipcMain.handle('engine:redownload', async (event, profile) =>
  downloadEngine(profile, event.sender)
);
ipcMain.on('engine:command', (_event, command) => sendEngineCommand(command));

ipcMain.handle('window:toggle-fullscreen', () => {
  if (!mainWindow) return false;
  const next = !mainWindow.isFullScreen();
  mainWindow.setFullScreen(next);
  return next;
});
ipcMain.handle('window:is-fullscreen', () => Boolean(mainWindow && mainWindow.isFullScreen()));
ipcMain.handle('window:toggle-devtools', () => {
  if (!mainWindow) return false;
  if (mainWindow.webContents.isDevToolsOpened()) {
    mainWindow.webContents.closeDevTools();
    return false;
  }
  mainWindow.webContents.openDevTools({ mode: 'detach' });
  return true;
});

ipcMain.on('smoke:result', (_event, result) => {
  if (!IS_SMOKE_TEST) return;
  if (smokeTimer) clearTimeout(smokeTimer);
  if (result && result.ok) {
    console.log(`SMOKE_OK ${JSON.stringify(result.details || {})}`);
    app.exit(0);
  } else {
    console.error(`SMOKE_FAIL ${JSON.stringify(result || {})}`);
    app.exit(1);
  }
});

// ---------------------------------------------------------------- lifecycle

app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    if (contents.getType() === 'webview') {
      if (isChessCom(url)) {
        contents.loadURL(url).catch(() => {});
      } else if (/^https?:/i.test(url)) {
        shell.openExternal(url).catch(() => {});
      }
      return { action: 'deny' };
    }
    if (isChessCom(url)) return { action: 'allow' };
    if (/^https?:/i.test(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });
});

app.whenReady().then(() => {
  try {
    app.userAgentFallback = app.userAgentFallback
      .replace(/\sElectron\/[\d.]+/gi, '')
      .replace(/\schessmaster\/[\d.]+/gi, '');
  } catch {}
  registerAppProtocol();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  stopEngine();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  stopEngine();
});
