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
    h, w = img.shape
    return dict(
        size=f'{w}x{h}',
        edge_mean=round(float(grad.mean()), 3),
        edge_p99=round(float(np.percentile(grad, 99)), 1),
        lap_mean=round(float(lap.mean()), 3),
        dark_ratio=round(float((img < 110).mean()), 4),
        mid_ratio=round(float(((img >= 110) & (img < 200)).mean()), 4),
    )


for p in sorted(glob.glob('shots/blur/*.png')):
    print(os.path.basename(p), metrics(p))
