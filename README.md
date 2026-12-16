# CHESS ENGINE PRO

Native iOS-App (Swift · SwiftUI · WKWebView) mit eingebetteter **Stockfish**-Engine,
einem Premium-Analysebrett mit MultiPV-Pfeilen, fünf Spielstil-Profilen, einem
Trainingssystem, PGN-Import/-Export und einer integrierten **Chess.com**-Ansicht,
unter der die Engine-Analyse direkt mitläuft.

> App-Name: CHESS ENGINE PRO · Bundle-ID: `com.chessenginepro.app` · Minimum: iOS 17.0 · arm64

---

## 1. Funktionsumfang

| Bereich | Umsetzung |
|---|---|
| **Chess.com** | WKWebView mit persistenter Sitzung (`WKWebsiteDataStore.default()`), kompakter Kopf (Verbindung, Login, Synchronisation), Kurzmenü für Start/Online/Puzzles/Profil/Login, Sitzung löschen. Anmeldung ausschließlich über die offizielle Chess.com-Seite. |
| **Ein Bildschirm** | Chess.com und Stockfish sind zusammengeführt: unter der WebView sitzt ein kompaktes Analysepanel (Bewertung, bester Zug mit Zugqualität als Symbol und Text, zwei weitere Varianten, Tiefe, n/s, Fortschritt) mit aufklappbarem Detailbereich (FEN, Validierung, Version, Modus, Synchronzähler). Eine Engine-Instanz, ein `AnalysisManager` – auch das Trainingsspiel gegen die Engine nutzt den zentralen `EngineManager`. |
| **Modi** | Computer-, Trainings- und Analysepartien werden analysiert, beendete Partien ebenfalls. In einer laufenden Partie gegen einen Menschen wird die Stellung nur gespiegelt – keine Engine, die Schutzregel ist unveränderlich. Gemeinsame Demo-Sitzungen sind ausdrücklich gekennzeichnet: Banner im Analysebrett, im Analysepanel und auf dem Chess.com-Bildschirm. |
| **Stockfish** | Offizielle Stockfish-Quellen (17.1) werden im Build zu einer statischen iOS-Bibliothek kompiliert und **im App-Prozess** über das UCI-Protokoll angesteuert (eigener `std::cin`/`std::cout`-Transport, siehe `StockfishBridge.mm`). |
| **Fallback** | Ist die Bibliothek nicht eingebunden, übernimmt eine vollständige Swift-Engine (Alpha-Beta + Quiescence + MultiPV), damit Analyse, Training und Partien immer funktionieren. |
| **Analysebrett** | Tap-to-move, legale Zugvorschläge, letzter Zug, Schach-Markierung, animierte Figuren, 5 Brettdesigns, 3 Figurenstile, Koordinaten, Brett drehen. |
| **Pfeile** | `ArrowRenderer` (Canvas) mit Grün = bester Zug, Blau = gute Alternative, Gelb = interessant, Rot = kritisch/fehlerhaft. Anzahl, Palette, Labels und einzelne Pfeile per Auge-Symbol schaltbar. |
| **MultiPV** | 1–5 Varianten mit Bewertung, Hauptvariante (SAN), Zugqualität, Stil-Fit, Tags (Gabel, Opfer, offene Linie …). |
| **Spielstile** | SOLID, AGGRESSIVE, POSITIONAL, TACTICAL, BALANCED – transparente Heuristik auf echten Zugmerkmalen, immer durch den objektiven Bewertungsverlust gedeckelt. |
| **Qualität** | Hervorragend / Sehr gut / Gut / Interessant / Ungenauigkeit / Fehler / Patzer – ausschließlich aus dem Engine-Verlust klassifiziert. |
| **Training** | 58 maschinell verifizierte Aufgaben (Matt in 1/2/3, Taktik, Endspiele, Verteidigung), 14 Eröffnungslinien, Partie gegen die Engine. |
| **PGN** | Import über den Datei-Browser, vollständige Partieprüfung mit Bewertungsgraph, Genauigkeit, Fehlerliste, annotierter Export. |
| **Speicherung** | SQLite (`analyses.sqlite3`) für Analysen, `UserDefaults` für Einstellungen/Statistik. Alles lokal. |

### Architektur

```
ChessEnginePro/
├── App/                 AppEnvironment, RootView (Custom-Tabbar), App-Einstieg
├── Core/
│   ├── Chess/           Types, Board (Regeln, FEN), Board+SAN
│   ├── Engine/          EngineTypes, StockfishEngine (UCI), FallbackEngine,
│   │                    Bridge/ (C-Header, ObjC++-Transport, Stub)
│   ├── Analysis/        AnalysisManager, LivePositionSync, NaturalMoveSelection,
│   │                    MoveQuality, GameReview
│   ├── Live/            ChessComBrowser-Sonde, Positionsdetektor, LiveAnalysisPolicy
│   ├── PGN/             PGN-Parser/-Export, Datei-Import
│   └── Storage/         SettingsStore, AnalysisStore (SQLite)
├── Design/              Theme, Components, ChessBoardView + ArrowRenderer
├── Features/
│   ├── Home/ Play/ (inkl. Analysepanel) Analysis/ Training/ Review/ Profile/
└── Resources/           Assets.xcassets, TrainingPuzzles.json, Openings.json
```

Die im Auftrag genannten Bausteine heißen im Code: `ChessComBrowser`
(WebViewManager), `StockfishEngine` (StockfishManager), `AnalysisManager`,
`ChessBoardView`, `ArrowRenderer`, `PGN`, `SettingsStore`.

---

## 2. Build

### Voraussetzungen
* macOS mit Xcode 16 oder neuer
* [XcodeGen](https://github.com/yonaskolb/XcodeGen) (`brew install xcodegen`)
* Internetzugang für den Stockfish-Download (einmalig)

### Lokal

```bash
brew install xcodegen
ALLOW_STUB=0 ./scripts/build-stockfish.sh   # baut Build/Stockfish/<platform>/libstockfish.a
xcodegen generate                          # erzeugt ChessEnginePro.xcodeproj
open ChessEnginePro.xcodeproj
```

Das Xcode-Projekt wird aus `project.yml` generiert (die `.xcodeproj` ist bewusst
nicht eingecheckt). Der Pre-Build-Schritt ruft `scripts/build-stockfish.sh` auf,
sodass ein frischer Checkout direkt baubar ist; ohne Netz entsteht dabei eine
Stub-Bibliothek und die App nutzt automatisch die eingebaute Swift-Engine
(sichtbar in Einstellungen → Engine).

### Tests

```bash
# Unit- und Engine-Tests (inkl. echter Stockfish-Kette)
xcodebuild test -project ChessEnginePro.xcodeproj -scheme ChessEnginePro \
  -destination 'platform=iOS Simulator,name=iPhone 16' \
  -only-testing:ChessEngineProTests

# GUI-Tests (Chess.com-Bildschirm, Analysepanel, Demo-Banner)
xcodebuild test -project ChessEnginePro.xcodeproj -scheme ChessEnginePro \
  -destination 'platform=iOS Simulator,name=iPhone 16' \
  -only-testing:ChessEngineProUITests
```

Abgedeckt: Perft (Startstellung, Kiwipete, En-passant-/Umwandlungsstellung),
FEN-Rundreise, Rochade (inkl. Rochade durch bedrohtes Feld), En passant,
Umwandlung, Matt/Patt, SAN-Disambiguierung, PGN-Parsing/-Export, Qualitäts- und
Stil-Invarianten, gebündelte Trainingsdaten, Fallback-Engine, SQLite-Store,
Stockfish-MultiPV und die vollständige Kette Erkennung → FEN → Synchronisation →
Stockfish → drei Varianten (`StockfishIntegrationTests`).

### Trainingsdaten neu erzeugen

```bash
pip install python-chess
python scripts/generate_training_data.py
```

Das Skript erzeugt alle Aufgaben per Suche und **verifiziert jede Lösung**
(Zwangsläufe des Gegners, echtes Matt, eindeutiger Verteidigungszug,
eindeutiger Materialgewinn). Aktueller Stand: 58 Aufgaben, 14 Eröffnungen.

---

## 3. GitHub Actions → IPA → GitHub Release

Workflow: [`.github/workflows/ios.yml`](.github/workflows/ios.yml)

1. **`prepare`** (einmalig): Checkout auf `macos-15-intel` (bzw. Eingabe `runner`),
   Xcode via `setup-xcode`, **XcodeGen 2.49.1** aus dem Cache installieren oder
   gepinnt herunterladen, **Stockfish** für `iphoneos/arm64` und den Simulator
   (Auto-Erkennung `x86_64`/`arm64`) mit Cache bauen und das Xcode-Projekt mit
   XcodeGen erzeugen. `Build/Stockfish` und `ChessEnginePro.xcodeproj` werden als
   Artefakt `ios-build-deps` an die Folgejobs weitergegeben.
2. **`unit-tests`**, **`ui-tests`** und **`archive`** laufen danach **parallel**
   auf eigenen Runnern. Jeder Job lädt nur das Dependency-Artefakt und nutzt
   seinen eigenen DerivedData-Cache mit Quell-Hash-Key und Fallback-Prefix.
3. **Unit-Tests** (Regeln, Perft, PGN, Engine, echte Stockfish-Kette inkl.
   MultiPV) laufen auf dem iOS-Simulator. Der Simulator wird schon während der
   Kompilierung gestartet.
4. **GUI-Tests** (`ChessEngineProUITests`) prüfen den Chess.com-Bildschirm mit
   Analysepanel sowie das sichtbare Demo-Banner in einem gemeinsamen App-Start.
5. **Archiv** (`generic/platform=iOS`, ohne Signierung), Nachweis von
   `stockfish_main` in der App-Binary und **IPA-Packaging**
   (`Payload/ChessEnginePro.app` → ZIP).
6. **Artefakt** `ChessEnginePro-ipa` steht 30 Tage zum Download bereit; Logs
   liegen in `unit-test-logs`, `ui-test-logs` und `archive-logs`.
7. **Release-Job** (bei Tag `v*` oder manuellem Start, nach allen drei Jobs)
   erstellt automatisch eine Versionsnummer, ein GitHub-Release und lädt die IPA
   als Asset hoch.

Cache-Keys: XcodeGen `xcodegen-<version>-<os>-<arch>`, Stockfish
`stockfish-<version>-<os>-<arch>-<hash aus Build-Skript und Bridge>-v6`,
DerivedData `deriveddata-<os>-<arch>-<unit|ui|archive>-<quellhash>-v1`, jeweils
mit `restore-keys`-Prefix-Fallback. Stockfish wird nur neu kompiliert, wenn sich
`scripts/build-stockfish.sh` oder die Bridge-Quellen ändern (oder der Cache
fehlt).

IPA herunterladen: *Actions → iOS Build & Release → letzter Lauf → Artifacts*
oder über die Release-Seite. Lokal entstehen die Dateien unter `artifacts/`
(`ChessEnginePro.xcarchive`, `ChessEnginePro.ipa`, Logs).

### Ohne Mac: Repo anlegen und Build starten

Der Workflow läuft auf einem macOS-Runner und braucht keinen Mac vor Ort:

```bash
git init -b main
git add .
git commit -m "CHESS ENGINE PRO 1.0.0"
git remote add origin https://github.com/<DEIN-NAME>/chess-engine-pro.git
git push -u origin main
```

* **Nur IPA bauen:** *Actions → iOS Build & Release → Run workflow*.
* **Release mit IPA:** Tag setzen und pushen:
  ```bash
  git tag v1.0.0
  git push origin v1.0.0
  ```
  Der Release-Job lädt die IPA als Asset an `.../releases/tag/v1.0.0` hoch.

Beim ersten Lauf (kalter Cache) dauern Stockfish-Build und Xcode-Kompilierung
einige Minuten. Danach greifen XcodeGen-, Stockfish- und DerivedData-Cache;
Folgeläufe brauchen nur noch inkrementelle Kompilierung, die kurzen Tests und
das IPA-Packaging. Schlägt ein Job fehl, zeigen `unit-test-logs`,
`ui-test-logs` und `archive-logs` die vollständigen Logs.

---

## 4. Installation mit Sideloadly

1. [Sideloadly](https://sideloadly.io) für Windows/macOS installieren, iPhone per
   Kabel verbinden und entsperren.
2. `ChessEnginePro.ipa` in Sideloadly ziehen.
3. Apple-ID im Feld **Apple account** eintragen (Sideloadly signiert lokal; das
   Passwort geht nur an Apple, nicht an dieses Projekt).
4. **Start** antippen. Nach der Installation auf dem iPhone:
   *Einstellungen → Allgemein → VPN & Geräteverwaltung → Entwicklerprofil vertrauen.*
5. Mit einer kostenlosen Apple-ID ist die App **7 Tage** gültig und muss danach
   neu signiert werden; ein bezahlter Developer-Account verlängert das auf 1 Jahr.

**Signierung:** Die IPA ist absichtlich **unsigniert**. Es liegen keine
Zertifikate, Provisioning-Profile oder Passwörter im Repository. Sideloadly
(oder AltStore) signiert mit deiner Apple-ID. Alternativ kann der Workflow um
`ExportOptions.plist` + Zertifikats-Secrets für ein eigenes Team erweitert werden.

---

## 5. Rechtliches & Grenzen

* **Chess.com**: Es wird ausschließlich die öffentliche Website im WKWebView
  angezeigt. Es werden keine internen/privaten APIs aufgerufen, keine
  Schutzmechanismen umgangen und keine Zugangsdaten gelesen oder gespeichert.
  Die App steht in keiner offiziellen Verbindung zu Chess.com. Für die Nutzung
  gelten die Chess.com-Nutzungsbedingungen; ein App-Store-Review kann eine reine
  Website-Einbettung ablehnen – der hier dokumentierte Weg ist Sideloading.
* **PGN von Chess.com**: Statt privater Schnittstellen wird der offizielle
  PGN-Export verwendet (Datei importieren). Das ist die von Chess.com
  unterstützte Variante.
* **Stockfish**: GPLv3. Der Quellcode der Engine ist unter
  <https://github.com/official-stockfish/Stockfish> verfügbar; dieses Repository
  enthält den vollständigen App-Quellcode, womit die GPL-Anforderungen für eine
  Weitergabe erfüllt werden können.
* **Engine im Prozess**: Stockfish läuft im App-Prozess (kein `fork/exec` unter
  iOS möglich). Ein Engine-Fehler kann daher die App beenden; die Analyse ist auf
  Threads/Depth begrenzt und über „Akkuoptimierung“ bzw. Thread-Limit zähmbar.
* **Was hier nicht ausgeführt werden konnte**: Dieses Projekt wurde auf einem
  Windows-Rechner erstellt. Swift-/Xcode-Kompilierung, Simulator- und
  Gerätetests, der IPA-Build sowie die Chess.com-Anmeldung konnten hier nicht
  ausgeführt werden – genau dafür ist der CI-Workflow da. Die Schachregeln,
  Trainingsdaten und JSON-/Shell-Artefakte wurden lokal geprüft (Perft-Werte
  sind als Tests hinterlegt, alle Puzzle-Lösungen mit python-chess verifiziert).

---

## 6. Persistente WebView, Tabs und Live-Synchronisation

**Persistente Chess.com-WebView.** Die `WKWebView` gehört `AppEnvironment` und wird
genau einmal erzeugt. `RootView` hält die Chess.com-Ebene dauerhaft im View-Baum
und blendet sie nur aus (`opacity`, `allowsHitTesting`), statt sie zu zerstören.
Dadurch bleiben Seite, Cookies/Sitzung, Scrollposition, laufende Partie und
JavaScript-Zustand über jeden Tabwechsel erhalten; `WebViewContainer.updateUIView`
lädt nie nach. Geladen wird erst beim ersten Besuch des Tabs (`startIfNeeded()`).

**Tabs.** HOME · CHESS.COM · TRAINING · SETTINGS (`AppTab`). Chess.com ist der
zentrale Arbeitsbereich; einen eigenen Stockfish-Tab gibt es nicht mehr.

**Analysepanel.** `AnalysisPanelView` sitzt direkt unter der WebView und ist die
einzige Stelle, an der Live-Ergebnisse erscheinen. Zugeklappt zeigt es eine
Zeile: Bewertungs-Chip, bester Zug mit Zugqualität und Folgzug, Tiefe, echte
Nodes pro Sekunde und Analysefortschritt. Aufgeklappt (Chevron) folgen der
beste Zug und zwei weitere Varianten (Tipp öffnet das Analysebrett mit dieser
Variante), die verifizierte FEN mit Validierungs-, Versions- und Modusangabe
sowie die Aktionen *Brett*, *Neu* und *Drehen*. Alle Werte stammen aus
`AnalysisManager`; solange die Engine nichts geliefert hat, steht dort ein
Platzhalter statt einer erfundenen Zahl.

**Analysebrett.** Das frühere Stockfish-Fenster lebt als Vollbild-Analysebrett
weiter (`AnalysisView` mit `onClose`): Brett, Pfeile, Natural Move Selection,
Variantenliste, Zugliste, Editor (inkl. FEN-Eingabe), PGN-Import/-Export und
die Analyse-Einstellungen. Erreichbar über Home („Neue Analyse“), das Panel
(„Brett“) und das Training („Eigene Stellung“). Beim Schließen übernimmt das
Panel wieder die Stellung der Seite (`resumeFromChessCom()` + erzwungener
Snapshot). Während das Brett offen ist, werden Seiten-Payloads ignoriert, damit
keine zweite Berechnung die bearbeitete Stellung überschreibt.

**EngineManager.** Zentraler Besitzer der Engine: wählt Backend (Stockfish oder
eingebaute Engine), setzt Threads/Hash/MultiPV und ist der einzige Ort, der
`stop()` aufruft. Auch das Trainingsspiel gegen die Engine (`EnginePlaySession`)
bekommt die Engine aus dem `EngineManager` – es wird keine zweite Engine-Instanz
erzeugt. Bei `scenePhase == .background` werden Berechnungen pausiert, beim
Zurückkehren setzt `AnalysisManager.resumeAfterBackground()` sie fort.

**LivePositionSync.** Jede Brettänderung (Zug, Undo, Reset, Editor, PGN-Import,
Sprung zu Ply) läuft durch `LivePositionSync.publish(...)`. Vor der Übergabe an
Stockfish wird die Stellung validiert: FEN-Rundreise, genau ein König je Seite,
keine Bauern auf der Grundlinie, Gegner nicht im Schach, En-passant-Feld
konsistent. Unveränderte Stellungen werden dedupliziert; erst danach startet die
Engine neu. Ein Analyse-Start prüft zuerst, ob die Stellung bereits synchron
ist, damit dieselbe Stellung bei der Live-Erkennung nicht doppelt verarbeitet
wird (`syncStats.duplicates` bleibt bei einer neuen erkannten Stellung 0). Der
Snapshot enthält FEN, Zugrecht, letzten Zug (SAN), Ply, Zugfolge, Spielende und
die Zugart (Rochade, En passant, Umwandlung, Doppelschritt, Schlagen) – sichtbar
im Analysepanel inkl. Fortschrittsbalken (Tiefe/Zeit).

**Tests:** `ChessEngineProTests/LiveSyncTests.swift` deckt Veröffentlichung,
Deduplizierung, Zugarten, Matt-Erkennung und alle Ablehnungsgründe ab.

---

## 7. Live-Erkennung der Chess.com-Stellung

Die App liest die Stellung einer geöffneten Chess.com-Partie selbst aus – ohne
manuelles Abfragen, ohne Reload der Seite und ohne private Schnittstelle.

**Datenquelle.** `ChessComPositionScript.source` wird als `WKUserScript`
(`.atDocumentEnd`, Main Frame) in die persistente WebView injiziert und liest
ausschließlich, was die Seite ohnehin anzeigt: die Figurenelemente samt
`square-NN`-Klasse (mit Rechteck-Fallback), die sichtbare Zugliste (`.node`),
den Zugindikator der Uhren, den Partieende-Hinweis und die Partie-ID. Es wird
nichts geschrieben, kein Cookie gelesen und keine Anfrage an Chess.com
gestellt. Ein `MutationObserver` (140 ms entprellt) plus langsames Polling
(1,2 s) melden nur dann einen neuen Stand, wenn sich der Fingerabdruck aus
Stellung, Zugrecht, Zugliste und Status geändert hat.

**Verifikation.** `ChessComPositionDetector` prüft jeden Stand auf zwei Wegen:

1. *Zugliste verifiziert* – die sichtbaren SAN-Züge werden mit der eigenen
   Regel-Engine nachgespielt. Stimmt das Ergebnis mit dem erkannten Brett
   überein, sind FEN, Rochaderechte, En-passant-Feld, Halbzug- und Vollzugzähler
   exakt.
2. *Brett erkannt* (Fallback) – die 64 Felder gelten als Wahrheit, das
   Zugrecht kommt von der Uhr, Rochaderechte werden aus der Stellung von König
   und Türmen abgeleitet. Diese Herkunft wird in der Oberfläche benannt.

Erst danach greift `LivePositionSync.publish(...)`: FEN-Rundreise, Königszahl,
Bauern auf der Grundlinie, Gegner-im-Schach und En-passant-Konsistenz müssen
bestehen, sonst wird die Stellung verworfen und im UI mit Grund angezeigt.

**Ereignisse und Versionen.** Jede übernommene Stellung erhält eine streng
monotone Versionsnummer (Basis der Seite, bei einem Reload auf die interne
Version neu aufgesetzt). Daraus entstehen die Ereignisse *Neue Partie*, *Weiß
am Zug*, *Schwarz am Zug*, *Gegner hat gezogen*, *Partie beendet*,
*Zurückgesetzt* und *Stellung geladen*. Veraltete Messungen (Version ≤ aktuell)
werden verworfen, doppelte Stellungen (gleiche FEN und gleicher Ply) gezählt und
übersprungen – sichtbar als `übernommen · doppelt · veraltet · verworfen`.

**Engine.** Eine neue gültige Stellung wird sofort analysiert: die laufende
Suche wird über den Generationen-Zähler beendet, das Engine-Objekt bleibt
bestehen (`position fen …`, MultiPV aus den Einstellungen). Auf dem Chess.com-
Bildschirm gilt die volle eingestellte Tiefe; auf den anderen Tabs bleibt die
Live-Analyse auf Tiefe 12 begrenzt (`liveDepthCap`), damit im Hintergrund keine
CPU verbrannt wird. Alte Ergebnisse werden beim Positionswechsel sofort
geleert, späte Engine-Updates über die Generation verworfen.

**Chess.com-Bildschirm.** Die Seite füllt den Bildschirm ohne Adressleiste und
ohne Browser-Navigation. Darüber liegt ein kompakter Kopf: Krone, Schriftzug,
Verbindungs- und Login-Status, Seitenmodus, ein dezentes Synchronisationssymbol
und ein Menü mit Start, Online spielen, Puzzles, Profil, Login, Neuladen und
„Analysebrett öffnen“. Darunter das Analysepanel. Die WebView wird beim
App-Start einmal geladen; ein Tabwechsel layoutet sie nur neu und lädt sie nie
nach, damit Sitzung, Scrollposition und laufende Partie erhalten bleiben.

**Modi und ihre Behandlung.** `LiveAnalysisPolicy` ordnet jede Seite einem Modus
zu und entscheidet pro Stellung:

| Modus | Erkennung | Engine |
| --- | --- | --- |
| Computerpartie (`/play/computer`) | URL | volle Analyse |
| Analysebrett (`/analysis`) | URL | volle Analyse |
| Training/Puzzles (`/puzzles`, `/practice`, …) | URL | volle Analyse |
| Laufende Partie gegen einen Menschen (`/game/…`, `/play/online`) | URL, kein Partieende | **gesperrt** |
| Beendete Partie | Partieende im Payload oder Matt/Patt/Remis auf dem Brett | volle Analyse |
| Gemeinsame Demo-Sitzung | ausdrücklich in der App gestartet | volle Analyse, sichtbar für alle |

**Laufende Partie gegen einen Menschen.** Die Kette Erkennung → Validierung →
FEN → Snapshot läuft weiter, damit das Panel die erkannte Stellung und die
Synchronzähler zeigen kann. `AnalysisManager.ingest(..., allowAnalysis: false)`
mirroriert das Brett, ruft `stop()` auf, leert Bewertung, Varianten und
Fortschritt und setzt den Status „Laufende Partie gegen einen Menschen – Engine
gesperrt“. Es wird keine Suche gestartet, auch nicht im Hintergrund. Fällt das
Partieende (Payload-Flag oder Matt/Patt/Remis auf dem validierten Brett), wird
dieselbe Stellung automatisch freigegeben und analysiert. Die Regel ist nicht
konfigurierbar und wird nirgends umgangen.

**Gemeinsame Demo-Sitzung.** Über Home → „Demo-Sitzung (Pass-and-Play)“ startet
eine ausdrücklich gekennzeichnete Sitzung auf dem App-Brett: zwei Spieler am
selben Gerät, Engine für beide sichtbar (Banner über dem Brett, im Analysepanel
„Gemeinsame Analyse aktiv · Engine-Unterstützung für alle sichtbar", zusätzlich
auf dem Chess.com-Bildschirm, Beenden-Knopf). Sie schaltet keine Online-Partie
frei – sie ist der ehrliche Weg, die Engine-Integration im Unterricht
vorzuführen.

**Ehrliche FEN.** Der Fallback kennzeichnet in `FenConfidence`, welche Felder
verifiziert sind. Zugrecht ohne Uhr, Rochaderechte, En-passant-Feld,
Halbzugzähler und Zugnummer gelten dort als geschätzt und werden im UI als
„Geschätzt: …" ausgewiesen. Nur die verifizierte Zugliste liefert eine
vollständig geprüfte FEN.

**Grenze.** Die Erkennung hängt an der gerenderten DOM-Struktur von Chess.com.
Ändert Chess.com seine Markup-Klassen oder rendert ein Brett ausschließlich auf
Canvas, findet die Sonde keine Stellung; die App zeigt dann „noch keine gültige
Stellung“ statt einer geratenen FEN. Geprüft ist die Kette durch Unit-Tests
(Payload-Decoding, FEN-Aufbau, Zuglisten-Verifikation, Fallback, Versionen,
Dedupe, Ereignisse); ein Test gegen die echte Chess.com-Seite ist in dieser
Umgebung ohne iPhone nicht möglich.

**Tests:** `ChessEngineProTests/ChessComDetectionTests.swift`,
`LiveSyncVersionTests.swift`, `StrategicExplainerTests.swift` sowie
`LiveSyncTests.swift`.

---

## 8. Version

`2.6.0` (Build 9) · Marketing-Version in `project.yml` (`MARKETING_VERSION`).
---

## 9. Qualitätsprüfung (v2.6)

**Automatisch geprüft (GitHub Actions, iOS-Simulator):**

| Bereich | Test |
| --- | --- |
| FEN-Aufbau, Zuglisten-Verifikation, Halbzug-/Vollzugzähler, En passant, Rochade | `ChessComDetectionTests` |
| Fallback-Markierung als geschätzt (Zugrecht, Rochade, En passant, Zähler) | `ChessComDetectionTests` |
| Plausibilität: Königszahl, Bauern auf der Grundlinie, Figurenzahl, benachbarte Könige, unlesbare FEN | `ChessComDetectionTests`, `LiveSyncTests` |
| Versionierung, schnelle Zugfolgen, veraltete/doppelte Updates, Undo/Import/Reset, Ereignisse | `LiveSyncVersionTests` |
| Jede übernommene Stellung erreicht die Engine, auch während einer laufenden Partie | `AnalysisManagerLiveTests` |
| Nur gültige Stellungen erreichen Brett und Engine; schnelle Züge analysieren nur die letzte Stellung; Reload-Rebase | `AnalysisManagerLiveTests` |
| WebView lädt genau einmal, Tabwechsel/Snapshot/Session-Refresh navigieren nicht | `ChessComBrowserLifecycleTests` |
| Seitenmodus-Klassifikation (Computer, Analyse, Training, Online-Partie), beendete Partie, Vorschlags-Gate | `LiveAnalysisPolicyTests` |
| Laufende Partie wird gespiegelt, aber nie analysiert; Wechsel in den gesperrten Modus löscht alte Varianten; beendete Partie wird analysiert | `AnalysisManagerModeTests` |
| Regeln, Perft, SAN/PGN, Engine-Bridge, Speicherung | `ChessCoreTests`, `EngineTests` |

**Nicht geprüft – benötigt ein echtes iPhone:**

* Die DOM-Selektoren auf der echten Chess.com-Seite (`.piece`, `square-NN`,
  `.node`, Uhr-Indikator, Partieende-Banner). Die Erkennung ist **nicht** gegen
  die Live-Seite getestet; sie kann dort fehlschlagen oder eine Stellung
  ablehnen.
* WKWebView-Persistenz über echte Tabwechsel: Login, Cookies, Scrollposition und
  laufende Partie auf dem Gerät.
* Signierung/Sideloading und der Chess.com-Login im WebView.
* Stockfish-Laufzeit auf dem Gerät (CPU-Last, Wärme, Hintergrundverhalten).
* Darstellung des neuen Layouts (kompakter Kopf, Analysepanel, aufgeklappter
  Detailbereich) auf kleinen und großen iPhones, inklusive Safe Areas und
  Querformat.
* Ob der Chess.com-Seitenmodus in jeder Spielart an der erwarteten URL hängt;
  die Klassifikation ist bewusst rein URL-basiert und nicht gegen die Live-Seite
  geprüft.

**Bekannte Grenzen:** Canvas-only-Boards oder geänderte Chess.com-Klassen
liefern keine Stellung; virtuelle Zuglisten ohne SAN führen zum Brett-Fallback
mit „geschätzt". In Online-Partien zeigt das Panel keine Engine-Vorschläge; für
Analyse, Training und Partien gegen den Computer ist die Analyse freigeschaltet.

---

## 7. ChessMaster (Electron-Desktop-App)

Zusätzlich zum iOS-Projekt liegt in [`chessmaster/`](chessmaster/README.md) die
eigenständige Desktop-App **ChessMaster**: integrierter Chess.com-Browser
(Electron-WebView), lokale **Stockfish-19-WASM-Engine** in einem separaten
Utility-Prozess über UCI, Analysefenster (Bewertungsleiste, Centipawns/Matt,
Tiefe, n/s, Hash, Denkzeit, PV, Top Moves, Pfeile), Zugqualität und
Fehlererkennung, Trainingsmodus (Hinweise, Engine-Antwort, Zugvergleich,
Undo, Umwandlung, Auto New Game, Auto Resign on Mate, Random Move Delay,
PGN-Auswertung, Eröffnungs-Explorer), Engine-Einstellungen mit automatischer
Speicherung sowie Spielmodus-Erkennung mit Fair-Play-Sperre für laufende Live-
und Tagespartien.

```bash
cd chessmaster
npm install
npm test        # 25 Unit-Tests (Node Test Runner)
npm run smoke   # Electron-Smoke-Test mit echter Stockfish-Analyse
npm start       # App starten
```

Die App nutzt keine externen Schach-APIs; Chess.com wird ausschließlich als
Webseite angezeigt und die Engine läuft vollständig lokal.
