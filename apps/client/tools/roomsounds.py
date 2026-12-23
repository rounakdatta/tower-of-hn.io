# Builds src/assets/room.ogg: the few recordings the room plays (roomtone.ts makes the rest), one after another in one
# file, so they're one small request, once. All seven are public domain (CC0), from freesound.org:
#   a crowd  ShangusBurger freesound.org/s/764347   (thirty people talking in one room; no words to be made out)
#   laughs   mglennsound   freesound.org/s/678668  freesound.org/s/678669  freesound.org/s/678670
#   steps    monte32       freesound.org/s/405114      ftpalad  freesound.org/s/119914
#   a mug    squidge316    freesound.org/s/404922
# python3 tools/roomsounds.py <folder with those seven, any format libsndfile reads, named by id>   (numpy, scipy, soundfile)
# It prints where each sound is in the file: KIT in src/hallsound.ts.
import sys, glob, os
import numpy as np, soundfile as sf
from math import gcd
from scipy.signal import resample_poly, butter, sosfilt

RATE = 24000
def load(i):
    x, r = sf.read(glob.glob(os.path.join(sys.argv[1], i + '.*'))[0])
    x = x.mean(1) if x.ndim > 1 else x
    g = gcd(RATE, r)
    return resample_poly(x, RATE // g, r // g)
def cut(x, a, b, fade=0.012, level=None, peak=None):
    y = x[int(a * RATE):int(b * RATE)].copy()
    y = sosfilt(butter(2, 70, 'highpass', fs=RATE, output='sos'), y)
    n = int(fade * RATE); m = int(0.002 * RATE)
    y[:m] *= np.linspace(0, 1, m); y[-n:] *= np.linspace(1, 0, n) ** 2
    return y * (level / np.sqrt((y ** 2).mean()) if level else peak / np.abs(y).max())
steps1, steps2, mug = load('405114'), load('119914'), load('404922')
parts = [('laugh', cut(load('678668'), 0, 1.7, 0.2, level=0.07)), ('laugh', cut(load('678669'), 0, 2.65, 0.3, level=0.07)), ('laugh', cut(load('678670'), 0, 2.4, 0.3, level=0.07)),
         *[('step', cut(steps1, t - 0.012, t + 0.27, 0.08, peak=0.5)) for t in (0.07, 2.37, 3.495)], *[('step', cut(steps2, t - 0.012, t + 0.27, 0.08, peak=0.5)) for t in (1.74, 2.305)],
         ('mug', cut(mug, 0.328, 0.72, 0.12, peak=0.5))]
out, t, table = [np.zeros(int(0.05 * RATE))], 0.05, {}
for name, y in parts:
    table.setdefault(name, []).append([round(t, 3), round(len(y) / RATE, 3)])
    gap = np.zeros(int(0.12 * RATE)); out += [y, gap]; t += (len(y) + len(gap)) / RATE
# the crowd goes round and round: its end is faded into its own beginning, and a little of the loop lies on either side of
# it, so nothing of the silence next door gets into the turn (Opus works in frames, and smears a little)
LOOP, OVER, SIDE = 13.0, 1.5, 0.08
c = cut(load('764347'), 8.0, 8.0 + LOOP + OVER + 0.1, 0.01, level=0.07)
n, m, s = int(LOOP * RATE), int(OVER * RATE), int(SIDE * RATE)
k = np.arange(m) / m * np.pi / 2
ring = np.concatenate([c[:m] * np.sin(k) + c[n:n + m] * np.cos(k), c[m:n]])
out += [ring[-s:], ring, ring[:s]]; table['crowd'] = [[round(t + s / RATE, 3), LOOP]]
x = np.concatenate(out)
to = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'assets', 'room.ogg')
sf.write(to, x, RATE, format='OGG', subtype='OPUS', compression_level=0.95)
print(table, f'{len(x) / RATE:.2f} s', os.path.getsize(to), 'bytes', 'peak', round(float(np.abs(x).max()), 2))
