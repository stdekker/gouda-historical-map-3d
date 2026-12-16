"""Sint-Janskerk c.1650, 123 x 49 m, west tower at -X. Budget 24,000 triangles.
Blaeu's 1650 map, Bendorp's De Groote of St. Jans Kerk, Denslagen's Gouda.
blender/run.sh blender/make_church.py ./path/church.blend [--force]
Export with update_assets.py church (GLB, Y up).
"""
import sys
from math import cos, sin, tan, pi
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
          '867f75', '7a6440', 'b23a2c']
parts = {}
west, crossing, choir = -55.5, 11, 45
bay = 7.5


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
main.rect(stone,0,0,13,24,-50,choir)
main.roof(slate,13.8,24,7,-50,choir)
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
    for x in (-42,-34.5,-27,-19.5,-12,-4.5,25.5,32,38.5):
        dormer(x,side)
    for i in range(11):
        nave = i < 7
        x = 3-(i+.5)*bay if nave else 19+(i-6.5)*6.5
        width = bay if nave else 6.5
        reach = 22 if i < 4 else 16.5
        wall = Face(x,side*reach,angle)
        mat = brick if 4 <= i < 7 else stone
        wall.rect(mat,0,0,width,14,6.4-reach,0)
        wall.roof(slate,width,14,5,6.36-reach,.22)
        wall.roof(trim,width,14,5,.22,.36)
        wall.roof(mat,width-.65,14,4.52,.35,.43)
        wall.window(0,2.4,width*.59,10.9,2)
        wall.buttress(-width/2,12.7)
        finial(x,side*(reach+.29),19,angle)
        Face(x,side*6.5,angle).window(0,19.5,3.55,3.9)
    Face(-49.5,side*11.5,pi).window(0,3,4.2,10)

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

# Four masonry stages: blind brick lancets between piers, a grey stone belfry
# with louvred openings, an arched frieze and an openwork balustrade.
tower = Face(west,0,0)
tower.rect(brick,0,0,12,32,-6,6)
tower.rect(ashlar,0,32,12,10.4,-6,6)
for z in (0,12,22,32,41.6,42.4):
    tower.rect(trim,0,z,12.65,.42,-6.32,6.32)
stages = [(13,8.26,brick,12.42,22),(23,8.26,brick,22.42,32),(32.7,6.9,ashlar,32.42,39.95)]
for i in range(4):
    a = i*pi/2
    wall = Face(west+6*cos(a),6*sin(a),a)
    for z,h,mat,base,top in stages:
        if i == 0 and z < 32:
            continue
        for u in (-1.775,1.775):
            wall.rect(mat,u,base,.45,top-base,-.1,.3)
        for u in (-3.55,0,3.55):
            wall.arch(trim,u,z,2.94,h,.08)
            spring = z+h-1.02
            if mat == ashlar and u == 0:
                wall.arch(shade,u,z+.22,2.48,h-.5,.15)
                slat = z+.6
                while slat < spring:
                    wall.rect(lead,u,slat,2.3,.13,.16,.3)
                    slat += .48
            else:
                wall.arch(mat,u,z+.22,2.48,h-.5,.15)
                wall.rect(trim,u,z+.2,.21,h-.5,.14,.24)
                wall.rect(trim,u,spring,2.48,.14,.14,.24)
    for k in range(10):
        wall.arch(trim,-5.4+1.2*k,40,.95,1.35,.12)
        wall.arch(shade,-5.4+1.2*k,40.12,.7,1.1,.19)
    if i == 2:
        wall.arch(trim,0,0,6.4,10,.18)
        wall.arch(shade,0,0,5.2,8.9,.26)
        for u in (-5.35,5.35):
            wall.buttress(u,20)
    # The viewer draws live dials 4.49 m out at 46.3 m: keep that band clear.
    clock = Face(west+4.18*cos(a),4.18*sin(a),a)
    for m,r,d in [(gold,1.69,.13),(shade,1.49,.21)]:
        clock.prism(m,[(r*cos(j*pi/8),46.3+r*sin(j*pi/8)) for j in range(16)],0,d)
    clock.rect(gold,0,46.2,.13,1.25,.2,.29)
    clock.rect(gold,.4,46.2,.9,.13,.2,.29)
    # Side rails stop at the end rails' inner faces so no two faces coincide.
    rail = Face(west+6.1*cos(a),6.1*sin(a),a)
    n = 12.5 if i % 2 == 0 else 11.9
    rail.rect(trim,0,42.82,n,.2,-.15,.15)
    rail.rect(trim,0,43.85,n,.24,-.15,.15)
    for k in range(21):
        rail.rect(trim,-5.9+k*.59,43.02,.15,.83,-.08,.08)
    for k in range(20):
        m = -5.9+(k+.5)*.59
        rail.prism(trim,[(m,43.2),(m+.2,43.43),(m,43.66),(m-.2,43.43)],-.06,.06)

stairs = Face(west+3.9,-8.55,-pi/2)
stairs.rect(brick,0,0,3.3,26,-2.8,0)
stairs.rect(trim,0,25.8,3.55,.4,-2.9,.12)
stairs.roof(slate,3.65,26.2,2.4,-2.9,.15)
for z in (4,10,16,22):
    stairs.rect(shade,0,z,.46,1.8,-.1,.08)


def octagon(x, ap):
    for k in range(8):
        a = k*pi/4
        yield Face(x+ap*cos(a),ap*sin(a),a), 2*ap*tan(pi/8)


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


def railing(x, z, ap, h):
    for face,side in octagon(x,ap):
        face.rect(lead,0,z+h-.1,side,.1,-.05,.05)
        for u in (-side/4,0,side/4):
            face.rect(lead,u,z,.07,h-.1,-.035,.035)


def bell(x, y, z, r):
    drum(bronze,x,y,z,r,.35*r,.82*r)
    drum(bronze,x,y,z+.35*r,.82*r,.75*r,.55*r)
    drum(bronze,x,y,z+1.1*r,.55*r,.25*r,.2*r)


def stack(x, z, profile, mat):
    for (a,r),(b,t) in zip(profile,profile[1:]):
        drum(mat,x,0,z+a,r,b-a,t)


for x in (west-6.1,west+6.1):
    for y in (-6.1,6.1):
        pinnacle(x,y,42.82,.7,2,1.9)

# Square slate clock stage set back behind the balustrade.
tower.rect(slate,0,42.82,8.32,6.28,-4.16,4.16)
tower.rect(trim,0,42.82,8.7,.5,-4.35,4.35)
tower.rect(trim,0,49.1,8.9,.35,-4.45,4.45)

# Lead bell lantern with a railed gallery, then a smaller lantern and bulb.
drum(lead,west,0,49.45,4.2,.25)
railing(west,49.7,3.78,.8)
lantern(west,49.7,3.35,5.3,.3)
bell(west,0,51,1.15)
for y in (-2.3,2.3):
    bell(west,y,51.6,.55)
tower.rect(shade,0,52.6,6,.3,-.15,.15)
drum(lead,west,0,55,4.15,.55)
drum(trim,west,0,55.43,4.3,.17)
for k in range(8):
    a = (k+.5)*pi/4
    drum(lead,west+3.95*cos(a),3.95*sin(a),55.6,.13,.75,.02)
stack(west,55.6,[(0,3.8),(.4,2.9),(1.15,2.3)],lead)
drum(lead,west,0,56.75,2.45,.2)
railing(west,56.95,2.2,.55)
lantern(west,56.95,1.95,2.75,.16)
bell(west,0,57.4,.75)
tower.rect(shade,0,58.5,3.4,.2,-.1,.1)
drum(lead,west,0,59.7,2.4,.35)
drum(trim,west,0,59.95,2.55,.18)
stack(west,60.13,[(0,1.35),(.55,1.9),(1.25,1.72),(1.95,.85),(2.45,.33),(2.85,.3)],lead)
drum(lead,west,0,62.98,.33,2.1,.04)
stack(west,64.95,[(0,.14),(.22,.36),(.5,.12)],gold)

# Iron cross with gilt tips and a gilt weathercock, about 70 m up.
drum(shade,west,0,65.45,.06,3)
for a,z in ((0,67),(pi/2,66.95)):
    Face(west,0,a).rect(shade,0,z,2.4,.09,-.045,.045)
    for d in (-1.2,1.2):
        drum(gold,west-d*sin(a),d*cos(a),z-.06,.1,.21)
cock = [(0,0),(.12,0),(.12,.15),(.3,.25),(.48,.5),(.45,.72),(.6,.85),(.48,.92),(.5,1.08),
        (.36,1.02),(.3,.85),(.12,.62),(-.2,.62),(-.5,1.1),(-.62,.9),(-.45,.45),(-.2,.2),(0,.15)]
Face(west,0,pi/4).prism(gold,[(1.1*u,68.45+1.1*z) for u,z in cock],-.04,.04)

# Slender lead ridge turret over the crossing with a needle spire.
drum(lead,crossing,0,28.5,1.9,5,1.6)
drum(trim,crossing,0,33.5,1.85,.15)
lantern(crossing,33.65,1.45,2.6,.12)
bell(crossing,0,34,.5)
drum(lead,crossing,0,36.25,1.75,.3)
stack(crossing,36.55,[(0,1.7),(.5,1),(1,.45)],lead)
drum(lead,crossing,0,37.55,.45,6,.03)
stack(crossing,43.3,[(0,.1),(.18,.25),(.38,.08)],gold)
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
