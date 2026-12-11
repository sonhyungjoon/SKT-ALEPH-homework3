from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, PngImagePlugin

HERE = Path(__file__).resolve().parent
FIX = HERE / "fixtures"

def make_image(width, height, transparent=False):
    y, x = np.mgrid[:height, :width]
    rgba = np.stack([
        np.round(54 + 144 * x / width),
        np.round(60 + 165 * y / height),
        np.round(115 + 65 * np.sin(x / width * 4 + y / height * 7)),
        np.full_like(x, 255)
    ], axis=-1).astype("uint8")
    if transparent:
        rgba[::4, :, 3] = 57
        rgba[:, :width // 4, 3] = 0
        rgba[height // 2:, width // 2:, 3] = 125
    img = Image.fromarray(rgba)
    draw = ImageDraw.Draw(img)
    draw.rectangle((width // 4, height // 4, width // 4 + width // 12, height // 4 + height // 12), fill=(28,77,161,255))
    draw.ellipse((width * 5 // 8,height * 5 // 8,width * 7 // 8,height * 7 // 8), fill=(242,182,33,255))
    return img

def prepare():
    FIX.mkdir(exist_ok=True)
    meta = PngImagePlugin.PngInfo()
    meta.add_text("Location","QA-METADATA-REMOVE-ME")
    meta.add_text("Description", "Synthetic test pattern with no personal data")
    make_image(720,480).save(FIX / "edge-pattern.png", pnginfo=meta)
    make_image(211,997).convert("RGB").save(FIX / "portrait.jpg",quality=88)
    make_image(1300,163).convert("RGB").save(FIX / "panorama.jpg",quality=88)
    make_image(534,389,True).save(FIX / "transparent.png", pnginfo=meta)
    make_image(64,64).convert("P").save(FIX / "unsupported.gif")
    (FIX / "damaged.png").write_bytes(b"\x89PNG\r\n\x1a\n"+b"not an image")
    (FIX / "wrong-content.png").write_bytes((FIX / "unsupported.gif").read_bytes())
    png=(FIX / "edge-pattern.png").read_bytes()
    (FIX / "partial.png").write_bytes(png[:len(png)*2//3])
    (FIX / "malformed.json").write_text('{"version":1, "templates":[',encoding="utf-8")

if __name__=='__main__':
    prepare()
