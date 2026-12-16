//
//  StockfishIntegrationTests.swift
//  CHESS ENGINE PRO
//
//  End-to-end tests with the real embedded Stockfish build: detection -> FEN
//  validation -> LivePositionSync -> AnalysisManager -> Stockfish -> MultiPV
//  results (best move plus two further variants). Skipped only when the build
//  has no Stockfish library linked.
//

import XCTest
@testable import ChessEnginePro

@MainActor
final class StockfishIntegrationTests: XCTestCase {

    private func makeManager(depth: Int = 8, multiPV: Int = 3) -> AnalysisManager {
        let settings = SettingsStore()
        settings.settings.engineEnabled = true
        settings.settings.autoAnalyze = true
        settings.settings.backend = .stockfish
        settings.settings.useTimeLimit = false
        settings.settings.depth = depth
        settings.settings.multiPV = multiPV
        settings.settings.style = .balanced
        return AnalysisManager(settings: settings, engines: EngineManager(settings: settings))
    }

    private func payload(moves: [String], placement: String, side: String, boardID: String) -> ChessComPositionPayload {
        ChessComPositionPayload(session: "stockfish-session",
                                sequence: 1,
                                placement: placement,
                                sideToMove: side,
                                moves: moves,
                                userColor: "w",
                                isGameOver: false,
                                boardID: boardID)
    }

    private func waitForFinalAnalysis(_ manager: AnalysisManager, timeout: TimeInterval = 25) async -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if !manager.isAnalyzing, !manager.candidates.isEmpty { return true }
            try? await Task.sleep(nanoseconds: 100_000_000)
        }
        return false
    }

    // MARK: - Full pipeline

    func testCompleteDetectionToStockfishPipelineProducesThreeVariants() async throws {
        try XCTSkipUnless(StockfishBuild.isLinked, "Stockfish ist in diesem Build nicht eingebunden")

        // 1. Page payload after 1. e4 from the visible move list.
        let afterE4 = ChessComPositionDetector.replay(["e4"])
        let placement = ChessComPositionDetector.placementString(afterE4.board)
        let raw = payload(moves: ["e4"], placement: placement, side: "b", boardID: "game-stockfish-1")

        // 2. Detection + FEN verification.
        let detected = try XCTUnwrap(ChessComPositionDetector.detect(raw))
        XCTAssertEqual(detected.origin, .history)
        XCTAssertTrue(detected.confidence.isExact)
        XCTAssertTrue(detected.validation.isValid)

        // 3-5. Validation, synchronisation and Stockfish start through AnalysisManager.
        let manager = makeManager(depth: 8, multiPV: 3)
        XCTAssertTrue(manager.usesStockfish, "Der Test muss die echte Stockfish-Engine verwenden")
        manager.ingest(detected, sequence: 1, session: "stockfish-session", allowAnalysis: true)

        XCTAssertEqual(manager.board.fen, detected.board.fen)
        XCTAssertEqual(manager.liveSource, .chessCom)
        XCTAssertEqual(manager.liveSnapshot?.fen, detected.board.fen)
        XCTAssertTrue(manager.liveValidation.isValid)
        XCTAssertTrue(manager.liveAnalysisAllowed)

        // 6-7. Multi-variant search and evaluation.
        let finished = await waitForFinalAnalysis(manager)
        XCTAssertTrue(finished, "Stockfish lieferte nicht rechtzeitig ein Ergebnis")
        XCTAssertGreaterThan(manager.depth, 0)
        XCTAssertGreaterThanOrEqual(manager.candidates.count, 3, "Bester Zug plus zwei weitere Varianten erwartet")
        for candidate in manager.candidates {
            XCTAssertTrue(manager.board.isLegal(candidate.move), "Illegale Engine-Variante: \(candidate.san)")
            XCTAssertFalse(candidate.pvUCI.isEmpty)
        }
        XCTAssertFalse(manager.candidates.first?.quality.localizedTitle.isEmpty ?? true)
        // No duplicate hand-off between detection and the analysis start.
        XCTAssertEqual(manager.syncStats.duplicates, 0)
        XCTAssertEqual(manager.syncStats.accepted, 1)
        manager.stop()
    }

    // MARK: - Rapid updates and stale results

    func testRapidUpdatesAnalyseOnlyTheFinalPositionWithStockfish() async throws {
        try XCTSkipUnless(StockfishBuild.isLinked, "Stockfish ist in diesem Build nicht eingebunden")

        let afterE4 = ChessComPositionDetector.replay(["e4"])
        let afterE4E5 = ChessComPositionDetector.replay(["e4", "e5"])
        let firstDetected = try XCTUnwrap(ChessComPositionDetector.detect(
            payload(moves: ["e4"],
                    placement: ChessComPositionDetector.placementString(afterE4.board),
                    side: "b",
                    boardID: "game-stockfish-2")))
        let secondDetected = try XCTUnwrap(ChessComPositionDetector.detect(
            payload(moves: ["e4", "e5"],
                    placement: ChessComPositionDetector.placementString(afterE4E5.board),
                    side: "w",
                    boardID: "game-stockfish-2")))

        let manager = makeManager(depth: 7, multiPV: 2)
        manager.ingest(firstDetected, sequence: 1, session: "stockfish-session", allowAnalysis: true)
        manager.ingest(secondDetected, sequence: 2, session: "stockfish-session", allowAnalysis: true)

        let finished = await waitForFinalAnalysis(manager)
        XCTAssertTrue(finished)
        XCTAssertEqual(manager.board.fen, afterE4E5.board.fen)
        XCTAssertEqual(manager.liveSnapshot?.ply, 2)
        XCTAssertFalse(manager.candidates.isEmpty)
        for candidate in manager.candidates {
            XCTAssertTrue(afterE4E5.board.isLegal(candidate.move),
                          "Veraltete Variante für die vorherige Stellung: \(candidate.san)")
        }
        manager.stop()
    }

    // MARK: - Protection of running human games

    func testRunningHumanGameNeverStartsStockfish() async throws {
        try XCTSkipUnless(StockfishBuild.isLinked, "Stockfish ist in diesem Build nicht eingebunden")

        let afterE4 = ChessComPositionDetector.replay(["e4"])
        let detected = try XCTUnwrap(ChessComPositionDetector.detect(
            payload(moves: ["e4"],
                    placement: ChessComPositionDetector.placementString(afterE4.board),
                    side: "b",
                    boardID: "game-stockfish-3")))
        let manager = makeManager(depth: 8, multiPV: 3)

        manager.ingest(detected,
                       sequence: 1,
                       session: "stockfish-session",
                       allowAnalysis: LiveAnalysisPolicy.allowsSuggestions(in: .onlineGame,
                                                                            engineEnabled: true,
                                                                            isGameOver: false))

        XCTAssertEqual(manager.board.fen, detected.board.fen)
        XCTAssertFalse(manager.liveAnalysisAllowed)
        XCTAssertEqual(manager.statusMessage, "Laufende Partie gegen einen Menschen – Engine gesperrt.")
        try? await Task.sleep(nanoseconds: 700_000_000)
        XCTAssertTrue(manager.candidates.isEmpty)
        XCTAssertFalse(manager.isAnalyzing)
        XCTAssertEqual(manager.syncStats.accepted, 1)
    }

    // MARK: - Direct engine MultiPV

    func testStockfishReportsBestMoveAndTwoFurtherVariants() async throws {
        try XCTSkipUnless(StockfishBuild.isLinked, "Stockfish ist in diesem Build nicht eingebunden")

        let engine = StockfishEngine.shared
        engine.setOption("MultiPV", value: "3")
        var finalUpdate: EngineUpdate?
        for await update in engine.analyze(fen: Board.startFEN,
                                           limits: EngineLimits.depth(8, multiPV: 3)) {
            finalUpdate = update
            if update.isFinal { break }
        }

        let update = try XCTUnwrap(finalUpdate)
        XCTAssertGreaterThan(update.depth, 0)
        XCTAssertGreaterThanOrEqual(update.lines.count, 3)
        XCTAssertEqual(update.lines.prefix(3).map { $0.rank }, [1, 2, 3])
        for line in update.lines.prefix(3) {
            XCTAssertFalse(line.pv.isEmpty)
            if let move = line.firstMove {
                XCTAssertTrue(Board().isLegal(move))
            }
        }
        if let best = update.bestMove {
            XCTAssertTrue(Board().isLegal(best))
        }
    }
}
