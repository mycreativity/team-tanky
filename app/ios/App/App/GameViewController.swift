import UIKit
import Capacitor

// The game's own bridge view controller. SceneDelegate creates it as the window's root (the
// storyboard's class is the same, but the scene delegate does not load the storyboard). The home indicator is hidden by
// Capacitor itself: its CAPBridgeViewController extension (non-open, so it cannot be overridden
// here) returns the SystemBars plugin's hideHomeIndicator, which capacitor.config.json's
// SystemBars "hidden": true sets. Added here: the first swipe from a screen edge only reveals the
// indicator instead of leaving the app.
class TankyViewController: CAPBridgeViewController {
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .all }
}
