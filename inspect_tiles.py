from PIL import Image
import os
img = Image.open('public/assets/roguelikeSheet_transparent.png').convert('RGBA')
print('size', img.size)
stride = 17
size = 16
cols = img.width // stride + 2
rows = img.height // stride + 2
print('grid', cols, rows)
# inspect a subset of likely positions and save a preview
coords = []
for r in range(rows):
    for c in range(cols):
        x = c * stride
        y = r * stride
        crop = img.crop((x, y, x + size, y + size))
        non_trans = sum(1 for p in crop.getdata() if p[3] > 0)
        if non_trans > 20:
            coords.append((c, r, non_trans))
print('nontransparent coords', coords[:200])
# Save a preview of the first 120 interesting coords
preview = Image.new('RGBA', (12 * size, 10 * size), (0,0,0,0))
for idx, (c, r, _) in enumerate(coords[:120]):
    x = (idx % 12) * size
    y = (idx // 12) * size
    crop = img.crop((c * stride, r * stride, c * stride + size, r * stride + size))
    preview.paste(crop, (x, y))
preview.save('tile_preview.png')
print('saved tile_preview.png')
