"""Clay figure of Wei-Hua Hou (侯威華) and his scooter, built in Blender and exported as public/models/wei-hua-hou.glb.

Run (Blender 4.5, no UI):
    blender -b -P scripts/blender/wei-hua-hou.py -- public/models/wei-hua-hou.glb [preview.png]

Same units as the site's gumdrop (src/components/three/figure.tsx): body ellipsoid centred 1.05 up, radii 1 / 1.15 / 0.92.
Blender is Z-up and the figure faces -Y; the glTF exporter turns that into three.js Y-up facing +Z.
Named nodes the page animates: rider, armL, armR, footL, footR, scooter, steer, wheelF, wheelR.
The scooter is a generic sporty one (white, black, a red pinstripe), no maker's marks.
"""
import math
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else 'wei-hua-hou.glb'
PREVIEW = argv[1] if len(argv) > 1 else None

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

BODY_Z, RX, RY, RZ = 1.05, 1.0, 0.92, 1.15
C = dict(skin='#f1c9a5', hair='#1b1c21', navy='#25365c', lapel='#1c2a4a', tee='#f5f6f8', eye='#1d2026', blush='#f2a99c',
         lip='#c9786c', shoe='#eef0f3', sole='#9aa3ae', white='#f3f4f6', black='#24272d', grey='#4a505a', silver='#c3c8cf',
         red='#e0483e', glass='#2c3440', lamp='#dfe9f5')


def hexrgb(h):
    h = h.lstrip('#')
    lin = lambda v: (v / 255) / 12.92 if v / 255 <= 0.04045 else ((v / 255 + 0.055) / 1.055) ** 2.4
    return tuple(lin(int(h[i:i + 2], 16)) for i in (0, 2, 4)) + (1.0,)


MATS = {}


def mat(key, rough=0.85, metal=0.0):
    k = (key, rough, metal)
    if k in MATS:
        return MATS[k]
    m = bpy.data.materials.new(f'{key}')
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = hexrgb(C[key])
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    MATS[k] = m
    return m


def finish(o, m, parent=None, smooth=True):
    o.data.materials.clear()
    o.data.materials.append(m)
    if smooth:
        for p in o.data.polygons:
            p.use_smooth = True
    if parent:
        mw = o.matrix_world.copy()
        o.parent = parent
        o.matrix_world = mw
    return o


def empty(name, loc, parent=None):
    e = bpy.data.objects.new(name, None)
    scene.collection.objects.link(e)
    e.location = loc
    if parent:
        e.parent = parent
        e.location = Vector(loc) - parent.matrix_world.translation
    bpy.context.view_layer.update()
    return e


def sphere(name, loc, scale, m, parent=None, seg=(28, 16)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg[0], ring_count=seg[1], radius=1, location=loc)
    o = bpy.context.object
    o.name = name
    o.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(o, m, parent)


def rbox(name, size, loc, m, parent=None, bevel=0.08, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    mod = o.modifiers.new('b', 'BEVEL')
    mod.width = min(bevel, min(size) / 2 - 1e-3)
    mod.segments = 4
    mod.limit_method = 'NONE'
    bpy.ops.object.modifier_apply(modifier='b')
    finish(o, m, parent)
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
    return o


def cyl(name, r, depth, loc, m, parent=None, rot=(0, 0, 0), verts=32, bevel=0.0):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    if bevel:
        mod = o.modifiers.new('b', 'BEVEL')
        mod.width = bevel
        mod.segments = 3
        bpy.ops.object.modifier_apply(modifier='b')
    finish(o, m, parent)
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
    return o


def body_mesh(name, k, m, parent, seg=(96, 64)):
    """The gumdrop, scaled by k (a layer of clothing or hair sits a little outside the skin)."""
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg[0], ring_count=seg[1], radius=1, location=(0, 0, BODY_Z))
    o = bpy.context.object
    o.name = name
    o.scale = (RX * k[0], RY * k[1], RZ * k[2])
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=True)  # world coordinates: the cuts below use them
    return finish(o, m, parent)


def cut(o, co, no):
    """Bisect o by the plane (co, no) and drop the side the normal points to."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no, clear_outer=True)
    bm.to_mesh(o.data)
    bm.free()


def drop_faces(o, inside):
    """Split o along nothing, just delete every face whose centre satisfies inside(x, y, z) (after the bisects that
    gave the region clean edges)."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    gone = [f for f in bm.faces if inside(*f.calc_center_median())]
    bmesh.ops.delete(bm, geom=gone, context='FACES')
    bm.to_mesh(o.data)
    bm.free()


def solidify(o, t):
    mod = o.modifiers.new('s', 'SOLIDIFY')
    mod.thickness = t
    mod.offset = -1
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.modifier_apply(modifier='s')


def surf_y(x, z, k=1.0):
    """Front surface depth (negative Y) of the gumdrop at (x, z)."""
    v = 1 - (x / (RX * k)) ** 2 - ((z - BODY_Z) / (RZ * k)) ** 2
    return -RY * k * math.sqrt(max(0.0, v))


def on_face(x, z, out=0.0):
    return (x, surf_y(x, z) - out, z)


# ---------------------------------------------------------------- rider
rider = empty('rider', (0, 0, 0))

body_mesh('skin', (1, 1, 1), mat('skin', 0.8), rider, seg=(56, 36))

# white crew-neck tee just outside the skin, up to the collar
tee = body_mesh('tee', (1.015, 1.015, 1.0), mat('tee', 0.9), rider, seg=(56, 36))
cut(tee, (0, 0, 0.86), (0, 0, 1))

# navy blazer, open in a V at the front so the tee shows
jacket = body_mesh('blazer', (1.035, 1.035, 1.0), mat('navy', 0.86), rider, seg=(72, 48))
cut(jacket, (0, 0, 0.8), (0, 0, 1))
V_TOP, V_HALF, V_BOT = 0.8, 0.36, 0.3
for s in (-1, 1):
    d = Vector((s * V_HALF, 0, V_TOP - V_BOT))
    n = d.cross(Vector((0, 1, 0))).normalized()
    bm_o = jacket
    bm = bmesh.new(); bm.from_mesh(bm_o.data)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, V_BOT), plane_no=n)
    bm.to_mesh(bm_o.data); bm.free()
drop_faces(jacket, lambda x, y, z: y < -0.2 and z > V_BOT + abs(x) * (V_TOP - V_BOT) / V_HALF)
solidify(jacket, 0.03)
# lapels: a darker rolled edge along each side of the V
for s, nm in ((-1, 'lapelL'), (1, 'lapelR')):
    pts = [Vector(on_face(s * V_HALF * f, V_BOT + (V_TOP - V_BOT) * f, 0.04)) for f in (0.08, 0.95)]
    mid = (pts[0] + pts[1]) / 2
    L = (pts[1] - pts[0]).length
    o = rbox(nm, (0.11, 0.05, L), mid, mat('lapel', 0.8), rider, bevel=0.024)
    o.rotation_euler = (math.radians(-12), math.atan2(-(pts[1] - pts[0]).x, (pts[1] - pts[0]).z) * -1, 0)
    o.location = mid + Vector((s * 0.045, 0, 0))
# two buttons
for z in (0.22, 0.4):
    sphere('button', on_face(0.0 if z < V_BOT else 0, z, 0.03), (0.045, 0.03, 0.045), mat('lapel', 0.5), rider, seg=(16, 10))

# bowl-cut hair with a centre parting: a cap just outside the head, cut level all round (lower at the front, the bangs)
hair = body_mesh('hair', (1.08, 1.1, 1.09), mat('hair', 0.7), rider, seg=(64, 40))
# the hem: just above the eyes at the front (z 1.39), over the ear tops at the sides, lower at the nape (z 1.05)
cut(hair, (0, 0, 1.22), Vector((0, -0.18, -1)).normalized())
# centre parting: a small inverted V opens over the forehead
for s in (-1, 1):
    d = Vector((s * 0.2, 0, -0.32))
    n = d.cross(Vector((0, 1, 0))).normalized()
    bm = bmesh.new(); bm.from_mesh(hair.data)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, 1.72), plane_no=n)
    bm.to_mesh(hair.data); bm.free()
drop_faces(hair, lambda x, y, z: y < -0.55 and z < 1.72 - abs(x) * 0.32 / 0.2)
solidify(hair, 0.09)

# face
EYE_Z = 1.25
eyes = empty('eyes', (0, 0, EYE_Z), rider)  # the page squashes this to blink
for s in (-1, 1):
    sphere('eye', on_face(s * 0.3, EYE_Z, -0.02), (0.1, 0.055, 0.125), mat('eye', 0.35), eyes, seg=(20, 12))
    sphere('glint', on_face(s * 0.3 + 0.03, EYE_Z + 0.04, 0.03), (0.028, 0.012, 0.028), mat('white', 0.2), eyes, seg=(10, 6))
    sphere('blush', on_face(s * 0.5, 1.07, 0.0), (0.12, 0.03, 0.07), mat('blush', 0.9), rider, seg=(20, 10))
    sphere('ear', (s * 0.98, -0.05, 1.2), (0.11, 0.09, 0.16), mat('skin', 0.8), rider, seg=(20, 12))
# sunglasses: hidden at rest, the page puts them on when he rides
shades = empty('shades', (0, -0.9, EYE_Z), rider)
for s in (-1, 1):
    o = rbox('lens', (0.3, 0.05, 0.2), on_face(s * 0.3, EYE_Z, 0.06), mat('black', 0.15, 0.4), shades, bevel=0.07,
             rot=(0, 0, s * math.radians(-12)))
rbox('bridge', (0.18, 0.04, 0.04), on_face(0, EYE_Z + 0.04, 0.09), mat('black', 0.3), shades, bevel=0.015)
sphere('nose', on_face(0, 1.12, 0.03), (0.07, 0.05, 0.06), mat('skin', 0.8), rider, seg=(20, 12))
# smile: the lower half of a thin torus, pressed onto the face
bpy.ops.mesh.primitive_torus_add(major_radius=0.15, minor_radius=0.022, major_segments=40, minor_segments=10,
                                 location=on_face(0, 1.03, 0.0), rotation=(math.radians(90), 0, 0))
smile = bpy.context.object
smile.name = 'smile'
bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
drop_faces(smile, lambda x, y, z: z > 1.03 - 0.06)
finish(smile, mat('lip', 0.6), rider)

# arms hang from the shoulders (the page swings them to the handlebar); hands in skin
for s, nm in ((-1, 'armL'), (1, 'armR')):
    a = empty(nm, (s * 0.88, -0.02, 0.78), rider)
    sphere('sleeve', (s * 1.0, -0.02, 0.5), (0.2, 0.2, 0.36), mat('navy', 0.86), a, seg=(24, 16))
    sphere('hand', (s * 1.06, -0.04, 0.18), (0.15, 0.15, 0.15), mat('skin', 0.8), a, seg=(20, 12))
# white running shoes (he runs)
for s, nm in ((-1, 'footL'), (1, 'footR')):
    f = empty(nm, (s * 0.42, -0.2, 0.1), rider)
    sphere('shoe', (s * 0.42, -0.22, 0.13), (0.25, 0.32, 0.14), mat('shoe', 0.75), f, seg=(24, 14))
    sphere('sole', (s * 0.42, -0.22, 0.05), (0.26, 0.33, 0.06), mat('sole', 0.85), f, seg=(24, 10))

# ---------------------------------------------------------------- scooter (front toward -Y, like the rider)
sc = empty('scooter', (0, 0, 0))
WR, WB = 0.36, 0.7   # wheel radius, half wheelbase
white, black, grey = mat('white', 0.45), mat('black', 0.6), mat('grey', 0.55)


def wheel(nm, y, front):
    w = empty(nm, (0, y, WR), sc)
    bpy.ops.mesh.primitive_torus_add(major_radius=WR - 0.1, minor_radius=0.1, major_segments=40, minor_segments=14,
                                     location=(0, y, WR), rotation=(0, math.radians(90), 0))
    t = bpy.context.object; t.name = 'tyre'; t.scale = (1.0, 1.0, 1.35)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    finish(t, mat('black', 0.9), w)
    cyl('rim', WR - 0.14, 0.12, (0, y, WR), mat('grey', 0.4, 0.3), w, rot=(0, math.radians(90), 0), bevel=0.02)
    # five spokes so the turn of the wheel reads
    for i in range(5):
        a = i * 2 * math.pi / 5
        rbox('spoke', (0.14, 0.05, 0.36), (0, y + math.sin(a) * 0.1, WR + math.cos(a) * 0.1), mat('silver', 0.35, 0.6), w,
             bevel=0.02, rot=(a, 0, 0))
    if front:
        cyl('disc', WR - 0.16, 0.025, (0.09, y, WR), mat('silver', 0.3, 0.8), w, rot=(0, math.radians(90), 0))
        cyl('calliper', 0.06, 0.07, (0.11, y - 0.12, WR + 0.12), mat('sun' if 'sun' in C else 'red', 0.5), w, rot=(0, math.radians(90), 0))
    return w


C['sun'] = '#e9b44c'
wheel('wheelR', WB, False)
steer = empty('steer', (0, -0.56, 0.9), sc)   # the front end turns about this
wf = wheel('wheelF', -WB, True)
wf.parent = steer
wf.matrix_parent_inverse = steer.matrix_world.inverted()

# front: fork, fender, the tall shield with its V face, cowl, handlebar and mirrors
for s in (-1, 1):
    cyl('fork', 0.045, 0.75, (s * 0.12, -WB + 0.06, WR + 0.36), mat('black', 0.5), steer, rot=(math.radians(-18), 0, 0))
rbox('fender', (0.3, 0.55, 0.1), (0, -WB - 0.02, WR * 2 + 0.06), white, steer, bevel=0.05, rot=(math.radians(-8), 0, 0))
rbox('shield', (0.62, 0.3, 0.95), (0, -0.5, 0.86), white, sc, bevel=0.13, rot=(math.radians(-20), 0, 0))
rbox('face', (0.5, 0.1, 0.5), (0, -0.66, 0.92), mat('black', 0.4), sc, bevel=0.05, rot=(math.radians(-20), 0, 0))
for s in (-1, 1):
    rbox('lamp', (0.17, 0.06, 0.08), (s * 0.14, -0.7, 0.98), mat('lamp', 0.15), sc, bevel=0.03, rot=(math.radians(-20), 0, s * math.radians(-18)))
    rbox('wing', (0.12, 0.5, 0.06), (s * 0.27, -0.55, 0.62), mat('red', 0.5), sc, bevel=0.02, rot=(math.radians(-25), 0, 0))
rbox('cowl', (0.56, 0.36, 0.2), (0, -0.48, 1.4), mat('black', 0.45), steer, bevel=0.08)
rbox('visor', (0.4, 0.2, 0.06), (0, -0.62, 1.52), mat('glass', 0.2), steer, bevel=0.03, rot=(math.radians(25), 0, 0))
cyl('bar', 0.035, 1.0, (0, -0.4, 1.5), black, steer, rot=(0, math.radians(90), 0))
for s in (-1, 1):
    cyl('grip', 0.06, 0.18, (s * 0.48, -0.4, 1.5), mat('black', 0.9), steer, rot=(0, math.radians(90), 0))
    cyl('stalk', 0.02, 0.32, (s * 0.3, -0.42, 1.66), black, steer, rot=(0, s * math.radians(-12), 0))
    sphere('mirror', (s * 0.34, -0.42, 1.84), (0.14, 0.04, 0.09), mat('black', 0.4), steer, seg=(20, 12))

# body: floorboard, rear body with a red pinstripe, seat, grab rail, tail light, engine and exhaust
rbox('floor', (0.5, 0.62, 0.12), (0, -0.02, 0.42), mat('black', 0.7), sc, bevel=0.05)
rbox('tunnel', (0.36, 0.5, 0.2), (0, -0.05, 0.52), grey, sc, bevel=0.08)
rbox('rear', (0.62, 1.0, 0.5), (0, 0.55, 0.78), white, sc, bevel=0.16)
rbox('panel', (0.64, 0.7, 0.18), (0, 0.5, 0.58), grey, sc, bevel=0.07, rot=(math.radians(8), 0, 0))
for s in (-1, 1):
    rbox('stripe', (0.02, 0.75, 0.025), (s * 0.315, 0.55, 0.86), mat('red', 0.5), sc, bevel=0.008, rot=(math.radians(-6), 0, 0))
rbox('seat', (0.54, 1.0, 0.18), (0, 0.42, 1.1), mat('black', 0.75), sc, bevel=0.09)
rbox('hump', (0.5, 0.3, 0.12), (0, 0.78, 1.2), mat('black', 0.75), sc, bevel=0.06)
rbox('rail', (0.5, 0.12, 0.06), (0, 1.08, 1.12), black, sc, bevel=0.03)
rbox('tail', (0.34, 0.08, 0.1), (0, 1.06, 0.88), mat('red', 0.3), sc, bevel=0.04)
rbox('engine', (0.22, 0.6, 0.24), (0.12, WB - 0.15, WR + 0.08), grey, sc, bevel=0.08)
cyl('exhaust', 0.07, 0.55, (0.28, WB + 0.02, WR + 0.1), mat('grey', 0.35, 0.6), sc, rot=(math.radians(90), 0, 0))

# rider and scooter side by side for the preview; the page places them itself
sc.location = (2.2, 0.6, 0)

# ---------------------------------------------------------------- tidy, preview, export
for o in scene.objects:
    if o.type == 'MESH':
        o.data.name = o.name

if PREVIEW:
    scene.render.engine = 'BLENDER_EEVEE_NEXT'
    scene.render.resolution_x, scene.render.resolution_y = 1200, 900
    scene.render.film_transparent = False
    w = bpy.data.worlds.new('w'); scene.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.86, 0.88, 0.92, 1)
    w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.9
    sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 3.2
    so = bpy.data.objects.new('sun', sun); scene.collection.objects.link(so); so.rotation_euler = (math.radians(50), math.radians(15), math.radians(-30))
    cam = bpy.data.cameras.new('cam'); cam.lens = 50
    co = bpy.data.objects.new('cam', cam); scene.collection.objects.link(co); scene.camera = co
    co.location = (7.5, -8.5, 3.4)
    d = Vector((1.2, 0.3, 0.95)) - co.location
    co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = PREVIEW
    bpy.ops.render.render(write_still=True)
    scene.collection.objects.unlink(so); scene.collection.objects.unlink(co)

sc.location = (0, 0, 0)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=False, export_apply=True,
                          export_yup=True, export_cameras=False, export_lights=False, export_animations=False)
print('wrote', OUT)
