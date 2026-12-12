"""Gouda, after Roelant Roghman (1646), Rijksmuseum RP-T-1891-A-2417.
24 x 13 m hall, three bays, +X front, 40 m spire. Target < 8500 triangles.
Run with blender/run.sh blender/make_townhall.py ./path/townhall.blend
Then use update_assets.py for Y-up GLB. Existing sources require --force.
"""
import math
import sys
from pathlib import Path

import bpy

args = sys.argv[sys.argv.index('--') + 1:]
output = Path(args[0])
if output.exists() and '--force' not in args:
    raise FileExistsError(output)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
root = bpy.data.objects.new('townhall', None)
scene.collection.objects.link(root)
front, side, eave = 12, 6.5, 15
stone, trim, slate, glass, oak, gold = range(6)
palette = [('limestone', 'c5b59c'), ('tracery', 'e4d4b8'), ('slate', '414552'),
           ('glass', '394449'), ('oak', '593c2e'), ('gilt', 'd4a450')]
parts = {}


def solid(mat, bottom, top):
    vertices, faces = parts.setdefault(mat, ([], []))
    k, n = len(vertices), len(bottom)
    vertices.extend(bottom + top)
    faces.extend([list(reversed(range(k, k+n))), list(range(k+n, k+2*n))])
    for i in range(n):
        a, b = k+i, k+(i+1) % n
        faces.append((a, b, b+n, a+n))


def box(mat, x, y, z, length, width, height):
    def ring(h):
        return [(x+i*length/2, y+j*width/2, h) for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]]
    solid(mat, ring(z), ring(z+height))


def shaft(mat, x, y, z, r, h, tip=None):
    def ring(radius, level):
        return [(x+radius*math.cos(i*math.pi/4), y+radius*math.sin(i*math.pi/4), level)
                for i in range(8)]
    solid(mat, ring(r,z), ring(tip if tip else r,z+h))


# Local coordinates around each elevation, with depth measured outward.
def panel(mat, face, u, z, width, height, depth, arch=0, slope=0):
    r = width/2
    profile = [(-r,0),(r,0),(r,height-arch)]
    if arch:
        profile.extend([(r*.7,height-arch*.36),(0,height),(-r*.7,height-arch*.36)])
    profile.append((-r,height-arch))
    def layer(d):
        points = []
        for a,b in profile:
            x,y = [(d,u+a),(-u-a,d),(-d,-u-a),(u+a,-d)][face]
            points.append((x,y,z+b+slope*a))
        return points
    solid(mat, layer(depth-.09), layer(depth))


def window(face, u, z, w, h, d):
    arch = w*.46
    panel(trim, face,u,z,w+.32,h+.22,d+.08,arch+.12)
    panel(glass,face,u,z+.12,w,h-.08,d+.12,arch)
    panel(stone,face,u,z+.1,.11,h-.14,d+.16)
    panel(stone,face,u,z+h*.54,w,.12,d+.17)
    panel(trim,face,u,z-.08,w+.44,.18,d+.24)


box(stone,0,0,0,2*front,2*side,eave)
for z in (0, 3, 10.4, eave-.22):
    box(trim,0,0,z,24.38,13.38,.26)
solid(slate, *[[(x,-6.8,eave),(x,6.8,eave),(x,0,23)] for x in (-12,12)])
for face in (1,3):
    for u in range(-10,11,4):
        window(face,u,3.8,1.9,6.1,side)
        window(face,u,11,1.8,3.45,side)
        panel(glass,face,u,1.1,.75,.9,side+.05)
for face in (0,2):
    for u in (-3.65,0,3.65):
        if u:
            window(face,u,3.9,2.1,6,front)
        window(face,u,11,2,3.55,front)
    panel(trim,face,0,3.1 if not face else 0,3.27,6.42,12.13,2.1)
    panel(oak,face,0,3.1 if not face else 0,2.6,5.9,12.23,1.6)
    panel(stone,face,0,3.1 if not face else 0,.13,5.85,12.28)
    base = 18 if not face else 15
    for j in range(4):
        box(stone,11.86 if not face else -11.86,0,base+j*2, .8,12-2.6*j,2.1)
        box(trim,11.86 if not face else -11.86,0,base+1.9+j*2,1,12.2-2.6*j,.21)
        for sign in (-1,1):
            y = sign*(5.8-1.3*j)
            shaft(trim,12 if not face else -12,y,base+2+j*2,.24,1.65,.17)
            shaft(stone,12 if not face else -12,y,base+3.65+j*2,.31,.85,.035)
    for u in (-3.65,0,3.65):
        window(face,u,15.45,1.95,3.15,12.3)

# Raised front screen and paired hanging turrets.
box(stone,11.9,0,15,.8,13,4)
box(trim,11.9,0,18.92,1,13.3,.22)
for sign in (-1,1):
    box(trim,12.41,sign*1.83,10.5,.36,.28,9.3)
    y = sign*6.28
    shaft(stone,12,y,12,.18,2.4,.91)
    shaft(stone,12,y,14.4,.91,4.7)
    for z in (14.3,15.1,17,19):
        shaft(trim,12,y,z,1,.17)
    for z in (15.36,17.29):
        for i in range(8):
            a = (i+.5)*math.pi/4
            shaft(glass,12+.84*math.cos(a),y+.84*math.sin(a),z,.145,1.35)
    shaft(slate,12,y,19.17,1.16,.85,.83)
    shaft(slate,12,y,20.02,.83,5.18,.04)
    shaft(gold,12,y,25.2,.06,1.2)
    box(gold,12.29,y,26,.58,.06,.27)

# Belfry projects from the front gable, with a slender octagonal needle.
box(stone,11.45,0,19,3.3,3.6,9.5)
for z in (19.9,24,27.7,28.5):
    box(trim,11.45,0,z,3.68,3.98,.2)
for z,h in ((20.45,3.23),(24.4,3)):
    window(0,0,z,2.25,h,13.1)
    for face in (1,3):
        window(face, -11.45 if face == 1 else 11.45,z,1.8,h,1.8)
for x in (9.9,13):
    for y in (-1.68,1.68):
        shaft(trim,x,y,28.7,.21,1.98,.035)
shaft(slate,11.45,0,28.7,1.68,1.2,1.15)
shaft(slate,11.45,0,29.9,1.15,8.35,.055)
shaft(gold,11.45,0,38.25,.075,1.75)
shaft(gold,11.45,0,38.5,.21,.32)
box(gold,11.85,0,39.58,.84,.075,.32)

# Open 1603 landing with two descending flights, before the 1695 canopy.
box(stone,13.65,0,0,3.3,3.6,3.2)
panel(oak,0,0,0,1.35,2.4,15.35,.65)
box(trim,13.7,0,3.12,3.48,3.9,.18)
box(trim,15.15,0,4.27,.3,3.85,.21)
for i in range(-4,5):
    shaft(trim,15.15,i*.43,3.3,.095,.97)
for sign in (-1,1):
    for i in range(16):
        y = sign*(1.95+i*.3)
        box(stone,13.65,y,0,3.25,.30,3.2-i*.2)
        if i%2 == 0:
            shaft(trim,15.15,y,3.2-i*.2,.105,1.15)
    panel(trim,0,sign*4.2,2.67,4.8,.24,15.22,slope=-sign*2/3)
    box(stone,15.15,sign*6.55,0,.52,.52,1.6)
    shaft(trim,15.15,sign*6.55,1.6,.37,.45,.12)

for index,(name,color) in enumerate(palette):
    mesh = bpy.data.meshes.new(name)
    vertices, faces = parts[index]
    mesh.from_pydata(vertices,[],faces)
    mesh.update()
    obj = bpy.data.objects.new(name,mesh)
    scene.collection.objects.link(obj)
    obj.parent = root
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = [pow(c/255,2.2) for c in bytes.fromhex(color)] + [1]
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = mat.diffuse_color
    shader.inputs['Roughness'].default_value = .82
    mesh.materials.append(mat)
bpy.ops.wm.save_as_mainfile(filepath=str(output), compress=True)
