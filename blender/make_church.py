"""Sint-Janskerk c.1650, 123 x 49 m, west tower at -X. Budget 12,500 triangles.
Blaeu's 1650 map, Bendorp's De Groote of St. Jans Kerk, Denslagen's Gouda.
blender/run.sh blender/make_church.py ./path/church.blend [--force]
Export with update_assets.py church (GLB, Y up).
"""
import sys
from math import cos, sin, pi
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
brick, stone, trim, slate, glass, shade, copper, gold = range(8)
colors = ['985b45', 'c5ad89', 'dfcfae', '454e5a', '354553', '382c29', '476464', 'd8ab50']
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
    """Local elevation. Positive depth projects out of the wall."""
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

    def arch(self, mat, u, z, w, h, d):
        r, t = w/2, z+h
        self.prism(mat,[(u-r,z),(u+r,z),(u+r,t-r),(u+.72*r,t-.4*r),
                        (u,t),(u-.72*r,t-.4*r),(u-r,t-r)],d-.13,d)

    def window(self, u, z, w, h, bars=1):
        self.arch(trim,u,z,w+.52,h+.34,.09)
        self.arch(glass,u,z+.14,w,h-.04,.16)
        for i in range(1,bars+1):
            offset = i/(bars+1)-.5
            self.rect(stone,u+w*offset,z,.14,h-abs(offset)*w,.15,.23)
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


# Continuous high nave with a four-bay choir and transverse crossing.
main = Face(0,0,0)
main.rect(stone,0,0,13,24,-50,choir)
main.roof(slate,13.8,24,7,-50,choir)
for side in (-1,1):
    angle = side*pi/2
    end = Face(crossing,side*23,angle)
    end.rect(stone,0,0,16,24,-23,0)
    end.roof(slate,16.6,24,7,-23,.35)
    end.roof(stone,16.2,24,7,-.15,.52)
    end.window(0,3.8,8.6,21,5)
    for u in (-7.35,7.35):
        end.buttress(u,22)
    drum(trim,crossing,side*23.32,30.7,.34,1.9,.05)
    for i in range(11):
        nave = i < 7
        x = 3-(i+.5)*bay if nave else 19+(i-6.5)*6.5
        width = bay if nave else 6.5
        reach = 22 if i < 4 else 16.5
        wall = Face(x,side*reach,angle)
        mat = brick if 4 <= i < 7 else stone
        wall.rect(mat,0,0,width,14,6.4-reach,0)
        wall.roof(slate,width,14,5,6.36-reach,.22)
        wall.roof(trim,width,14,5,-.2,.36)
        wall.roof(mat,width-.65,14,4.52,.35,.43)
        wall.window(0,3.1,width*.59,11.8,2)
        wall.buttress(-width/2,12.7)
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
            face.roof(stone,w,h,rise,-.2,.31)
            face.window(0,3,5.1,12,2)
            face.buttress(-w/2,12.6)
        else:
            face.window(0,19.55,2.7,3.8)
drum(slate,choir,0,24,7.15,7,.13)

# Four masonry stages, recessed lancets, clock drum and open lantern.
tower = Face(west,0,0)
tower.rect(brick,0,0,12,32,-6,6)
tower.rect(stone,0,32,12,10,-6,6)
for z in (0,12,22,32,41.6,42.4):
    tower.rect(trim,0,z,12.65,.42,-6.32,6.32)
for i in range(4):
    a = i*pi/2
    wall = Face(west+6*cos(a),6*sin(a),a)
    for z in (13,23,33):
        if i == 0 and z < 32:
            continue
        for u in (-3.55,0,3.55):
            wall.arch(trim,u,z,2.94,8.26,.08)
            wall.arch(shade,u,z+.22,2.48,7.76,.15)
            wall.rect(stone,u,z+.2,.21,7.6,.14,.24)
    if i == 2:
        wall.arch(trim,0,0,6.4,10,.18)
        wall.arch(shade,0,0,5.2,8.9,.26)
        for u in (-5.35,5.35):
            wall.buttress(u,20)
    clock = Face(west+4.18*cos(a),4.18*sin(a),a)
    for m,r,d in [(gold,1.69,.13),(shade,1.49,.21)]:
        clock.prism(m,[(r*cos(j*pi/8),46.3+r*sin(j*pi/8)) for j in range(16)],0,d)
    clock.rect(gold,0,46.2,.13,1.25,.2,.29)
    clock.rect(gold,.4,46.2,.9,.13,.2,.29)

stairs = Face(west+3.9,-8.55,-pi/2)
stairs.rect(brick,0,0,3.3,26,-2.8,0)
stairs.rect(trim,0,25.8,3.55,.4,-2.9,.12)
stairs.roof(slate,3.65,26.2,2.4,-2.9,.15)
for z in (4,10,16,22):
    stairs.rect(shade,0,z,.46,1.8,-.1,.08)

for x in (west-5.7,west+5.7):
    for y in (-5.7,5.7):
        drum(trim,x,y,42.8,.57,1.8,.08)
drum(slate,west,0,42.8,5.5,1.3,4.5)
drum(copper,west,0,44.1,4.5,5)
drum(trim,west,0,49.1,4.8,.45)
for i in range(8):
    a = (i+.5)*pi/4
    drum(copper,west+3.68*cos(a),3.68*sin(a),49.55,.39,5.45)
drum(shade,west,0,50.7,1.48,2.6,.73)
drum(shade,west,0,53.27,.23,1.8)
drum(copper,west,0,55,4.55,.55)


def crown(x,z,scale):
    profile = [(0,4.3),(1.6,3.1),(2.9,1.53),(4.1,2.08),(5.5,1.82),(7.7,.22)]
    for (a,r),(b,t) in zip(profile,profile[1:]):
        drum(copper,x,0,z+a*scale,r*scale,(b-a)*scale,t*scale)
    drum(gold,x,0,z+7.7*scale,.105,2.95*scale)
    Face(x,0,0).rect(gold,0,z+9.4*scale,2.3*scale,.16,-.09,.09)


crown(west,55.55,1)
drum(copper,crossing,0,28.5,2.15,6.5,1.56)
crown(crossing,35,.55)

for index,name in enumerate(('brick','limestone','sandstone','slate','glass','shadow','copper','gilt')):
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
