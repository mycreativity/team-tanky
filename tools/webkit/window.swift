// A WebKit window of our own, the engine of the iPhone app, that macOS does not slow down while the screen is locked (#417).
// Only for measuring; webkit/window.mjs builds and drives it.
//   window <url> <width> <height> <script>: loads the page with the script run before anything of the page's own. It reads
//   one JSON line {"id":n,"code":"..."} at a time from stdin and answers {"id":n,"v":...} or {"id":n,"e":"..."} on stdout;
//   what the page reports as an error comes as {"error":"..."}. It quits when stdin ends.
import Cocoa
import WebKit

final class Host: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKScriptMessageHandler {
  var window: NSWindow!, web: WKWebView!, activity: NSObjectProtocol!

  func say(_ o: [String: Any]) {
    guard let d = try? JSONSerialization.data(withJSONObject: o, options: [.fragmentsAllowed]) else { return }
    FileHandle.standardOutput.write(d)
    FileHandle.standardOutput.write("\n".data(using: .utf8)!)
  }

  func applicationDidFinishLaunching(_ n: Notification) {
    activity = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .latencyCritical], reason: "measuring a page")
    let a = CommandLine.arguments, width = Double(a[2])!, height = Double(a[3])!
    let conf = WKWebViewConfiguration()
    conf.websiteDataStore = .nonPersistent()
    conf.mediaTypesRequiringUserActionForPlayback = []
    // private preferences: without them a window that nobody sees is slowed down; a macOS without one says so
    for key in ["pageVisibilityBasedProcessSuppressionEnabled", "hiddenPageDOMTimerThrottlingEnabled", "hiddenPageDOMTimerThrottlingAutoIncreases"] {
      let setter = NSSelectorFromString("_set" + key.prefix(1).uppercased() + key.dropFirst() + ":")
      if conf.preferences.responds(to: setter) { conf.preferences.setValue(false, forKey: key) }
      else { FileHandle.standardError.write("webkit window: this macOS has no \(key), the page may run slowly\n".data(using: .utf8)!) }
    }
    let script = try! String(contentsOfFile: a[4], encoding: .utf8)
    conf.userContentController.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    conf.userContentController.add(self, name: "error")
    let frame = NSRect(x: 0, y: 0, width: width, height: height)
    window = NSWindow(contentRect: frame.offsetBy(dx: 60, dy: 60), styleMask: [.borderless], backing: .buffered, defer: false)
    web = WKWebView(frame: frame, configuration: conf)
    web.navigationDelegate = self
    window.contentView = web
    window.orderFrontRegardless()
    web.load(URLRequest(url: URL(string: a[1])!))
    Thread.detachNewThread { [self] in
      while let line = readLine() {
        guard let o = try? JSONSerialization.jsonObject(with: line.data(using: .utf8)!) as? [String: Any], let id = o["id"] as? Int, let code = o["code"] as? String else { continue }
        DispatchQueue.main.async {
          self.web.callAsyncJavaScript("const v = await (0, eval)(code); return v === undefined ? null : v;", arguments: ["code": code], in: nil, in: .page) { r in
            switch r {
            case .success(let v): self.say(["id": id, "v": v])
            case .failure(let e): self.say(["id": id, "e": String(describing: (e as NSError).userInfo["WKJavaScriptExceptionMessage"] ?? e.localizedDescription)])
            }
          }
        }
      }
      DispatchQueue.main.async { NSApp.terminate(nil) }
    }
  }

  func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { say(["error": String(describing: m.body)]) }
  func webView(_ w: WKWebView, didFinish n: WKNavigation!) { say(["loaded": true]) }
  func webView(_ w: WKWebView, didFail n: WKNavigation!, withError e: Error) { say(["failed": e.localizedDescription]) }
  func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { say(["failed": e.localizedDescription]) }
  func webViewWebContentProcessDidTerminate(_ w: WKWebView) { say(["failed": "the page's process died"]) }
}

let app = NSApplication.shared, host = Host()
app.setActivationPolicy(.accessory)
app.delegate = host
app.run()
