// Director Mode: the Mac app (2026-12-04).
// A small window that shows the editor (http://localhost:4849) with its own Dock icon.
// It starts the editor's server if it isn't running yet. Built by app/make-app.sh.
import Cocoa
import WebKit

let port = 4849
let editorURL = URL(string: "http://localhost:\(port)/")!

/// The editor folder (where editor/server.py lives), written into the app when it's built.
func editorFolder() -> String {
    if let p = Bundle.main.path(forResource: "editor-folder", ofType: "txt"),
       let s = try? String(contentsOfFile: p, encoding: .utf8) {
        return s.trimmingCharacters(in: .whitespacesAndNewlines)
    }
    return NSHomeDirectory() + "/Director Mode"
}

func serverIsUp() -> Bool {
    var req = URLRequest(url: editorURL.appendingPathComponent("api/ready"))
    req.timeoutInterval = 1
    let done = DispatchSemaphore(value: 0)
    var ok = false
    URLSession.shared.dataTask(with: req) { _, resp, _ in
        ok = (resp as? HTTPURLResponse) != nil
        done.signal()
    }.resume()
    _ = done.wait(timeout: .now() + 2)
    return ok
}

/// Start the server through a login shell, so it finds ffmpeg, claude and the rest the same way Terminal does.
func startServer() {
    let folder = editorFolder()
    let logs = NSHomeDirectory() + "/Library/Logs/director-mode.log"
    let p = Process()
    p.executableURL = URL(fileURLWithPath: "/bin/zsh")
    p.arguments = ["-lc", "cd \"$AVE_DIR\" && exec python3 editor/server.py >> \"$AVE_LOG\" 2>&1"]
    var env = ProcessInfo.processInfo.environment
    env["AVE_DIR"] = folder
    env["AVE_LOG"] = logs
    p.environment = env
    try? p.run()
}

class AppDelegate: NSObject, NSApplicationDelegate, WKUIDelegate, WKNavigationDelegate, WKScriptMessageHandler {
    var window: NSWindow!
    var web: WKWebView!

    func applicationDidFinishLaunching(_ n: Notification) {
        let cfg = WKWebViewConfiguration()
        cfg.preferences.setValue(true, forKey: "developerExtrasEnabled")
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.userContentController.add(self, name: "pickFolder")
        web = WKWebView(frame: .zero, configuration: cfg)
        web.uiDelegate = self
        web.navigationDelegate = self

        let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let size = NSSize(width: min(1600, screen.width * 0.92), height: min(1000, screen.height * 0.92))
        window = NSWindow(contentRect: NSRect(origin: .zero, size: size),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable],
                          backing: .buffered, defer: false)
        window.title = "Director Mode"
        window.minSize = NSSize(width: 1000, height: 640)
        window.backgroundColor = NSColor(red: 0.07, green: 0.07, blue: 0.09, alpha: 1)
        window.contentView = web
        window.setFrameAutosaveName("DirectorModeWindow")
        if !window.setFrameUsingName("DirectorModeWindow") { window.center() }
        window.makeKeyAndOrderFront(nil)
        buildMenu()

        web.loadHTMLString("""
        <body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#121317;color:#A3A6AD;font:15px -apple-system">Starting the editor…</body>
        """, baseURL: nil)

        // Always load the newest editor code, not a saved copy (your settings and tour stay).
        WKWebsiteDataStore.default().removeData(ofTypes: [WKWebsiteDataTypeDiskCache, WKWebsiteDataTypeMemoryCache],
                                                modifiedSince: .distantPast) {}
        DispatchQueue.global().async {
            if !serverIsUp() { startServer() }
            for _ in 0..<60 {
                if serverIsUp() { break }
                Thread.sleep(forTimeInterval: 0.5)
            }
            DispatchQueue.main.async {
                if serverIsUp() {
                    self.web.load(URLRequest(url: editorURL))
                } else {
                    self.web.loadHTMLString("""
                    <body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#121317;color:#F2F2F0;font:15px -apple-system;text-align:center;line-height:1.6">The editor didn't start.<br>Ask Claude to look at ~/Library/Logs/director-mode.log</body>
                    """, baseURL: nil)
                }
            }
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { true }

    // The editor's "Add your own videos, photos or music" button.
    func webView(_ w: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo,
                 completionHandler done: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = p.allowsMultipleSelection
        panel.canChooseDirectories = false
        panel.beginSheetModal(for: window) { r in done(r == .OK ? panel.urls : nil) }
    }

    // "Choose folder" in the getting-started steps: the Mac's folder picker, then the path goes back to the editor.
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard m.name == "pickFolder" else { return }
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.allowsMultipleSelection = false
        panel.prompt = "Choose"
        panel.message = "Choose the folder with your photos and videos"
        panel.beginSheetModal(for: window) { r in
            guard r == .OK, let u = panel.url,
                  let data = try? JSONSerialization.data(withJSONObject: [u.path]),
                  let arr = String(data: data, encoding: .utf8) else { return }
            self.web.evaluateJavaScript("window.folderPicked(\(arr)[0])")
        }
    }

    // The microphone, for Talk in Ask Claude (macOS asks the person once).
    func webView(_ w: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame f: WKFrameInfo,
                 type: WKMediaCaptureType, decisionHandler done: @escaping (WKPermissionDecision) -> Void) {
        done(origin.host == "localhost" || origin.host == "127.0.0.1" ? .grant : .deny)
    }

    // alert(), confirm() and prompt() from the editor.
    func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo,
                 completionHandler done: @escaping () -> Void) {
        let a = NSAlert(); a.messageText = m; a.addButton(withTitle: "OK")
        a.beginSheetModal(for: window) { _ in done() }
    }
    func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo,
                 completionHandler done: @escaping (Bool) -> Void) {
        let a = NSAlert(); a.messageText = m; a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
        a.beginSheetModal(for: window) { r in done(r == .alertFirstButtonReturn) }
    }
    func webView(_ w: WKWebView, runJavaScriptTextInputPanelWithPrompt m: String, defaultText t: String?,
                 initiatedByFrame f: WKFrameInfo, completionHandler done: @escaping (String?) -> Void) {
        let a = NSAlert(); a.messageText = m; a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 300, height: 24)); field.stringValue = t ?? ""
        a.accessoryView = field
        a.beginSheetModal(for: window) { r in done(r == .alertFirstButtonReturn ? field.stringValue : nil) }
    }

    // Links to other websites (and new windows) open in the normal web browser.
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction,
                 windowFeatures f: WKWindowFeatures) -> WKWebView? {
        if let u = a.request.url { NSWorkspace.shared.open(u) }
        return nil
    }
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction,
                 decisionHandler done: @escaping (WKNavigationActionPolicy) -> Void) {
        if let u = a.request.url, let host = u.host, host != "localhost", host != "127.0.0.1",
           a.navigationType == .linkActivated {
            NSWorkspace.shared.open(u); done(.cancel); return
        }
        done(.allow)
    }

    @objc func reload(_ s: Any?) { web.reloadFromOrigin() }

    func buildMenu() {
        let main = NSMenu()
        let appItem = NSMenuItem(); main.addItem(appItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "Hide Director Mode", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Quit Director Mode", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu

        // Edit menu, so copy, paste and select all work in text boxes.
        let editItem = NSMenuItem(); main.addItem(editItem)
        let edit = NSMenu(title: "Edit")
        edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = edit

        let viewItem = NSMenuItem(); main.addItem(viewItem)
        let view = NSMenu(title: "View")
        view.addItem(withTitle: "Reload", action: #selector(reload(_:)), keyEquivalent: "r")
        view.addItem(withTitle: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f").keyEquivalentModifierMask = [.command, .control]
        viewItem.submenu = view

        let winItem = NSMenuItem(); main.addItem(winItem)
        let win = NSMenu(title: "Window")
        win.addItem(withTitle: "Minimize", action: #selector(NSWindow.miniaturize(_:)), keyEquivalent: "m")
        win.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        winItem.submenu = win
        NSApp.mainMenu = main
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.activate(ignoringOtherApps: true)
app.run()
