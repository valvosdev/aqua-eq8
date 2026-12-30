"""Draws the logo, app icons and zone pictures. Run it in the repository after changing a shape: python3 brand/build.py

It needs Google Chrome on a Mac. The zone pictures come from packages/client/src/theme/icons.json, which the web app draws itself.
"""
import json, os, struct, subprocess, tempfile, zlib

CHROME = os.environ.get("CHROME", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
GREEN, BLUE, TILE, DARK, PALE, PALE_BLUE = "#224f39", "#2188e0", "#f9f8f4", "#27563c", "#edefeb", "#4aa3f0"
LEAF = "M167 370C300 360 480 420 467 682C300 690 160 600 167 370Z"
VEIN = "M292 487C400 560 505 690 512 857"
DROP = "M512 165C512 165 597 270 597 332A85 85 0 0 1 427 332C427 270 512 165 512 165Z"
CROP = "130 141 764 740"  # the mark without its margins


def mark(line, drop, width=24):
    half = f'<path d="{LEAF}"/><path d="{VEIN}"/>'
    return (f'<g fill="none" stroke="{line}" stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round">{half}'
            f'<g transform="matrix(-1 0 0 1 1024 0)">{half}</g></g><path fill="{drop}" d="{DROP}"/>')


def svg(body, background=None, box="0 0 1024 1024", corner=0):
    back = f'<rect width="1024" height="1024" rx="{corner}" fill="{background}"/>' if background else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{box}">{back}{body}</svg>\n'


def scaled(body, k):
    return f'<g transform="translate({512 - 512 * k:g} {512 - 512 * k:g}) scale({k})">{body}</g>'


def is_empty(path):
    """Whether every pixel is the same."""
    with open(path, "rb") as f:
        data = f.read()
    at, packed = 8, b""
    while at < len(data):
        size, kind = struct.unpack(">I4s", data[at:at + 8])
        if kind == b"IDAT":
            packed += data[at + 8:at + 8 + size]
        at += size + 12
    return len(set(zlib.decompress(packed))) < 8


def png(drawing, width, height, out):
    # Headless windows have a smallest size. Small pictures are drawn in the middle of one, because sips cuts out the middle.
    window = max(width, 500), max(height, 500)
    with tempfile.TemporaryDirectory() as tmp:
        page = os.path.join(tmp, "page.html")
        with open(page, "w") as f:
            f.write(f"<style>*{{margin:0}}svg{{position:absolute;left:{(window[0] - width) // 2}px;top:{(window[1] - height) // 2}px;"
                    f"width:{width}px;height:{height}px}}</style>{drawing}")
        subprocess.run([CHROME, "--headless=new", f"--user-data-dir={tmp}/profile", "--hide-scrollbars", "--force-device-scale-factor=1",
                        "--default-background-color=00000000", f"--window-size={window[0]},{window[1]}",
                        f"--screenshot={os.path.abspath(out)}", f"file://{page}"], check=True, capture_output=True)
    if window != (width, height):
        subprocess.run(["sips", "-c", str(height), str(width), out], check=True, capture_output=True)
    if is_empty(out):
        raise SystemExit(f"{out} came out empty")


def main():
    os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
    light, dark, white = mark(GREEN, BLUE), mark(PALE, PALE_BLUE), mark("#ffffff", "#ffffff")
    sources = {"icon": svg(light, TILE), "icon-dark": svg(dark, DARK), "mark": svg(light, box=CROP), "mark-dark": svg(dark, box=CROP)}
    for name, drawing in sources.items():
        with open(f"brand/{name}.svg", "w") as f:
            f.write(drawing)
    with open("web/public/favicon.svg", "w") as f:
        f.write(svg(scaled(mark(GREEN, BLUE, 40), 1.15), TILE, corner=230))
    png(sources["icon"], 180, 180, "web/public/apple-touch-icon.png")

    assets = "mobile/assets"
    os.makedirs(f"{assets}/icons", exist_ok=True)
    png(sources["icon"], 1024, 1024, f"{assets}/icon.png")
    png(sources["icon-dark"], 1024, 1024, f"{assets}/icon-dark.png")
    png(svg(white, "#000000"), 1024, 1024, f"{assets}/icon-tinted.png")
    png(svg(scaled(light, .8)), 1024, 1024, f"{assets}/icon-android.png")  # Android cuts off the edges
    png(svg(scaled(white, .8)), 1024, 1024, f"{assets}/icon-android-mono.png")
    png(sources["mark"], 764, 740, f"{assets}/mark.png")
    png(sources["mark-dark"], 764, 740, f"{assets}/mark-dark.png")

    with open("packages/client/src/theme/icons.json") as f:
        icons = json.load(f)
    for kind, size, box in (("zones", 144, 48), ("states", 72, 24), ("controls", 72, 24), ("menu", 72, 24)):
        for name, paths in icons[kind].items():
            fill = "#000" if name == "water" else "none"
            lines = "".join(f'<path d="{d}"/>' for d in paths)
            png(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {box} {box}"><g fill="{fill}" stroke="#000" stroke-width="2" '
                f'stroke-linecap="round" stroke-linejoin="round">{lines}</g></svg>', size, size, f"{assets}/icons/{name}.png")


main()
