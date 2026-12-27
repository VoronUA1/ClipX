#!/usr/bin/env python3
"""Generate every raster ClipX icon from the SVG masters.

assets/icons/app/icon.svg  -> app icon PNGs, icon.png, clipx.ico and installer graphics
assets/icons/app/simple.svg -> monochrome system tray bitmaps and tray.ico
"""
from pathlib import Path
import shutil
import subprocess
import tempfile
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "packaging" / "windows"
ICON_SVG = ROOT / "assets" / "icons" / "app" / "icon.svg"
TRAY_SVG = ROOT / "assets" / "icons" / "app" / "simple.svg"
PNG_DIR = ROOT / "assets" / "icons" / "app" / "png"
TITLE_FONT = ROOT / "assets" / "fonts" / "inter" / "Inter-Bold.ttf"


def render_svg(svg_path: Path, width: int, height: int, out_png: Path) -> Image.Image:
    if shutil.which("rsvg-convert"):
        subprocess.run(
            ["rsvg-convert", "-w", str(width), "-h", str(height), "-o", str(out_png), str(svg_path)],
            check=True,
        )
    elif shutil.which("magick"):
        subprocess.run(
            ["magick", "-background", "none", str(svg_path), "-resize", f"{width}x{height}", str(out_png)],
            check=True,
        )
    else:
        raise RuntimeError("Neither rsvg-convert nor magick found to render SVG assets")
    return Image.open(out_png).convert("RGBA")


def render_tray(tmp: Path, size: int) -> Image.Image:
    """The glyph of simple.svg, cropped to its bounds so it stays legible when tiny."""
    master = render_svg(TRAY_SVG, 768, 768, tmp / "tray-master.png")
    glyph = master.crop(master.getchannel("A").getbbox())
    inner = size - 2 * max(1, round(size / 32))
    glyph.thumbnail((inner, inner), Image.LANCZOS)
    canvas = Image.new("RGBA", (size, size), (255, 255, 255, 0))
    canvas.alpha_composite(glyph, ((size - glyph.width) // 2, (size - glyph.height) // 2))
    # Keep it strictly monochrome: only the alpha channel carries the shape.
    white = Image.new("RGBA", canvas.size, (255, 255, 255, 0))
    white.putalpha(canvas.getchannel("A"))
    return white


def save_ico(path: Path, images: list[Image.Image]) -> None:
    images = sorted(images, key=lambda i: i.width, reverse=True)
    images[0].save(path, format="ICO", sizes=[i.size for i in images], append_images=images[1:])


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)

        # 1. App icon PNGs (Linux hicolor, window icon) and multi-resolution clipx.ico,
        # each size rendered from the vector master.
        PNG_DIR.mkdir(parents=True, exist_ok=True)
        app = {
            n: render_svg(ICON_SVG, n, n, tmp / f"app{n}.png")
            for n in (16, 24, 32, 48, 64, 128, 256, 512)
        }
        for n, image in app.items():
            image.save(PNG_DIR / f"{n}.png")
        app[512].save(ROOT / "icon.png")
        save_ico(OUT / "clipx.ico", [app[n] for n in (16, 24, 32, 48, 64, 128, 256)])

        # System tray: raw RGBA for StatusNotifier, ICO resource for Windows.
        tray = {n: render_tray(tmp, n) for n in (16, 20, 24, 32, 40, 48, 64)}
        (ROOT / "assets" / "tray.rgba").write_bytes(tray[32].tobytes())
        (ROOT / "assets" / "tray-64.rgba").write_bytes(tray[64].tobytes())
        save_ico(OUT / "tray.ico", [tray[n] for n in (16, 20, 24, 32, 40, 48)])

        # 2. Branded dark sidebar (164x314) using assets/icons/app/icon.svg
        w, h = 164, 314
        sidebar = Image.new("RGB", (w, h), (18, 20, 26))
        draw = ImageDraw.Draw(sidebar)
        # Subtle vertical gradient matching ClipX dark palette (#12141a -> #181c28)
        for y in range(h):
            t = y / max(1, h - 1)
            r = int(18 + 8 * t)
            g = int(20 + 10 * t)
            b = int(26 + 18 * t)
            draw.line([(0, y), (w, y)], fill=(r, g, b))
        # Subtle right accent border strip
        draw.rectangle([w - 2, 0, w - 1, h], fill=(53, 94, 206))
        # Accent bar at bottom
        draw.rectangle([20, h - 28, w - 20, h - 25], fill=(53, 94, 206))

        logo = render_svg(ICON_SVG, 88, 88, tmp / "logo.png")
        sidebar_rgba = sidebar.convert("RGBA")
        sidebar_rgba.alpha_composite(logo, ((w - logo.width) // 2, 42))
        ImageDraw.Draw(sidebar_rgba).text(
            (w // 2, 148),
            "ClipX",
            font=ImageFont.truetype(str(TITLE_FONT), 26),
            fill=(255, 255, 255, 255),
            anchor="ma",
        )
        sidebar_rgba.convert("RGB").save(OUT / "wizard-sidebar.bmp", format="BMP")

        # 3. Small wizard header icon (55x58) using assets/icons/app/icon.svg
        small_bg = Image.new("RGBA", (55, 58), (20, 22, 28, 255))
        small_icon = render_svg(ICON_SVG, 40, 40, tmp / "small.png")
        small_bg.alpha_composite(small_icon, ((55 - 40) // 2, (58 - 40) // 2))
        small_bg.convert("RGB").save(OUT / "wizard-small.bmp", format="BMP")

    print("Generated app PNGs, clipx.ico, tray bitmaps and installer graphics")


if __name__ == "__main__":
    main()
