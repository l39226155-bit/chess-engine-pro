//
//  LiveIntegrationUITests.swift
//  CHESS ENGINE PRO
//
//  GUI checks on the iOS simulator: the merged Chess.com + Stockfish screen,
//  the expandable analysis panel and the visible shared demo session banner.
//  Both flows run in one app launch to keep simulator UI tests fast.
//

import XCTest

final class LiveIntegrationUITests: XCTestCase {

    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    func testChessComPanelAndSharedDemoSession() {
        let app = XCUIApplication()
        app.launchArguments += ["-uiTesting"]
        app.launch()

        // Flow 1: Chess.com screen and expandable analysis panel.
        let chessComTab = app.buttons["Chess.com"].firstMatch
        XCTAssertTrue(chessComTab.waitForExistence(timeout: 15))
        chessComTab.tap()

        let expand = app.buttons["Analyse aufklappen"]
        XCTAssertTrue(expand.waitForExistence(timeout: 15), "Analysepanel fehlt auf dem Chess.com-Bildschirm")
        expand.tap()

        XCTAssertTrue(app.buttons["Analyse zuklappen"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["Varianten"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["Stellung"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Brett"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Neu"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Drehen"].waitForExistence(timeout: 5))

        // Flow 2: Shared demo session with visible engine banner.
        let homeTab = app.buttons["Home"].firstMatch
        XCTAssertTrue(homeTab.waitForExistence(timeout: 5))
        homeTab.tap()

        let demoButton = app.buttons["Demo-Sitzung (Pass-and-Play)"]
        XCTAssertTrue(demoButton.waitForExistence(timeout: 15))
        if !demoButton.isHittable {
            app.swipeUp()
        }
        demoButton.tap()

        XCTAssertTrue(app.staticTexts["Demo-Sitzung"].waitForExistence(timeout: 15))
        let banner = app.staticTexts["Zwei Spieler am selben Gerät · Engine für alle sichtbar"]
        XCTAssertTrue(banner.waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Beenden"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Analysebrett schließen"].waitForExistence(timeout: 5))
    }
}
