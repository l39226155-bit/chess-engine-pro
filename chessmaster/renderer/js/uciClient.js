import {
  parseInfoLine,
  parseBestMove,
  toWhiteScore,
  optionCommands,
  buildGoCommand
} from './uciParser.js';

const OPTION_PATTERN = /^setoption name (.+?) value (.+)$/;

export class UciClient {
  constructor(api, { onStatus, onUpdate, onBestMove } = {}) {
    this.api = api;
    this.onStatus = onStatus || (() => {});
    this.onUpdate = onUpdate || (() => {});
    this.onBestMove = onBestMove || (() => {});
    this.appliedOptions = {};
    this.engineReady = false;
    this.searching = false;
    this.current = null;
    this.pendingRequest = null;
    this.stopTimer = null;
    this.queuedOnce = [];
    this.lineUnsubscribe = api.engine.onLine((line) => this.handleLine(line));
    this.statusUnsubscribe = api.engine.onStatus((status) => this.handleStatus(status));
  }

  handleStatus(status) {
    if (!status || typeof status !== 'object') return;
    if (status.state === 'starting') {
      this.engineReady = false;
      this.searching = false;
      this.current = null;
      this.pendingRequest = null;
      this.appliedOptions = {};
      if (this.stopTimer) clearTimeout(this.stopTimer);
      this.stopTimer = null;
      this.onStatus(status);
    } else if (status.state === 'ready') {
      this.engineReady = false;
      this.api.engine.command('uci');
      this.onStatus({ ...status, state: 'initializing' });
    } else if (status.state === 'error') {
      this.engineReady = false;
      this.searching = false;
      this.current = null;
      const onceRequests = this.queuedOnce.splice(0);
      onceRequests.forEach((request) => request.reject(new Error(status.message || 'Engine-Fehler')));
      this.onStatus(status);
    } else {
      this.onStatus(status);
    }
  }

  start(profile) {
    this.engineReady = false;
    this.searching = false;
    this.current = null;
    this.pendingRequest = null;
    this.appliedOptions = {};
    return this.api.engine.start(profile);
  }

  async restart(profile) {
    const result = await this.start(profile);
    return result;
  }

  handleLine(line) {
    if (typeof line !== 'string') return;
    const trimmed = line.trim();
    if (!trimmed) return;

    if (trimmed === 'uciok') {
      if (this.currentSettings) this.applyOptions(this.currentSettings);
      this.api.engine.command('isready');
      return;
    }
    if (trimmed === 'readyok') {
      if (!this.engineReady) {
        this.engineReady = true;
        this.onStatus({ state: 'ready' });
        const queued = this.queuedOnce.splice(0);
        for (const request of queued) this.startSearch(request);
      }
      return;
    }
    if (trimmed.startsWith('info ')) {
      this.handleInfo(trimmed);
      return;
    }
    if (trimmed.startsWith('bestmove')) {
      this.handleBestMove(trimmed);
    }
  }

  applyOptions(settings) {
    this.currentSettings = settings;
    for (const command of optionCommands(settings)) {
      const match = OPTION_PATTERN.exec(command);
      if (!match) continue;
      const [, name, value] = match;
      if (this.appliedOptions[name] !== value) {
        this.appliedOptions[name] = value;
        this.api.engine.command(command);
      }
    }
  }

  buildSnapshot(request) {
    const lines = Array.from(request.linesByRank.values())
      .filter((line) => line.rank <= request.multiPV)
      .sort((a, b) => a.rank - b.rank);
    return {
      fen: request.fen,
      turn: request.turn,
      depth: request.depth,
      seldepth: request.seldepth,
      nodes: request.nodes,
      nps: request.nps,
      hashfull: request.hashfull,
      timeMs: request.timeMs,
      lines,
      bestMove: null,
      thinking: true
    };
  }

  handleInfo(line) {
    const info = parseInfoLine(line);
    const request = this.current;
    if (!info || !request) return;
    if (info.depth != null) {
      request.depth = Math.max(request.depth, info.depth);
      if (info.seldepth != null) request.seldepth = Math.max(request.seldepth, info.seldepth);
    }
    if (info.nodes != null) request.nodes = info.nodes;
    if (info.nps != null) request.nps = info.nps;
    if (info.hashfull != null) request.hashfull = info.hashfull;
    if (info.time != null) request.timeMs = info.time;

    if (info.score && info.pv.length > 0) {
      const rank = Math.max(1, info.multipv || 1);
      request.linesByRank.set(rank, {
        rank,
        scoreRaw: info.score,
        score: toWhiteScore(info.score, request.turn),
        depth: info.depth ?? request.depth,
        pv: info.pv.slice(0, 32),
        nodes: info.nodes ?? request.nodes
      });
      if (request.mode === 'stream' && request.onUpdate) {
        request.onUpdate(this.buildSnapshot(request));
      }
    }
  }

  handleBestMove(line) {
    const parsed = parseBestMove(line);
    const request = this.current;
    if (!request) return;

    if (request.cancelled) {
      if (this.stopTimer) clearTimeout(this.stopTimer);
      this.stopTimer = null;
      this.searching = false;
      this.current = null;
      const pending = this.pendingRequest;
      this.pendingRequest = null;
      if (pending) this.startSearch(pending);
      return;
    }

    const snapshot = this.buildSnapshot(request);
    snapshot.bestMove = (parsed && parsed.best) || snapshot.lines[0]?.pv?.[0] || null;
    snapshot.ponder = parsed ? parsed.ponder : null;
    snapshot.thinking = false;
    snapshot.final = true;

    if (request.timer) clearTimeout(request.timer);
    this.searching = false;
    this.current = null;

    if (request.mode === 'once') {
      request.resolve(snapshot);
    } else {
      if (request.onUpdate) request.onUpdate(snapshot);
      if (request.onBestMove) request.onBestMove(snapshot);
    }

    const pending = this.pendingRequest;
    this.pendingRequest = null;
    if (pending) this.startSearch(pending);
  }

  startSearch(request) {
    if (!this.engineReady) {
      if (request.mode === 'once') this.queuedOnce.push(request);
      return;
    }

    if (this.searching) {
      if (this.current) this.current.cancelled = true;
      this.pendingRequest = request;
      this.api.engine.command('stop');
      if (this.stopTimer) clearTimeout(this.stopTimer);
      this.stopTimer = setTimeout(() => {
        this.stopTimer = null;
        if (this.pendingRequest === request) {
          this.searching = false;
          this.current = null;
          this.pendingRequest = null;
          this.startSearch(request);
        }
      }, 1500);
      return;
    }

    this.searching = true;
    this.current = {
      ...request,
      cancelled: false,
      depth: 0,
      seldepth: 0,
      nodes: 0,
      nps: 0,
      hashfull: 0,
      timeMs: 0,
      linesByRank: new Map(),
      multiPV: Math.max(1, request.settings.topMoves || 1)
    };
    this.applyOptions(request.settings);
    this.api.engine.command(`position fen ${request.fen}`);
    this.api.engine.command(buildGoCommand(request.settings));
  }

  analyze(fen, settings, turn, { onUpdate, onBestMove } = {}) {
    this.startSearch({
      mode: 'stream',
      fen,
      settings,
      turn,
      onUpdate,
      onBestMove
    });
  }

  analyzeOnce(fen, settings, turn, timeoutMs = 30000) {
    return new Promise((resolve, reject) => {
      const request = {
        mode: 'once',
        fen,
        settings,
        turn,
        resolve,
        reject
      };
      request.timer = setTimeout(() => {
        if (this.current === request) {
          request.cancelled = true;
          this.api.engine.command('stop');
          this.searching = false;
          this.current = null;
        }
        reject(new Error('Engine-Zeitüberschreitung'));
      }, timeoutMs);
      this.startSearch(request);
    });
  }

  stop() {
    if (!this.current) {
      this.pendingRequest = null;
      return;
    }
    if (!this.current.cancelled) {
      this.current.cancelled = true;
      this.pendingRequest = null;
      this.api.engine.command('stop');
      if (this.stopTimer) clearTimeout(this.stopTimer);
      this.stopTimer = setTimeout(() => {
        this.stopTimer = null;
        if (this.current && this.current.cancelled) {
          this.searching = false;
          this.current = null;
        }
      }, 800);
    }
  }

  sendRaw(command) {
    this.api.engine.command(command);
  }

  dispose() {
    if (this.lineUnsubscribe) this.lineUnsubscribe();
    if (this.statusUnsubscribe) this.statusUnsubscribe();
  }
}
