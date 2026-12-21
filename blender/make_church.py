"""Sint-Janskerk c.1650, 123 x 49 m, west tower at -X. Budget 32,000 triangles.
Blaeu's 1650 map, Bendorp's De Groote of St. Jans Kerk, Denslagen's Gouda.
blender/run.sh blender/make_church.py ./path/church.blend [--force]
Export with update_assets.py church (GLB, Y up).
"""
import sys
from math import atan2, cos, sin, tan, pi
from pathlib import Path

import bpy

args = sys.argv[sys.argv.index('--') + 1:]
path = Path(args[0])
if path.exists() and '--force' not in args:
    raise FileExistsError(path)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
root = bpy.data.objects.new('church', None)
scene.collection.objects.link(root)
brick, stone, trim, slate, glass, shade, lead, gold, ashlar, bronze, red = range(11)
colors = ['985b45', 'c5ad89', 'dfcfae', '454e5a', '354553', '382c29', '7f878c', 'd8ab50',
          '7d7468', '7a6440', 'b23a2c']
parts = {}
west, crossing, choir = -55.5, 11, 45
bay = 8.6


def solid(mat, a, b):
    verts, faces = parts.setdefault(mat, ([], []))
    k, n = len(verts), len(a)
    verts.extend(a + b)
    faces.extend([list(reversed(range(k,k+n))), list(range(k+n,k+2*n))])
    for i in range(n):
        j, l = k+i, k+(i+1)%n
        faces.append((j,l,l+n,j+n))


def drum(mat, x, y, z, r, h, top=None):
    def ring(radius, level):
        return [(x+radius*cos(a*pi/8),y+radius*sin(a*pi/8),level) for a in range(1,16,2)]
    solid(mat, ring(r,z), ring(top if top else r,z+h))


class Face:
    """Local elevation. Positive depth projects out of the wall.
    Gable caps start where the roof ends so their slopes never share a plane,
    and windows stay below the wall top so the caps cannot hide their arches.
    """
    def __init__(self, x, y, angle):
        self.x, self.y = x, y
        self.c, self.s = cos(angle), sin(angle)

    def prism(self, mat, profile, back, front):
        def layer(d):
            return [(self.x+d*self.c-u*self.s,self.y+d*self.s+u*self.c,z) for u,z in profile]
        solid(mat, layer(back), layer(front))

    def pt(self, u, d, z):
        return (self.x+d*self.c-u*self.s,self.y+d*self.s+u*self.c,z)

    def slab(self, mat, section, left, right):
        """Extrude a (depth, height) section sideways along the wall."""
        turn = sum(a*q-p*b for (a,b),(p,q) in zip(section,section[1:]+section[:1]))
        if turn > 0:
            section = section[::-1]
        solid(mat,[self.pt(left,d,z) for d,z in section],[self.pt(right,d,z) for d,z in section])

    def rect(self, mat, u, z, w, h, back, front):
        a, b = u-w/2, u+w/2
        self.prism(mat, [(a,z),(b,z),(b,z+h),(a,z+h)],back,front)

    def roof(self, mat, w, z, rise, back, front):
        self.prism(mat,[(-w/2,z),(w/2,z),(0,z+rise)],back,front)

    @staticmethod
    def arch_top(x, w, t):
        """Height of an arch of width w and apex t at x from its centre."""
        r, x = w/2, min(abs(x), w/2)
        if x <= .72*r:
            return t-.4*x/.72
        return t-.4*r-.6*r*(x-.72*r)/(.28*r)

    def arch(self, mat, u, z, w, h, d):
        r, t = w/2, z+h
        self.prism(mat,[(u-r,z),(u+r,z),(u+r,t-r),(u+.72*r,t-.4*r),
                        (u,t),(u-.72*r,t-.4*r),(u-r,t-r)],d-.13,d)

    def window(self, u, z, w, h, bars=1):
        self.arch(trim,u,z,w+.52,h+.34,.09)
        self.arch(glass,u,z+.14,w,h-.04,.16)
        for i in range(1,bars+1):
            x = w*(i/(bars+1)-.5)
            # Run each bar up to the glass arch so it meets the curve.
            top = self.arch_top(x,w,z+h+.1)
            self.rect(stone,u+x,z,.14,top-z,.15,.23)
        self.rect(stone,u,z+h*.5,w,.15,.15,.24)
        if h > 10:
            for f in (.24,.73):
                self.rect(stone,u,z+h*f,w,.15,.15,.24)
        self.rect(trim,u,z-.15,w+.68,.26,-.1,.38)

    def buttress(self, u, h):
        self.rect(stone,u,0,.92,h,-.3,1)
        self.rect(trim,u,h-.28,1.08,.32,-.35,1.13)
        self.rect(stone,u,0,1.15,h*.44,-.32,1.43)
        self.rect(trim,u,h*.44,1.25,.25,-.36,1.5)


def square(x, y, r, z):
    return [(x-r,y-r,z),(x+r,y-r,z),(x+r,y+r,z),(x-r,y+r,z)]


def pinnacle(x, y, z, w, shaft, point):
    solid(trim,square(x,y,w/2,z),square(x,y,w/2,z+shaft))
    solid(trim,square(x,y,w/2+.06,z+shaft),square(x,y,.03,z+shaft+point))
    drum(trim,x,y,z+shaft+point-.06,.14,.28,.1)


def finial(x, y, z, angle, k=1):
    """Stone block on a gable apex carrying an iron cross in the gable plane."""
    solid(trim,square(x,y,.22*k,z-.15*k),square(x,y,.22*k,z+.5*k))
    drum(shade,x,y,z+.5*k,.05*k,1.3*k)
    Face(x,y,angle).rect(shade,0,z+1.35*k,.6*k,.07*k,-.035*k,.035*k)


def dormer(x, side):
    """Small slate dormer on the high roof with red and white hourglass shutters."""
    f = Face(x,side*3.4,side*pi/2)
    f.rect(slate,0,27.3,1.1,1.6,-2.4,0)
    f.rect(trim,0,27.3,1.16,1.55,-.02,.06)
    f.prism(red,[(-.38,28.75),(0,28.17),(.38,28.75)],.06,.1)
    f.prism(red,[(-.38,27.6),(.38,27.6),(0,28.13)],.06,.1)
    f.roof(slate,1.3,28.85,1,-2.4,.12)
    drum(lead,x,side*3,29.75,.06,.55,.01)


# Continuous high nave with a four-bay choir and transverse crossing.
main = Face(0,0,0)
main.rect(stone,0,0,13,24,-51,choir)
main.roof(slate,13.8,24,7,-51,choir)
Face(-51,0,pi).roof(stone,14,23.95,7.16,-.05,.12)
for side in (-1,1):
    angle = side*pi/2
    end = Face(crossing,side*23,angle)
    end.rect(stone,0,0,16,24,-23,0)
    end.roof(slate,16.6,24,7,-23,.35)
    end.roof(stone,16.2,24,7,.35,.52)
    end.window(0,3.2,8.6,20.1,5)
    for u in (-7.35,7.35):
        end.buttress(u,22)
        pinnacle(crossing-u*side,side*23.4,22.04,.7,2.3,2)
    finial(crossing,side*23.43,31,angle,1.6)
    for x in (-45.5,-37,-28.5,-20,-11.5,-3,25.5,32,38.5):
        dormer(x,side)
    for i in range(11):
        nave = i < 7
        # The last bay flanks the tower; on the south an annex takes its place.
        beside = i == 6
        if beside and side < 0:
            continue
        back = 4.8 if beside else 6.36
        x = 3-(i+.5)*bay if nave else 19+(i-6.5)*6.5
        width = bay if nave else 6.5
        reach = 22 if i < 4 else 16.5
        wall = Face(x,side*reach,angle)
        mat = brick if 4 <= i < 7 else stone
        wall.rect(mat,0,0,width,14,back+.04-reach,0)
        wall.roof(slate,width,14,5,back-reach,.22)
        wall.roof(trim,width,14,5,.22,.36)
        wall.roof(mat,width-.65,14,4.52,.35,.43)
        wall.window(0,2.4,width*.59,10.9,2)
        wall.buttress(-width/2,12.7)
        finial(x,side*(reach+.29),19,angle)
        if beside:
            wall.buttress(width/2,12.7)
        else:
            Face(x,side*6.5,angle).window(0,19.5,3.55,3.9)
Face(3-7*bay,11,pi).window(0,3,4.2,10)

# Five-sided eastern termination. Each facet has its own gabled chapel.
for i in range(-2,3):
    a = i*pi/5
    for radius,h,rise in [(16.5,14,5),(6.5,24,7)]:
        d = radius*cos(pi/10)
        w = radius*2*sin(pi/10)
        face = Face(choir+d*cos(a),d*sin(a),a)
        face.rect(stone,0,0,w,h,-d,0)
        if h == 14:
            face.roof(slate,w,h,rise,-d,.16)
            face.roof(stone,w,h,rise,.16,.31)
            face.window(0,2.4,5.1,10.9,2)
            face.buttress(-w/2,12.6)
            finial(choir+(d+.235)*cos(a),(d+.235)*sin(a),19,a)
        else:
            face.window(0,19.55,2.7,3.8)
drum(slate,choir,0,24,7.15,7,.13)

# West tower, after the engraving of the church from the north and photographs:
# brick stages with traceried blind arches, the 1599-1604 sandstone belfry, a
# balustrade and the lead-covered wooden lantern of about 1650. It stands
# between the aisles, 10 m wide and 67 m tall to the weathercock.
def box(mat, x0, x1, y0, y1, z0, z1):
    ring = [(x0,y0),(x1,y0),(x1,y1),(x0,y1)]
    solid(mat,[(x,y,z0) for x,y in ring],[(x,y,z1) for x,y in ring])


def lathe(mat, x, y, z, profile):
    """Turned eight-sided shape through (height, radius) steps, as one closed shell."""
    verts, faces = parts.setdefault(mat,([],[]))
    k, n = len(verts), 8*(len(profile)-1)
    for h,r in profile:
        verts.extend((x+r*cos(a*pi/8),y+r*sin(a*pi/8),z+h) for a in range(1,16,2))
    faces.extend([list(range(k+7,k-1,-1)),list(range(k+n,k+n+8))])
    for q in range(k,k+n,8):
        faces.extend((q+i,q+(i+1)%8,q+8+(i+1)%8,q+8+i) for i in range(8))


def octagon(x, ap):
    for k in range(8):
        a = k*pi/4
        yield Face(x+ap*cos(a),ap*sin(a),a), 2*ap*tan(pi/8)


def octagonal(mat, z, ap, h, top=None):
    """Tower-centred octagon sized by its flat sides, which face the compass points."""
    drum(mat,west,0,z,ap/cos(pi/8),h,(top or ap)/cos(pi/8))


def ogive(u, w, spring, rise, n=4):
    """Pointed arch from left springing over the apex to right springing."""
    r = (w*w/4+rise*rise)/w
    end = atan2(rise,w/2-r)
    left = [(r+r*cos(t)-w/2,spring+r*sin(t)) for t in (pi+(end-pi)*j/n for j in range(n+1))]
    return [(u+x,z) for x,z in left]+[(u-x,z) for x,z in left[-2::-1]]


def arcade(face, mat, z0, z1, edge, bays, depth):
    """Wall skin with real pointed openings, so the arches are truly recessed."""
    left = -edge
    for u,w,sill,spring,rise in bays:
        a, b = u-w/2, u+w/2
        face.rect(mat,(left+a)/2,z0,a-left,z1-z0,-depth,0)
        face.rect(mat,u,z0,w,sill-z0,-depth,0)
        face.prism(mat,ogive(u,w,spring,rise)+[(b,z1),(a,z1)],-depth,0)
        left = b
    face.rect(mat,(left+edge)/2,z0,edge-left,z1-z0,-depth,0)


def hood(face, mat, u, w, spring, rise, k, back, front):
    # The inner edge sits just inside the opening so it never shares its reveal.
    inner, outer = ogive(u,w-.08,spring,rise-.04), ogive(u,w+2*k,spring,rise+1.2*k)
    face.prism(mat,inner+outer[::-1],back,front)


def tracery(face, mat, u, w, sill, spring, rise, back, front):
    face.rect(mat,u,sill,.15,spring-sill+.1,back,front)
    for v in (u-w/4,u+w/4):
        face.prism(mat,ogive(v,w/2-.12,spring,.3*w-.06,3)+ogive(v,w/2+.1,spring,.3*w+.08,3)[::-1],back,front)
    r, c = .19*w, spring+.6*rise
    for j in range(8):
        p, q = j*pi/4, (j+1)*pi/4
        face.prism(mat,[(u+m*cos(t),c+m*sin(t)) for m,t in ((r-.13,p),(r,p),(r,q),(r-.13,q))],back,front)


def bell(x, y, z, r):
    lathe(bronze,x,y,z,[(0,r),(.35*r,.82*r),(1.1*r,.55*r),(1.35*r,.2*r)])


tower = Face(west,0,0)
tower.rect(brick,0,0,9.1,27.1,-4.55,4.55)
tower.rect(ashlar,0,27.1,9.1,9.1,-4.55,4.55)
for z,h,half in ((0,.6,5.2),(17,.3,5.15),(27,.35,5.22),(36.1,.25,5.15),(36.35,.3,5.4)):
    tower.rect(stone,0,z,2*half,h,-half,half)
for i in range(4):
    a = i*pi/2
    wall = Face(west+5*cos(a),5*sin(a),a)
    edge = 5 if i % 2 == 0 else 4.55
    if i == 2:
        lights = [(-3.3,1.6,4,11.6,1.4),(0,3,8.2,12.2,2.5),(3.3,1.6,4,11.6,1.4)]
        arcade(wall,brick,0,17,edge,lights,.45)
        wall.rect(glass,0,8,3.2,7,-.46,-.38)
        for bay_ in lights:
            hood(wall,stone,bay_[0],bay_[1],*bay_[3:],.2,-.1,.1)
            tracery(wall,stone,*bay_,-.34,-.18)
        # Portal below the west window.
        for mat,w,h,d in ((trim,3.6,6.6,.27),(shade,2.8,5.9,.34)):
            wall.prism(mat,[(-w/2,.3),(w/2,.3)]+ogive(0,w,h-.8*w,.8*w)[::-1],-.1,d)
    else:
        wall.rect(brick,0,0,2*edge,17,-.45,0)
    if i:
        bays = [(u,2.3,17.8,24.25,1.95) for u in (-3.05,0,3.05)]
        arcade(wall,brick,17,27.1,edge,bays,.45)
        for bay_ in bays:
            hood(wall,stone,bay_[0],bay_[1],*bay_[3:],.2,-.1,.1)
            tracery(wall,stone,*bay_,-.4,-.2)
    else:
        wall.rect(brick,0,17,2*edge,10.1,-.45,0)
    bays = [(u,2.05,27.95,33.2,1.75) for u in (-3.05,0,3.05)]
    arcade(wall,ashlar,27.1,36.2,edge,bays,.45)
    for bay_ in bays:
        hood(wall,stone,bay_[0],bay_[1],*bay_[3:],.17,-.1,.09)
        if bay_[0]:
            tracery(wall,stone,*bay_,-.4,-.2)
            wall.rect(shade,bay_[0]+.5,29.6,.16,1.7,-.5,-.41)
    # Sound opening with broad sloping boards.
    wall.rect(shade,0,27.8,2.2,7.3,-.5,-.41)
    for k in range(5):
        z = 28.3+1.12*k
        wall.slab(ashlar,[(-.43,z+.5),(-.43,z+.4),(.03,z-.1),(.03,z)],-1.02,1.02)
    # Iron wall anchors.
    for u in (-1.52,1.52,-4.5,4.5):
        wall.rect(shade,u,31.2,.09,1.4,-.05,.07)
        if i:
            wall.rect(shade,u,21,.09,1.4,-.05,.07)

# Light corner stones on the brick stages, alternately long and short.
for sx in (-1,1):
    for sy in (-1,1):
        for k in range(26):
            z = .75+k
            if (sx > 0 and z < 19) or 16.5 < z < 17.4 or z > 26.4:
                continue
            m, n = (1,.5) if k % 2 else (.5,1)
            x, y = west+sx*(5.05-m/2), sy*(5.05-n/2)
            box(stone,x-m/2,x+m/2,y-n/2,y+n/2,z,z+.5)

# Balustrade: turned balusters between piers, buds on the corners and balls
# on the middle piers.
for i in range(4):
    a = i*pi/2
    rail = Face(west+5.05*cos(a),5.05*sin(a),a)
    x, y, _ = rail.pt(0,0,0)
    solid(stone,square(x,y,.29,36.65),square(x,y,.29,38.52))
    solid(stone,square(x,y,.37,38.52),square(x,y,.37,38.66))
    lathe(ashlar,x,y,38.66,[(0,.13),(.14,.15),(.24,.33),(.5,.43),(.76,.33),(.92,.05)])
    x, y, _ = rail.pt(5.05,0,0)
    solid(stone,square(x,y,.38,36.65),square(x,y,.38,38.6))
    solid(stone,square(x,y,.47,38.6),square(x,y,.47,38.76))
    lathe(ashlar,x,y,38.76,[(0,.17),(.22,.17),(.4,.37),(.85,.42),(2.4,.03)])
    for side in (-1,1):
        rail.rect(stone,side*2.48,36.65,4.5,.22,-.17,.17)
        rail.rect(stone,side*2.48,38.2,4.5,.25,-.17,.17)
        for k in range(5):
            x, y, _ = rail.pt(side*(.94+.77*k),0,0)
            lathe(stone,x,y,36.87,[(0,.1),(.45,.23),(1.33,.09)])


def cornice(z, ap):
    """Cream wooden cornice on blocks, .7 m high, projecting .52 m."""
    octagonal(trim,z,ap+.08,.25,ap+.24)
    octagonal(trim,z+.25,ap+.2,.18)
    for face,side in octagon(west,ap+.2):
        for k in range(5):
            face.rect(trim,side*(k-2)/5,z+.25,.26,.18,-.1,.2)
    octagonal(trim,z+.43,ap+.52,.27)


# Octagonal slate clock stage. The viewer draws the dials (towerClocks.js)
# 3.75 m out at 41.85 m on the four main sides: keep them clear.
octagonal(slate,36.65,3.6,6.9)
octagonal(trim,36.65,3.72,.3)
for k,(face,side) in enumerate(octagon(west,3.6)):
    if k % 2 == 0:
        for mat,r,d in ((gold,1.46,.06),(shade,1.42,.11)):
            face.prism(mat,[(r*cos(j*pi/12),41.85+r*sin(j*pi/12)) for j in range(24)],-.05,d)
    else:
        face.rect(trim,0,39.9,1.05,1.15,-.05,.06)
        face.rect(shade,0,40,.85,.95,-.05,.1)
cornice(43.4,3.6)
octagonal(lead,44.1,4.05,.22,3.3)

# Bell stage: arched openings, two tiers of bells and the railed gallery.
for face,side in octagon(west,3.88):
    for z,h in ((44.1,.12),(44.4,.07),(45.05,.1)):
        face.rect(lead,0,z,side,h,-.05,.05)
    for k in range(6):
        face.rect(lead,side*(k-2.5)/6,44.2,.07,.87,-.03,.03)
half = .88
arc = [(half*cos(j*pi/6),47.15+half*sin(j*pi/6)) for j in range(6,-1,-1)]
for face,side in octagon(west,3.1):
    jamb = side/2-half
    for v in (-1,1):
        face.rect(lead,v*(half+jamb/2),44.2,jamb,4.2,-.35,0)
        face.rect(lead,v*(side/2-.12),44.2,.2,4.2,-.1,.09)
    face.rect(lead,0,44.2,2*half,.75,-.35,0)
    face.prism(lead,arc+[(half,48.4),(-half,48.4)],-.35,0)
octagonal(shade,44.2,.95,4.2)
for face,side in octagon(west,2.1):
    for z in (46.2,47.2):
        face.rect(shade,0,z,side+.1,.13,-.07,.07)
    bell(face.x,face.y,45.4,.55)
    bell(face.x,face.y,46.6,.4)
cornice(48.35,3.1)
for k in range(8):
    a, r = (k+.5)*pi/4, 3.4/cos(pi/8)
    lathe(lead,west+r*cos(a),r*sin(a),49.05,[(0,.12),(.4,.1),(.6,.21),(1.35,.015)])
lathe(lead,west,0,49.05,[(0,3.45),(.5,3.35),(1,2.92),(1.45,2.3),(1.75,1.85)])

# Open lantern of eight S-shaped ribs, as engraved.
drum(lead,west,0,50.8,1.95,.15)
ribs = [(1.6,0),(1.96,.5),(2.2,1.15),(2,1.85),(1.6,2.4),(1.46,2.8)]
for k in range(8):
    Face(west,0,(k+.5)*pi/4).slab(
        lead,[(d,50.9+z) for d,z in ribs]+[(d-.32,50.9+z) for d,z in ribs[::-1]],-.13,.13)
drum(shade,west,0,50.9,.12,2.8)
bell(west,0,51.7,.6)
drum(lead,west,0,53.65,1.6,.25)
drum(trim,west,0,53.9,1.76,.13)
lathe(lead,west,0,54.03,[(0,1.65),(.5,1.32),(1.45,1)])
drum(trim,west,0,55.48,1.16,.14)

# Pear-shaped bulb with four shuttered dormers, one above each dial.
lathe(lead,west,0,55.62,[(0,1),(.45,1.5),(1.1,1.9),(1.8,1.92),(2.5,1.55),
                         (3.1,1),(3.7,.56),(4.4,.31),(5.1,.2)])
for i in range(4):
    face = Face(west,0,i*pi/2)
    face.rect(lead,0,57.1,.66,1.05,1,1.98)
    face.rect(trim,0,57.14,.58,.95,1.8,2.03)
    face.prism(red,[(-.23,58.03),(0,57.63),(.23,58.03)],2,2.07)
    face.prism(red,[(-.23,57.2),(.23,57.2),(0,57.6)],2,2.07)
    face.roof(lead,.84,58.12,.42,1,2.16)
    x, y, _ = face.pt(0,1.85,0)
    lathe(lead,x,y,58.45,[(0,.05),(.25,.05),(.36,.11),(.55,.01)])
drum(lead,west,0,60.68,.46,.1)
lathe(gold,west,0,60.76,[(0,.14),(.13,.33),(.4,.43),(.67,.33),(.8,.12)])

# Wrought-iron cross with gilt tips and a gilt weathercock.
drum(shade,west,0,61.5,.06,4.9)
for a,z in ((0,64.4),(pi/2,64.36)):
    arm = Face(west,0,a)
    arm.rect(shade,0,z,2.6,.09,-.045,.045)
    for v in (-1,1):
        for w in (-1,1):
            line = [(v*.62,z),(v*.75,z),(0,z+w*.75),(0,z+w*.62)]
            arm.prism(shade,line if v*w > 0 else line[::-1],-.035,.035)
        x, y, _ = arm.pt(v*1.3,0,0)
        drum(gold,x,y,z-.06,.1,.21)
cock = [(0,0),(.12,0),(.12,.15),(.3,.25),(.48,.5),(.45,.72),(.6,.85),(.48,.92),(.5,1.08),
        (.36,1.02),(.3,.85),(.12,.62),(-.2,.62),(-.5,1.1),(-.62,.9),(-.45,.45),(-.2,.2),(0,.15)]
Face(west,0,pi/4).prism(gold,[(1.2*u,66.35+1.2*z) for u,z in cock],-.05,.05)

# Brick annex with a hipped slate roof against the tower's south side.
box(brick,-59.8,-48.5,-12,-4.8,0,17.5)
box(trim,-59.95,-48.35,-12.15,-4.8,17.2,17.55)
solid(slate,[(-60.1,-12.3,17.55),(-48.2,-12.3,17.55),(-48.2,-4.8,17.55),(-60.1,-4.8,17.55)],
      [(-57.6,-5.3,22.6),(-51,-5.3,22.6),(-51,-4.8,22.6),(-57.6,-4.8,22.6)])
annex = Face(-54.1,-12,-pi/2)
for u in (-4,-1.3,1.3,4):
    annex.rect(shade,u,14.6,.5,1,-.1,.05)
    annex.rect(shade,u,7.5,.5,1.5,-.1,.05)
annex.rect(trim,0,0,1.9,3,-.1,.08)
annex.rect(shade,0,0,1.4,2.7,-.1,.14)


def lantern(x, z, r, h, post):
    """Open octagonal stage: posts at radius r carrying round arches."""
    for k in range(8):
        a = (k+.5)*pi/4
        drum(lead,x+r*cos(a),r*sin(a),z,post,h)
    half, top = r*sin(pi/8), z+h
    spring = top-1.05*half
    arc = [(half*cos(j*pi/6),spring+.9*half*sin(j*pi/6)) for j in range(6,-1,-1)]
    for face,_ in octagon(x,r*cos(pi/8)):
        face.prism(lead,arc+[(half,top),(-half,top)],-.08,.08)


# Slender lead ridge turret over the crossing with a needle spire.
drum(lead,crossing,0,28.5,1.9,5,1.6)
drum(trim,crossing,0,33.5,1.85,.15)
lantern(crossing,33.65,1.45,2.6,.12)
bell(crossing,0,34,.5)
drum(lead,crossing,0,36.25,1.75,.3)
lathe(lead,crossing,0,36.55,[(0,1.7),(.5,1),(1,.45)])
drum(lead,crossing,0,37.55,.45,6,.03)
lathe(gold,crossing,0,43.3,[(0,.1),(.18,.25),(.38,.08)])
drum(shade,crossing,0,43.68,.04,1.6)
Face(crossing,0,0).rect(shade,0,44.6,1.2,.07,-.03,.03)

for index,name in enumerate(('brick','limestone','sandstone','slate','glass','shadow','lead','gilt',
                              'ashlar','bronze','vermilion')):
    mesh = bpy.data.meshes.new(name)
    vertices, faces = parts[index]
    mesh.from_pydata(vertices,[],faces)
    mesh.update()
    obj = bpy.data.objects.new(name,mesh)
    scene.collection.objects.link(obj)
    obj.parent = root
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = [(c/255)**2.2 for c in bytes.fromhex(colors[index])] + [1]
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = mat.diffuse_color
    shader.inputs['Roughness'].default_value = .8
    mesh.materials.append(mat)
bpy.ops.wm.save_as_mainfile(filepath=str(path),compress=True)
