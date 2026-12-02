"""Builds a level folder from its build script. Run headless from the repository root:

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python tools/blender/build_level.py -- <name>

It loads levels/<name>/build.py, which defines

    SIZE = (width, depth)        metres, whole metres (the shore grid has a 1 m cell)
    ORIGIN = (min_x, min_z)      optional, default (0, 0)
    SUN = (x, y, z)              optional, default level_lib.DEFAULT_SUN
    def build(level): ...        shapes the level through the level_lib API

creates the Level, runs build(level), level.erode(), level.fill_detail(), level.bake() and
level.export(levels/<name>/). The files are byte-identical on every run. Any error prints
its traceback and exits with status 1 (Blender itself would exit 0).
"""

import sys

sys.dont_write_bytecode = True  # no __pycache__ next to the level's build.py

import importlib.util  # noqa: E402
import os  # noqa: E402
import time  # noqa: E402  (only to report how long the build took)
import traceback  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))


def main(argv):
    args = argv[argv.index("--") + 1:] if "--" in argv else []
    if len(args) != 1:
        raise SystemExit("usage: Blender --background --factory-startup --python tools/blender/build_level.py -- <name>")
    name = args[0]
    folder = os.path.join(ROOT, "levels", name)
    script = os.path.join(folder, "build.py")
    if not os.path.isfile(script):
        raise FileNotFoundError(f"no build script {script}")

    if HERE not in sys.path:
        sys.path.insert(0, HERE)
    import level_lib

    spec = importlib.util.spec_from_file_location(f"level_build_{name}", script)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    if not hasattr(mod, "SIZE") or not callable(getattr(mod, "build", None)):
        raise AttributeError(f"{script} must define SIZE and build(level)")

    start = time.perf_counter()
    level = level_lib.Level(name, getattr(mod, "ORIGIN", (0, 0)), mod.SIZE, getattr(mod, "SUN", level_lib.DEFAULT_SUN))
    mod.build(level)
    level.erode()
    level.fill_detail()
    level.bake()
    written = level.export(folder)
    took = time.perf_counter() - start
    for path in written:
        print(f"  {os.path.relpath(path, ROOT)}  {os.path.getsize(path)} bytes")
    clear, cx, cz = level.bake_clear_max
    print(f"built level {name}: {len(level.props)} props, {len(level.decals)} decals, {took:.1f} s; "
          f"deepest sun shadow {clear:.1f} m at ({cx:.0f}, {cz:.0f}) (bake.png holds {255 * level_lib.BAKE_CLEAR_STEP:.1f} m)")


if __name__ == "__main__":
    try:
        main(sys.argv)
    except SystemExit:
        raise
    except BaseException:
        traceback.print_exc()
        sys.stdout.flush()
        sys.stderr.flush()
        sys.exit(1)
