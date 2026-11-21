#!/usr/bin/env python3
import os
import math
from PIL import Image, ImageDraw, ImageFont

OUTPUT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def draw_mao_symbol(draw, cx, cy, size, fill_color=(244, 63, 94), glow=False):
    """Draws a stylized, modern cinematic 'M' logo with play triangle accent"""
    s = size / 2.0
    
    # Left pillar
    draw.polygon([
        (cx - s * 0.75, cy + s * 0.7),
        (cx - s * 0.75, cy - s * 0.7),
        (cx - s * 0.45, cy - s * 0.7),
        (cx - s * 0.45, cy + s * 0.7),
    ], fill=fill_color)

    # Right pillar
    draw.polygon([
        (cx + s * 0.45, cy + s * 0.7),
        (cx + s * 0.45, cy - s * 0.7),
        (cx + s * 0.75, cy - s * 0.7),
        (cx + s * 0.75, cy + s * 0.7),
    ], fill=fill_color)

    # Center angled V converging into a play arrow
    draw.polygon([
        (cx - s * 0.45, cy - s * 0.7),
        (cx, cy + s * 0.1),
        (cx + s * 0.45, cy - s * 0.7),
        (cx + s * 0.2, cy - s * 0.7),
        (cx, cy - s * 0.25),
        (cx - s * 0.2, cy - s * 0.7),
    ], fill=fill_color)

    # Center vibrant accent play triangle
    draw.polygon([
        (cx - s * 0.22, cy + s * 0.15),
        (cx - s * 0.22, cy + s * 0.65),
        (cx + s * 0.25, cy + s * 0.40),
    ], fill=(255, 255, 255))

def create_icon(size, path):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Rounded background
    padding = size * 0.06
    draw.rounded_rectangle(
        [padding, padding, size - padding, size - padding],
        radius=size * 0.22,
        fill=(15, 15, 20, 255),
        outline=(50, 50, 65, 255),
        width=max(1, int(size * 0.02))
    )

    # Glow / accent ring
    draw_mao_symbol(draw, size / 2, size / 2, size * 0.65, fill_color=(239, 68, 68))
    img.save(path, "PNG")
    print(f"Generated: {path} ({size}x{size})")

def create_background(width, height, path, is_splash=False):
    img = Image.new("RGB", (width, height), (10, 10, 14))
    draw = ImageDraw.Draw(img)

    # Dark gradient effect
    for y in range(height):
        ratio = y / height
        r = int(10 + 12 * (1.0 - ratio) * 0.5)
        g = int(10 + 10 * ratio * 0.2)
        b = int(16 + 20 * (1.0 - ratio))
        draw.line([(0, y), (width, y)], fill=(r, g, b))

    # Subtle radial glow from center
    cx, cy = width // 2, height // 2
    for r in range(400, 0, -20):
        alpha = int((1.0 - (r / 400.0)) * 25)
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(244, 63, 94, alpha) if alpha > 0 else None)

    if is_splash:
        # Draw central prominent logo and typography
        logo_size = 240
        draw_mao_symbol(draw, cx, cy - 60, logo_size, fill_color=(244, 63, 94))
        
        # Draw "MAO" text if font available, or stylized geometric title
        draw.text((cx, cy + 120), "MAO", fill=(255, 255, 255), anchor="mm", font_size=54)
        draw.text((cx, cy + 170), "Personal Media Server", fill=(160, 160, 180), anchor="mm", font_size=24)

    img.save(path, "PNG")
    print(f"Generated: {path} ({width}x{height})")

def main():
    create_icon(80, os.path.join(OUTPUT_DIR, "icon.png"))
    create_icon(130, os.path.join(OUTPUT_DIR, "largeIcon.png"))
    create_background(1920, 1080, os.path.join(OUTPUT_DIR, "bgImage.png"), is_splash=False)
    create_background(1920, 1080, os.path.join(OUTPUT_DIR, "splashBackground.png"), is_splash=True)

if __name__ == "__main__":
    main()
