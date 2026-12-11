import UIKit
import Capacitor

// The game's own bridge view controller (Main.storyboard): no home indicator while playing, and the
// first swipe from the screen edge only reveals it instead of leaving the app.
class TankyViewController: CAPBridgeViewController {
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .all }
}
