#!/usr/bin/env python3
"""Generate one image with Nano Banana 2.1 through OpenRouter, and log its cost.

    python3 tools/images/gen_image.py --dir art/<folder> <name> <prompt.txt> [--aspect 21:9] [--size 1K] [--ref img.png]...

Writes <folder>/img/raw/<name>.png and appends a line to <folder>/img/cost-log.jsonl
(name, model, aspect, size, cost in USD, credit left). Refuses a name that exists: generated
images are never overwritten. Paths of the prompt and the references are taken as given (from
the current directory). The key is read from ~/.config/openrouter/key and never printed.
Standard library only. The skill .claude/skills/generate-images says how to use it well.
"""
import argparse, base64, json, pathlib, sys, time, urllib.error, urllib.request

MODEL = "google/gemini-nano-banana-2.1"
HERE = RAW = LOG = None  # set from --dir in main()
KEY = (pathlib.Path.home() / ".config/openrouter/key").read_text().strip()


def call(url, body=None):
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body else None,
                                 headers={"Authorization": f"Bearer {KEY}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        sys.exit(f"HTTP {e.code}: {e.read().decode()[:600]}")


def credit_left():
    return call("https://openrouter.ai/api/v1/key")["data"]["limit_remaining"]


def data_url(path):
    p = pathlib.Path(path)
    mime = "image/jpeg" if p.suffix.lower() in (".jpg", ".jpeg") else "image/png"
    return f"data:{mime};base64," + base64.b64encode(p.read_bytes()).decode()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", required=True, help="the art folder, e.g. art/brand-v2")
    ap.add_argument("name")
    ap.add_argument("prompt")
    ap.add_argument("--aspect", default="1:1")
    ap.add_argument("--size", default="1K")
    ap.add_argument("--ref", action="append", default=[])
    a = ap.parse_args()
    global HERE, RAW, LOG
    HERE = pathlib.Path(a.dir).resolve()
    RAW, LOG = HERE / "img" / "raw", HERE / "img" / "cost-log.jsonl"
    RAW.mkdir(parents=True, exist_ok=True)
    if (RAW / f"{a.name}.png").exists():
        sys.exit(f"{a.name}.png exists: generated images are never overwritten, pick a new name")
    prompt = pathlib.Path(a.prompt).read_text()
    content = [{"type": "text", "text": prompt}] + [{"type": "image_url", "image_url": {"url": data_url(r)}} for r in a.ref]
    before = credit_left()
    t0 = time.time()
    res = call("https://openrouter.ai/api/v1/chat/completions", {
        "model": MODEL,
        "messages": [{"role": "user", "content": content}],
        "modalities": ["image", "text"],
        "image_config": {"aspect_ratio": a.aspect, "image_size": a.size},
        "usage": {"include": True},
        "max_tokens": 4000,
    })
    msg = res["choices"][0]["message"]
    images = msg.get("images") or []
    if not images:
        print("no image returned:", (msg.get("content") or "")[:400], file=sys.stderr)
    out = []
    for i, im in enumerate(images):
        url = im["image_url"]["url"]
        b = base64.b64decode(url.split(",", 1)[1])
        p = RAW / (f"{a.name}.png" if i == 0 else f"{a.name}-{i}.png")
        p.write_bytes(b)
        out.append(str(p.relative_to(HERE)))
    time.sleep(2)
    after = credit_left()
    usage = res.get("usage") or {}
    line = {"name": a.name, "model": MODEL, "aspect": a.aspect, "size": a.size, "refs": len(a.ref),
            "cost": usage.get("cost"), "credit_delta": round(before - after, 5), "credit_left": after,
            "seconds": round(time.time() - t0, 1), "files": out}
    with LOG.open("a") as f:
        f.write(json.dumps(line) + "\n")
    print(json.dumps(line))


if __name__ == "__main__":
    main()
