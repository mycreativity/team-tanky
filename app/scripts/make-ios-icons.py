#!/usr/bin/env python3
"""App icon and launch image for the iOS app, from the game's icon.

  python3 app/scripts/make-ios-icons.py      (needs Pillow; run again when art/store/img/appicon-1.png changes)

iOS wants one 1024 px opaque square and rounds the corners itself: art/store/img/appicon-1.png, full bleed.
The launch image is the game's mark on dark steel (splash-badge.png) on the game's background colour, as on Android (make-icons.py).
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
CATALOG = ROOT / 'app/ios/App/App/Assets.xcassets'
SIZE = 1024
SPLASH_BG = '#101112'   # manifest.webmanifest background_color

icon = Image.open(ROOT / 'art/store/img/appicon-1.png').convert('RGB').resize((SIZE, SIZE), Image.LANCZOS)
icon.save(CATALOG / 'AppIcon.appiconset/AppIcon-512@2x.png')

badge = Image.open(ROOT / 'app/scripts/splash-badge.png').convert('RGBA')
for splash in sorted((CATALOG / 'Splash.imageset').glob('splash-*.png')):
    w, h = Image.open(splash).size
    out = Image.new('RGB', (w, h), SPLASH_BG)
    side = round(min(w, h) * 0.2)
    mark = badge.resize((side, side), Image.LANCZOS)
    out.paste(mark, ((w - side) // 2, (h - side) // 2), mark)
    out.save(splash)

print('app icon and launch images written under', CATALOG.relative_to(ROOT))
