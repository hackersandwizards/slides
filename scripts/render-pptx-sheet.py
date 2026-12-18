import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageColor, ImageDraw


def slide_number_color(repo_root):
    try:
        color = subprocess.check_output(
            [
                "bun",
                "--no-install",
                "-e",
                'import { colors } from "@hackersandwizards/brand/tokens"; console.log(colors["--color-red"]);',
            ],
            cwd=repo_root,
            text=True,
            stderr=subprocess.DEVNULL,
        ).strip()
        return ImageColor.getrgb(color)
    except (OSError, subprocess.CalledProcessError, ValueError):
        return "red"


out = Path(sys.argv[1])
repo_root = Path(sys.argv[2]) if len(sys.argv) > 2 else Path.cwd()
pages = sorted(out.glob("p-*.png"))
if not pages:
    sys.exit(f"No p-*.png pages found in {out}")

number_color = slide_number_color(repo_root)
with Image.open(pages[0]) as first:
    width, height = first.size

for start in range(0, len(pages), 4):
    with Image.new("RGB", (width * 2 + 10, height * 2 + 10), "black") as sheet:
        draw = ImageDraw.Draw(sheet)
        for slot, path in enumerate(pages[start : start + 4]):
            x, y = (slot % 2) * (width + 10), (slot // 2) * (height + 10)
            with Image.open(path) as page:
                sheet.paste(page, (x, y))
            draw.text((x + 5, y + 5), str(start + slot + 1), fill=number_color)
        sheet.save(out / f"sheet-{start // 4 + 1:02d}.png")
