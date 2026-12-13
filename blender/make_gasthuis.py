"""Catharina Gasthuis, Gouda c.1650. Metres, Z up, GLB Y up, <12,000 triangles.
Run blender/run.sh blender/make_gasthuis.py blender/assets/gasthuis.blend
then blender/run.sh blender/update_assets.py gasthuis.

Hall-local origin at ward floor. The 1906 plan (about 5.5 px/m) locates
the other buildings relative to the hall. Omit later wings and frontage.
Chapel elevation inferred from Stellingwerff and Blaeu, not the later photo.
"""
import sys
from math import atan2, cos, sin, pi, tan, radians
from pathlib import Path

import bpy
import bmesh

args = sys.argv[sys.argv.index('--') + 1:]
path = Path(args[0])
if path.exists() and '--force' not in args:
    raise FileExistsError(path)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
root = bpy.data.objects.new('gasthuis', None)
scene.collection.objects.link(root)
brick, red, stone, trim, tile, slate, lead, glass, wood, oak, gilt = range(11)
palette = ('9b5740', '844735', 'c5a783', 'e2cca5', 'b24e32', '455161',
           '587574', '314150', '422f28', '765038', 'e1b054')
parts = {}


def section(name, x, y, angle=0):
    global group
    group = bpy.data.collections.new(name)
    scene.collection.children.link(group)
    group['position'] = (x, y, angle)


def solid(mat, bottom, top):
    vertices, faces = parts.setdefault((group, mat), ([], []))
    k, n = len(vertices), len(bottom)
    vertices.extend(bottom + top)
    faces.extend([list(range(k, k+n)), list(range(k+n, k+2*n))])
    for i in range(n):
        a, b = k+i, k+(i+1)%n
        faces.append((a, b, b+n, a+n))


def prism(mat, outline, z, height):
    solid(mat, *[[(x, y, level) for x, y in outline] for level in (z, z+height)])


def box(mat, x, y, z, w, d, h):
    prism(mat, [(x+i*w/2, y+j*d/2) for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]], z, h)


def profile(mat, points, y, depth):
    solid(mat, *[[(x, v, z) for x,z in points] for v in (y-depth/2, y+depth/2)])


def drum(mat, x, y, z, r, h, top=None):
    def ring(radius, level):
        return [(x+radius*cos(i*pi/4), y+radius*sin(i*pi/4), level) for i in range(8)]
    solid(mat, ring(r,z), ring(r if top is None else top,z+h))


def roof(x, width, length, eave, pitch, cut, mat):
    r = width/2
    rise = r*tan(radians(pitch))
    ridge = eave+rise
    for side in (-1, 1):
        y = side*length/2
        profile(brick, [(x-r,eave), (x+r,eave), (x+cut,ridge-cut*rise/r),
                        (x-cut,ridge-cut*rise/r)], y-side*.18, .36)
        face = [(x-cut,y,ridge-cut*rise/r), (x,y-side*cut,ridge), (x+cut,y,ridge-cut*rise/r)]
        solid(mat, face, [(a,b,c+.16) for a,b,c in face])
        a = x+side*r
        b = x+side*cut
        v = length/2
        face = [(a,-v,eave),(a,v,eave),(b,v,ridge-cut*rise/r),
                (x,v-cut,ridge),(x,-v+cut,ridge),(b,-v,ridge-cut*rise/r)]
        solid(mat, face, [(u,t,h+.17) for u,t,h in face])
    box(mat,x,0,ridge+.12,.22,length-2*cut+.1,.15)


class Facade:
    """Local horizontal and vertical coordinates on a wall facing out."""
    def __init__(self,x,y,a=0):
        self.x, self.y, self.c, self.s = x,y,cos(a),sin(a)

    def panel(self, mat, points, depth=.08, offset=0):
        solid(mat, *[[(self.x+self.c*u+self.s*v, self.y+self.s*u-self.c*v, z)
                      for u,z in points] for v in (offset-.025,offset+depth)])

    def rect(self,mat,u,z,w,h,depth=.08,offset=0):
        a,b = u-w/2,u+w/2
        self.panel(mat,[(a,z),(b,z),(b,z+h),(a,z+h)],depth,offset)

    def window(self,u,z,w=1,h=2):
        self.rect(stone,u,z-.09,w+.26,h+.25)
        self.rect(glass,u,z,w,h,.12)
        self.rect(trim,u,z,.085,h,.15)
        self.rect(trim,u,z+h*.61,w,.09,.16)
        self.rect(trim,u,z-.14,w+.34,.15,.21)
        for side in (-1,1):
            self.rect(oak,u+side*(w*.67),z,w*.28,h*.59,.1)

    def arch(self,u,z,w,h,door=False):
        def leaf(mat,r,base,peak,depth):
            spring = peak-r*1.35
            self.panel(mat, [(u-r,base),(u+r,base),(u+r,spring),
                             (u+.72*r,peak-r*.65),(u,peak),
                             (u-.72*r,peak-r*.65),(u-r,spring)],depth)
        leaf(stone,w/2+.18,z-.05,z+h+.29,.11)
        leaf(wood if door else glass,w/2,z,z+h,.155)
        if door:
            self.rect(oak,u,z,w-.19,h-w*.57,.19)
            self.rect(wood,u,z,.06,h-w*.57,.22)
            for side in (-1,1):
                for level in (.55,1.9):
                    self.rect(wood,u+side*w*.32,z+level,w*.29,.09,.24)
        else:
            self.rect(trim,u,z,.095,h-.04,.2)
            for t in (.32,.65):
                self.rect(lead,u,z+h*t,w,.07,.19)
            self.rect(trim,u,z-.16,w+.5,.18,.26)

    def pier(self,u,h):
        self.rect(red,u,0,.68,h,.42)
        for z in (.45,h*.6,h):
            self.rect(stone,u,z,.81,.21,.53)


W, L, H = 12.8, 17.8, 6
section('Grote Gasthuiszaal', 27, 6)
for side in (-1,1):
    box(brick,side*6.2,0,0,.4,17,H)
    box(brick,0,side*8.7,0,W,.4,H)
    roof(side*3.2,W/2,L,H,50,1.2,tile)
box(brick,0,0,0,.24,16.98,H)
box(oak,0,0,H,.32,L+.38,.25)
box(wood,0,0,H+.23,.2,L+.4,.05)
box(oak,0,0,H-.18,12,16.96,.18)
for y in (-7,-3.5,0,3.5,7):
    box(oak,0,y,H,.19,.22,.29)
    box(oak,0,y,H-.44,11.98,.24,.28)
    for s in (-1,1):
        profile(oak,[(s*.12,H-.15),(s*3.2,H+3.52),(s*3.2,H+3.78),(s*.12,H+.11)],y,.17)
for a in (0,pi):
    side = Facade(0,-8.9*cos(a),a)
    side.rect(stone,0,.24,W+.1,.36)
    for x in (-3.2,3.2):
        side.window(x,6.53,1.06,1.48)
        for dx in (-1.38,1.38):
            side.window(x+dx,1.44,1.18,3.2)
    end = Facade(6.4*cos(a),0,pi/2+a)
    end.rect(stone,0,.3,L,.29)
    end.rect(wood,0,5.71,L,.25,.19)
    for u in (-7,-3.5,0,3.5,7):
        if u == 0 and a:
            end.arch(0,0,1.9,3.7,True)
        else:
            end.window(u,1.36,1.32,3.4)

section('Kelder · tongewelven',27,6)
box(red,0,0,-3.2,.24,17,3.2)
box(stone,0,0,-.24,W,L,.24)
for sign in (-1,1):
    box(red,sign*6.2,0,-3.2,.4,16.99,3.19)
    box(red,0,sign*8.7,-3.2,W,.4,3.19)
    for i in range(16):
        profile(brick, [(sign*3.06+r*cos(j*pi/16),-3.2+r*sin(j*pi/16))
                        for j,r in ((i,2.94),(i+1,2.94),(i+1,3.08),(i,3.08))],0,16.98)

section('Gasthuiskapel · schip', -23, 2, .08)
box(brick,0,0,0,19,10,10)
front = Facade(-9.5,0,-pi/2)
front.rect(stone,0,.3,10.22,.38,.2)
front.rect(stone,0,4.62,9.5,.16,.17)
for sign in (-1,1):
    front.panel(trim, [(sign*5.22,10),(sign*5.53,10),(sign*.27,16.22),
                       (0,16.22)],.32,-.18)
    front.rect(stone,sign*4.68,10,.63,.61,.41)
    front.rect(trim,sign*4.68,10.58,.78,.19,.48)
front.arch(0,0,2.85,4.32,True)
for x in (-4.65,4.65):
    front.pier(x,9.85)
for x in (-1.49,1.49):
    front.arch(x,5.06,1.84,4.88)
for mat,r,d in ((trim,1.06,.48),(glass,.82,.52)):
    front.panel(mat,[(r*cos(i*pi/8),11.92+r*sin(i*pi/8)) for i in range(16)],d)
for i in range(4):
    u,v = cos(i*pi/4),sin(i*pi/4)
    front.panel(stone, [(x*u-y*v,11.92+x*v+y*u) for x,y in
                         [(-.81,-.05),(.81,-.05),(.81,.05),(-.81,.05)]],.54+i*.01)
for side in (-1,1):
    wall = Facade(0,-5*side,0 if side==1 else pi)
    wall.rect(stone,0,.31,19,.41,.13)
    wall.rect(trim,0,9.53,19,.28,.18)
    for i in range(5):
        u = (i-2)*3.76
        if side==-1 or i<3:
            wall.arch(u,2.52,1.75,6.25)
            wall.pier(u+1.86,8.85)
        if i in (0,2,4):
            wall.rect(lead,u,11.38,.96,1.12,-.89,-2.36)
            wall.rect(wood,u,11.5,.57,.72,-.83,-1.15)
            wall.panel(slate,[(u-.72,12.44),(u+.72,12.44),(u,13.13)],-.71,-2.93)
box(lead,-9.44,0,15.46,.11,.11,1.66)
box(gilt,-9.44,0,16.56,.14,.95,.1)
section('Kapdak', -23, 2, pi/2+.08)
roof(0,10.4,19.4,10,49,.16,slate)
section('Koor · gesloten 1648', -13.6, 2.45)
choir = [(0,-4.2),(5,-4.2),(9,-1.7),(9,1.7),(5,4.2),(0,4.2)]
prism(red,choir,0,9.5)
solid(slate, [(x,y,9.5) for x,y in choir],
      [(x,.04*y,14.4) for x,y in [(0,-1),(5,-1),(5.1,-.5),(5.1,.5),(5,1),(0,1)]])
for (x,y),(u,v) in zip(choir,choir[1:]):
    wall = Facade((x+u)/2,(y+v)/2,atan2(v-y,u-x))
    wall.arch(0,2.47,1.61,5.84)
    length = ((u-x)**2+(v-y)**2)**.5
    wall.pier(length/2-.23,8.64)
    wall.rect(stone,0,9.18,length,.24,.15)
section('Zuidtoren · hypothese', -19,-5.4)
box(red,0,0,0,4.8,5.6,11)
roof(0,5.15,5.95,11,52,2.4,slate)
for i in range(4):
    a = i*pi/2
    r = 2.4 if i%2 else 2.8
    wall = Facade(r*sin(a),-r*cos(a),a)
    wall.rect(trim,0,10.45,r*2,.24,.29)
    wall.rect(stone,0,6.64,r*2,.14,.15)
    for x in (-.81,.81):
        wall.arch(x,7.36,.74,2.18)
    if i==0:
        wall.arch(0,0,1.65,3.38,True)
section('Dakruiter · reconstructie', -24,2)
drum(lead,0,0,15,.95,3)
drum(lead,0,0,18,1.22,5,.06)
drum(wood,0,0,16.4,1,1.28)
for i in range(8):
    drum(stone,cos(i*pi/4),sin(i*pi/4),16.33,.105,1.53)
for z in (16.15,17.74):
    drum(lead,0,0,z,1.29,.29)
drum(gilt,0,0,22.94,.18,.32)
box(wood,0,0,23,.075,.075,1.38)
box(gilt,0,0,23.86,.98,.08,.08)

section('Binnenplaats · reconstructie',0,0)
for x,w in ((-10.4,12.4),(5.65,14.25)):
    box(red,x,-8.12,0,w,.44,2.66)
    box(tile,x,-8.12,2.66,w+.06,.57,.21)
box(brick,-16.42,-5.22,0,.4,5.9,2.63)
box(red,5.8,7.77,0,29.6,.4,2.38)
box(tile,5.8,7.77,2.38,29.7,.59,.22)
box(red,-8.92,7.1,0,.4,1.4,2.38)
box(tile,-8.92,7.1,2.38,.59,1.4,.22)
for x in (-8.92,-3,3,9,15):
    box(brick,x,7.77,0,.58,.67,2.62)
    box(stone,x,7.77,2.62,.68,.77,.17)
for x in (-4.23,-1.55):
    box(stone,x,-8.12,0,.54,.69,3.19)
    box(trim,x,-8.12,3.17,.73,.81,.23)
gate = Facade(-2.89,-8.12)
for i in range(12):
    gate.panel(stone,[(r*cos(j*pi/12),2.21+r*sin(j*pi/12))
                       for j,r in ((i,1.09),(i+1,1.09),(i+1,1.47),(i,1.47))],.32,-.27)
for x in (-14,-8,3,9):
    box(brick,x,-8.12,0,.55,.69,2.82)
    box(stone,x,-8.12,2.82,.64,.78,.18)

for i,(x,w,d,h,pitch) in enumerate([(16,6.6,10.8,4.6,51),(22.5,6.1,9.8,5.2,53),(28.3,5,8,4.8,60)]):
    section(('Westhuis','Middenhuis','Pesthuis 1542?')[i], x,-4-d/2)
    box(brick,0,0,0,w,d,h)
    roof(0,w+.26,d+.3,h,pitch,.18,tile)
    for a in (0,pi):
        facade = Facade(0,-d/2*cos(a),a)
        facade.rect(stone,0,.24,w,.21)
        facade.rect(trim,0,h-.23,w,.19,.16)
        facade.window(.15,h+.73,.88,1.36)
        facade.arch(-w*.26,0,1.04,2.94,True)
        for x in (0,w*.26):
            facade.window(x,1.09,.78,2.15)
    box(red,w*.23,d*.24,h+1,.78,.88,4)
    box(stone,w*.23,d*.24,h+4.76,.94,1.02,.24)
    box(wood,w*.23,d*.24,h+5,.53,.63,.03)
    if i!=1:
        wall = Facade((w/2 if i else -w/2),0,pi/2 if i else -pi/2)
        for u in (-2.6,0,2.6):
            wall.window(u,1.2,.86,1.86)

materials = []
for name, color in zip(('brick','old brick','stone','trim','tile','slate','lead','glass','wood','oak','gilt'), palette):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = [(c/255)**2.2 for c in bytes.fromhex(color)] + [1]
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = mat.diffuse_color
    shader.inputs['Roughness'].default_value = .83
    materials.append(mat)
for (collection, index), (verts, faces) in parts.items():
    name = collection.name + ' · ' + materials[index].name
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(materials[index])
    obj = bpy.data.objects.new(name,mesh)
    collection.objects.link(obj)
    obj.parent = root
    x,y,a = collection['position']
    obj.location = (x,y,0)
    obj.rotation_euler.z = a
bpy.ops.wm.save_as_mainfile(filepath=str(path),compress=True)
