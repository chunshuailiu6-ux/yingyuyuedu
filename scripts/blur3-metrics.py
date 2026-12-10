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
    return (
        round(float(grad.mean()), 2),
        round(float(np.percentile(grad, 99)), 0),
        round(float(lap.mean()), 2),
        round(float((img < 110).mean()), 4),
        round(float(((img >= 110) & (img < 200)).mean()), 4),
    )


print('%-32s %6s %5s %6s %7s %7s' % ('variant', 'edge', 'e99', 'lap', 'dark', 'mid'))
for p in sorted(glob.glob('shots/blur3/*.png')):
    name = os.path.basename(p)[:-4]
    vals = metrics(p)
    print('%-32s %6.2f %5.0f %6.2f %7.4f %7.4f' % ((name,) + vals))
