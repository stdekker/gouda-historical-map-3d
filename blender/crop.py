# Debug crop with a labelled pixel grid (labels = full-res px / 100):
#   -- src dst x0 y0 x1 y1 outW
import sys, os; sys.path.insert(0, os.path.dirname(__file__))
import numpy as np, imgutil
FONT = {'0':"111101101101111",'1':"010110010010111",'2':"111001111100111",'3':"111001111001111",
        '4':"101101111001001",'5':"111100111001111",'6':"111100111101111",'7':"111001010010010",
        '8':"111101111101111",'9':"111101111001111"}
def text(img, s, x, y, sc, col):
    for i,ch in enumerate(s):
        bits = FONT[ch]
        for k,bv in enumerate(bits):
            if bv == '1':
                r, c = divmod(k, 3)
                yy, xx = y + r*sc, x + (i*4 + c)*sc
                img[max(0,yy):yy+sc, max(0,xx):xx+sc] = col
a = sys.argv[sys.argv.index('--')+1:]
src, dst = a[0], a[1]; x0,y0,x1,y1,ow = map(int, a[2:7])
img = imgutil.load(src)[y0:y1, x0:x1].copy()
f = max(1, (x1-x0)//ow); sc = max(2, 3*f)
for g in range(0, 8000, 100):
    major = g % 500 == 0
    c = np.array([1,0,1.]) if major else np.array([0,0.2,1.])
    w = 2*f if major else f
    if x0 <= g < x1:
        img[:, g-x0:g-x0+w] = c
        for yy in range(0, y1-y0, 400): text(img, str(g//100), g-x0+2*f, yy+2*f, sc, np.array([0,0,0.]))
    if y0 <= g < y1:
        img[g-y0:g-y0+w, :] = c
        for xx in range(50, x1-x0, 400): text(img, str(g//100), xx, g-y0+2*f, sc, np.array([0.6,0,0.]))
imgutil.save(imgutil.downsample(img, f), dst, 'JPEG')
print("OK")
