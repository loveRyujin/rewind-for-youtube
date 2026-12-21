# Draws icons/*.png: a YouTube crimson-red rounded square (#E62117) with a
# crisp white counter-clockwise rewind arrow arc around a centered play triangle.
# Pure Python stdlib, 4x supersampled.
import math, os, struct, zlib


def png(path, size, px):
    raw = b''.join(b'\0' + bytes(px[y * size * 4:(y + 1) * size * 4]) for y in range(size))

    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xFFFFFFFF)

    with open(path, 'wb') as f:
        f.write(
            b'\x89PNG\r\n\x1a\n'
            + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(raw, 9))
            + chunk(b'IEND', b'')
        )


def inside_bg(x, y, r=0.22):
    cx = min(max(x, r), 1 - r)
    cy = min(max(y, r), 1 - r)
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r


def tri(px, py, a, b, c):
    def s(p, q, r):
        return (p[0] - r[0]) * (q[1] - r[1]) - (q[0] - r[0]) * (p[1] - r[1])

    d1 = s((px, py), a, b)
    d2 = s((px, py), b, c)
    d3 = s((px, py), c, a)
    return not ((d1 < 0 or d2 < 0 or d3 < 0) and (d1 > 0 or d2 > 0 or d3 > 0))


C = (0.5, 0.51)
R = 0.285
W = 0.082
GAP = math.radians(52)  # opening of the arc, top-left
START = math.radians(-90) - GAP  # arc runs clockwise from top around to here


def fg(x, y):
    dx, dy = x - C[0], y - C[1]
    dist = math.hypot(dx, dy)
    ang = math.atan2(dy, dx)
    rel = (ang - math.radians(-90)) % (2 * math.pi)
    # Circular rewind arc with rounded end cap at the top
    if abs(dist - R) <= W / 2 and rel <= 2 * math.pi - GAP:
        return True
    cap_x, cap_y = C[0], C[1] - R
    if math.hypot(x - cap_x, y - cap_y) <= W / 2:
        return True

    # Counter-clockwise arrowhead at the top-left end of the arc
    ex = C[0] + R * math.cos(START)
    ey = C[1] + R * math.sin(START)
    tx, ty = -math.sin(START), math.cos(START)  # clockwise tangent
    nx, ny = math.cos(START), math.sin(START)  # outward normal
    h = 0.135
    a = (ex - tx * h * 0.95, ey - ty * h * 0.95)
    b = (ex + nx * h * 0.78, ey + ny * h * 0.78)
    c = (ex - nx * h * 0.78, ey - ny * h * 0.78)
    if tri(x, y, a, b, c):
        return True

    # Centered YouTube play triangle (optically shifted slightly right)
    pcx, pcy = C[0] + 0.015, C[1]
    pa = (pcx - 0.105, pcy - 0.13)
    pb = (pcx - 0.105, pcy + 0.13)
    pc = (pcx + 0.13, pcy)
    if tri(x, y, pa, pb, pc):
        return True

    return False


BG_RGB = (0xE6, 0x21, 0x17)  # YouTube crimson red


def main():
    os.makedirs('icons', exist_ok=True)
    for size in (16, 32, 48, 128):
        ss = 4
        px = []
        for y in range(size):
            for x in range(size):
                bg = 0
                f = 0
                for sy in range(ss):
                    for sx in range(ss):
                        u = (x + (sx + 0.5) / ss) / size
                        v = (y + (sy + 0.5) / ss) / size
                        if inside_bg(u, v):
                            bg += 1
                            if fg(u, v):
                                f += 1
                if bg == 0:
                    px += [0, 0, 0, 0]
                    continue
                alpha = bg / (ss * ss)
                k = f / bg
                # Slight subtle vertical depth on background
                shade = 1.0 - 0.08 * (y / max(1, size - 1))
                br = BG_RGB[0] * shade
                bg_c = BG_RGB[1] * shade
                bb = BG_RGB[2] * shade
                col = [
                    round(br + (255 - br) * k),
                    round(bg_c + (255 - bg_c) * k),
                    round(bb + (255 - bb) * k),
                ]
                px += col + [round(alpha * 255)]
        png(f'icons/{size}.png', size, px)
    print('Generated icons/16.png, 32.png, 48.png, 128.png')


if __name__ == '__main__':
    main()
