from PIL import Image
import numpy as np
import glob
import os


def metrics(p):
    img = np.asarray(Image.open(p).convert('L'), dtype=np.float64)
    gx = np.diff(img, axis=1)[:-1, :]
    gy = np.diff(img, axis=0)[:, :-1]
    grad = np.sqrt(gx ** 2 + gy ** 2)
    lap = np.abs(np.diff(img, n=2, axis=1)[1:-1, :] + np.diff(img, n=2, axis=0)[:, 1:-1])
    return dict(
        edge=round(float(grad.mean()), 2),
        edge99=round(float(np.percentile(grad, 99)), 0),
        lap=round(float(lap.mean()), 2),
        dark=round(float((img < 110).mean()), 4),
        mid=round(float(((img >= 110) & (img < 200)).mean()), 4),
    )


rows = []
for p in sorted(glob.glob('shots/blur2/*.png')):
    rows.append((os.path.basename(p).replace('.png', ''), metrics(p)))
print(f"{'variant':22s} {'edge':>6s} {'edge99':>7s} {'lap':>7s} {'dark':>7s} {'mid':>7s}")
for name, m in rows:
    print(f"{name:22s} {m['edge']:6.2f} {m['edge99']:7.0f} {m['lap']:7.2f} {m['dark']:7.4f} {m['mid']:7.4f}")
