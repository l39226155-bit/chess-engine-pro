# ChessMaster

Eigenständige Electron-Desktop-App mit integriertem Chess.com-Browser, lokaler Stockfish-Engine (WASM), Analysefenster, Training und Engine-Einstellungen.

## Start

```bash
cd chessmaster
npm install
npm start
```

## Tests

```bash
npm test          # Unit-Tests (Node Test Runner)
npm run smoke     # versteckter Electron-Smoke-Test mit echter Stockfish-Analyse
```

## Funktionen

- Integrierter Chess.com-Browser (WebView) mit Anmeldung, Zurück/Vorwärts, Neuladen, Startseite und Vollbild.
- Lokale Stockfish-19-WASM-Engine in einem separaten Electron-Utility-Prozess, UCI-Kommunikation, keine externen Schach-APIs.
- Zwei Engine-Profile (Lite und Full) sowie erneutes Herunterladen der Engine in den Benutzerordner.
- Einstellungen: Limit Strength, Move Time, Suchtiefe (0 = Zugzeit, max. 99), Hash, Skill Level, Top Moves, Engine Elo, Clock-Based Move Time; automatische Speicherung in `settings.json`.
- Analysefenster: Bewertungsleiste, Centipawns/Matt-in-X, Tiefe, Knoten/s, Hash-Auslastung, Denkzeit, Hauptvariante, Top Moves, Pfeile für bester Zug, Alternativen und gegnerische Antwort.
- Fehlererkennung mit einstellbaren Schwellwerten, Bewertungsverlust und Erklärung.
- Training: Hinweise ohne Ausführung, besten Zug anzeigen/spielen, gegnerische Antwort, Zugvergleich, Fehlerliste, Undo, Umwandlung (D/Q/R/B/N), Auto New Game, Auto Resign on Mate, Random Move Delay (nur lokal), PGN-Analyse, Eröffnungs-Explorer.
- Spielmodus-Erkennung anhand der Chess.com-URL und der angezeigten Stellung. Laufende Live- und Tagespartien sperren Engine-Hilfen, automatische Züge und Trainingsfunktionen. Analysebretter, Bot-Partien, beendete Partien und lokale Trainingsbretter sind erlaubt.

## Architektur

- `main.cjs`: Electron-Hauptprozess, App-Protokoll, Fenster, Einstellungen, Engine-Prozess, IPC.
- `preload.cjs`: sichere Brücke über `contextBridge`.
- `engine-host.cjs`: Utility-Prozess für Stockfish WASM.
- `renderer/js/settings.js`: Standardwerte, Normalisierung, Zugzeit.
- `renderer/js/uciParser.js`: UCI-Parser und -Formatierung.
- `renderer/js/uciClient.js`: Engine-Client mit Suche, Abbruch und einmaliger Analyse.
- `renderer/js/chesscom.js`: Modus-Erkennung, Fair-Play-Regeln, DOM-Auslesen und FEN-Verifikation.
- `renderer/js/moveQuality.js`: Zugklassifikation und Erklärungen.
- `renderer/js/boardView.js`: SVG-Brett mit Pfeilen und Zugzielen.
- `renderer/js/app.js`: Oberfläche, Browsersteuerung, Training, PGN-Auswertung.
