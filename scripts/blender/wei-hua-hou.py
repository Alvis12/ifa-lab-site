"""Clay figure of Wei-Hua Hou (侯威華) and his sport bike, built in Blender and exported as public/models/wei-hua-hou.glb.

Run (Blender 4.5, no UI), then compress (meshopt, the page decodes it):
    blender -b -P scripts/blender/wei-hua-hou.py -- raw.glb [preview.png]
    npx @gltf-transform/cli optimize raw.glb public/models/wei-hua-hou.glb --compress meshopt --texture-compress false \
        --simplify false --join false --flatten false --instance false

A taller, narrower gumdrop than the site's standard one (owner, 12/03), in a black-and-red racing suit that matches the bike.
Blender is Z-up and both face -Y; the glTF exporter turns that into three.js Y-up facing +Z.
Named nodes the page animates: rider, eyes, shades, armL, armR, scooter (the bike), steer, wheelF, wheelR.
The bike is a generic superbike (gloss black, red lower fairing, gold forks), no maker's marks.
"""
import math
import sys

import bmesh
import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else 'wei-hua-hou.glb'
PREVIEW = argv[1] if len(argv) > 1 else None

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# taller and narrower than the standard gumdrop (1 / 0.92 / 1.15 at 1.05)
BODY_Z, RX, RY, RZ = 1.14, 0.8, 0.76, 1.2
C = dict(skin='#f1c9a5', hair='#1b1c21', eye='#1d2026', blush='#f2a99c', lip='#c9786c', white='#f3f4f6',
         black='#1d2026', suit='#23262d', red='#d8343a', grey='#4a505a', silver='#c3c8cf', gold='#d9a441',
         glass='#2c3440', smoke='#3a4250', lamp='#e6f0fb', tyre='#18191c')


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
    for x in (m if isinstance(m, list) else [m]):
        o.data.materials.append(x)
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


def sphere(name, loc, scale, m, parent=None, seg=(28, 16), rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg[0], ring_count=seg[1], radius=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(o, m, parent)


def rbox(name, size, loc, m, parent=None, bevel=0.08, rot=(0, 0, 0), taper=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if taper:  # (front x-scale, front z-scale): narrow the -Y end, for noses and tails
        for v in o.data.vertices:
            if v.co.y < 0:
                v.co.x *= taper[0]
                v.co.z *= taper[1]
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


def profile(name, pts, width, m, parent=None, bevel=0.08, x=0.0):
    """A side outline [(y, z), ...] extruded across X (width), with rounded edges: the bike's bodywork."""
    me = bpy.data.meshes.new(name)
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    bm = bmesh.new()
    vs = [bm.verts.new((x - width / 2, y, z)) for y, z in pts]
    f = bm.faces.new(vs)
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, vec=(width, 0, 0), verts=[e for e in r['geom'] if isinstance(e, bmesh.types.BMVert)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(me)
    bm.free()
    for ob in bpy.context.selected_objects:
        ob.select_set(False)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    mod = o.modifiers.new('b', 'BEVEL')
    mod.width = bevel
    mod.segments = 5
    mod.limit_method = 'ANGLE'
    bpy.ops.object.modifier_apply(modifier='b')
    finish(o, m, parent)
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35))
    return o


def body_mesh(name, k, m, parent, seg=(56, 36)):
    """The gumdrop, scaled by k (a layer of clothing or hair sits a little outside the skin), in world coordinates."""
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg[0], ring_count=seg[1], radius=1, location=(0, 0, BODY_Z))
    o = bpy.context.object
    o.name = name
    o.scale = (RX * k[0], RY * k[1], RZ * k[2])
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=True)
    return finish(o, m, parent)


def cut(o, co, no):
    """Bisect o by the plane (co, no) and drop the side the normal points to."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no, clear_outer=True)
    bm.to_mesh(o.data)
    bm.free()


def slice_(o, co, no):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no)
    bm.to_mesh(o.data)
    bm.free()


def drop_faces(o, inside):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if inside(*f.calc_center_median())], context='FACES')
    bm.to_mesh(o.data)
    bm.free()


def paint(o, pick):
    """Material index per face: pick(x, y, z) -> index into o's material slots."""
    for p in o.data.polygons:
        c = o.matrix_world @ p.center
        p.material_index = pick(c.x, c.y, c.z)


def solidify(o, t):
    mod = o.modifiers.new('s', 'SOLIDIFY')
    mod.thickness = t
    mod.offset = -1
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.modifier_apply(modifier='s')


def rx_at(z, k=1.0):
    return RX * k * math.sqrt(max(0.0, 1 - ((z - BODY_Z) / (RZ * k)) ** 2))


def surf_y(x, z, k=1.0):
    """Front surface depth (negative Y) of the gumdrop at (x, z)."""
    v = 1 - (x / (RX * k)) ** 2 - ((z - BODY_Z) / (RZ * k)) ** 2
    return -RY * k * math.sqrt(max(0.0, v))


def on_face(x, z, out=0.0):
    return (x, surf_y(x, z) - out, z)


def facing(x, z):
    """Euler that turns a small part to sit flat on the face at (x, z), so left and right read the same."""
    return (math.atan2((z - BODY_Z) / RZ ** 2, -surf_y(x, z) / RY ** 2) * 0.6, 0, -math.atan2(x / RX ** 2, -surf_y(x, z) / RY ** 2))


# ---------------------------------------------------------------- rider
rider = empty('rider', (0, 0, 0))
NECK = 0.9
body_mesh('skin', (1, 1, 1), mat('skin', 0.8), rider)

# racing suit: black leather, red side panels, white piping, from the collar down
suit = body_mesh('suit', (1.035, 1.035, 1.0), [mat('suit', 0.55), mat('red', 0.5), mat('white', 0.5)], rider, seg=(72, 48))
cut(suit, (0, 0, NECK), (0, 0, 1))
solidify(suit, 0.03)
paint(suit, lambda x, y, z: 2 if 0.62 < abs(x) / max(rx_at(z, 1.035), 1e-3) < 0.69 else 1 if abs(x) / max(rx_at(z, 1.035), 1e-3) >= 0.69 else 0)
# stand-up collar with a red rim, a silver zip down the front, a red chest stripe
bpy.ops.mesh.primitive_torus_add(major_radius=rx_at(NECK) * 0.98, minor_radius=0.06, major_segments=48, minor_segments=10,
                                 location=(0, 0, NECK + 0.03))
col = bpy.context.object; col.name = 'collar'; col.scale = (1, RY / RX, 1)
bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
finish(col, mat('suit', 0.55), rider)
for z0, z1 in ((0.2, 0.95),):
    mid = (z0 + z1) / 2
    rbox('zip', (0.035, 0.03, z1 - z0), on_face(0, mid, 0.045), mat('silver', 0.3, 0.7), rider, bevel=0.012)
# hair: a tall bowl cut with a centre parting; the hem sits well above the eyes (owner: not so close to them)
EYE_Z = 1.3
hair = body_mesh('hair', (1.12, 1.14, 1.04), mat('hair', 0.7), rider, seg=(64, 40))
HEM_F, HEM_B = 1.58, 1.18  # hem height at the front and at the nape
k = (HEM_F - HEM_B) / (2 * RY)
cut(hair, (0, 0, (HEM_F + HEM_B) / 2), Vector((0, -k, -1)).normalized())
for s in (-1, 1):
    d = Vector((s * 0.2, 0, -0.3))
    slice_(hair, (0, 0, HEM_F + 0.3), d.cross(Vector((0, 1, 0))).normalized())
drop_faces(hair, lambda x, y, z: y < -0.4 and z < HEM_F + 0.3 - abs(x) * 0.3 / 0.2)
solidify(hair, 0.09)

# face: eyes turned to sit flat on the face (identical left and right), blush, ears, nose, smile
eyes = empty('eyes', (0, 0, EYE_Z), rider)  # the page squashes this to blink
for s in (-1, 1):
    sphere('eye', on_face(s * 0.26, EYE_Z, -0.02), (0.085, 0.05, 0.115), mat('eye', 0.6), eyes, seg=(20, 12), rot=facing(s * 0.26, EYE_Z))
    sphere('blush', on_face(s * 0.42, 1.13, 0.0), (0.1, 0.03, 0.06), mat('blush', 0.9), rider, seg=(20, 10), rot=facing(s * 0.42, 1.13))
    sphere('ear', (s * rx_at(1.3) * 0.98, 0.0, 1.3), (0.09, 0.08, 0.14), mat('skin', 0.8), rider, seg=(20, 12))
sphere('nose', on_face(0, 1.19, 0.03), (0.06, 0.045, 0.055), mat('skin', 0.8), rider, seg=(20, 12))
bpy.ops.mesh.primitive_torus_add(major_radius=0.12, minor_radius=0.02, major_segments=40, minor_segments=10,
                                 location=on_face(0, 1.1, 0.0), rotation=(math.radians(90), 0, 0))
smile = bpy.context.object
smile.name = 'smile'
bpy.ops.object.transform_apply(location=True, rotation=True, scale=False)
drop_faces(smile, lambda x, y, z: z > 1.1 - 0.05)
finish(smile, mat('lip', 0.6), rider)

# sunglasses: hidden at rest, the page puts them on when he rides
shades = empty('shades', (0, -0.9, EYE_Z), rider)
for s in (-1, 1):
    rbox('lens', (0.26, 0.05, 0.17), on_face(s * 0.26, EYE_Z, 0.06), mat('black', 0.15, 0.4), shades, bevel=0.06,
         rot=facing(s * 0.26, EYE_Z))
rbox('bridge', (0.14, 0.04, 0.035), on_face(0, EYE_Z + 0.03, 0.09), mat('black', 0.3), shades, bevel=0.015)

# arms in suit sleeves with a red stripe, black riding gloves with red knuckles (the page swings them to the bars)
for s, nm in ((-1, 'armL'), (1, 'armR')):
    a = empty(nm, (s * 0.74, -0.02, 0.92), rider)
    sphere('sleeve', (s * 0.84, -0.02, 0.62), (0.17, 0.17, 0.38), mat('suit', 0.55), a, seg=(24, 16))
    sphere('band', (s * 0.86, -0.02, 0.62), (0.175, 0.175, 0.05), mat('red', 0.5), a, seg=(24, 8))
    sphere('glove', (s * 0.88, -0.04, 0.27), (0.14, 0.14, 0.14), mat('black', 0.7), a, seg=(20, 12))
    sphere('knuckle', (s * 0.88, -0.16, 0.29), (0.09, 0.05, 0.06), mat('red', 0.5), a, seg=(16, 8))
# riding boots: black with a white toe cap
for s, nm in ((-1, 'footL'), (1, 'footR')):
    f = empty(nm, (s * 0.34, -0.2, 0.1), rider)
    sphere('boot', (s * 0.34, -0.2, 0.14), (0.22, 0.3, 0.15), mat('black', 0.55), f, seg=(24, 14))
    sphere('toe', (s * 0.34, -0.38, 0.12), (0.17, 0.13, 0.1), mat('white', 0.5), f, seg=(20, 10))

# ---------------------------------------------------------------- bike (front toward -Y, like the rider)
sc = empty('scooter', (0, 0, 0))
WR, WB = 0.4, 0.86   # wheel radius, half wheelbase
gloss, red, grey = mat('black', 0.25, 0.1), mat('red', 0.35), mat('grey', 0.5, 0.3)


def wheel(nm, y, front, parent):
    w = empty(nm, (0, y, WR), parent)
    width = 1.0 if front else 1.4
    bpy.ops.mesh.primitive_torus_add(major_radius=WR - 0.1, minor_radius=0.1, major_segments=40, minor_segments=14,
                                     location=(0, y, WR), rotation=(0, math.radians(90), 0))
    t = bpy.context.object; t.name = 'tyre'; t.scale = (1.0, 1.0, width)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    finish(t, mat('tyre', 0.9), w)
    cyl('rim', WR - 0.15, 0.1, (0, y, WR), grey, w, rot=(0, math.radians(90), 0), bevel=0.02)
    for i in range(3):  # three red spokes, sport-style
        a = i * 2 * math.pi / 3
        rbox('spoke', (0.08 * width, 0.06, WR - 0.12), (0, y + math.sin(a) * 0.12, WR + math.cos(a) * 0.12), red, w,
             bevel=0.02, rot=(a, 0, 0))
    cyl('hub', 0.07, 0.14 * width, (0, y, WR), mat('silver', 0.3, 0.7), w, rot=(0, math.radians(90), 0))
    if front:
        for s in (-1, 1):
            cyl('disc', WR - 0.14, 0.02, (s * 0.09, y, WR), mat('silver', 0.3, 0.8), w, rot=(0, math.radians(90), 0))
            cyl('calliper', 0.05, 0.06, (s * 0.11, y - 0.14, WR + 0.12), mat('gold', 0.4, 0.5), w, rot=(0, math.radians(90), 0))
    return w


wheel('wheelR', WB, False, sc)
steer = empty('steer', (0, -0.6, 1.2), sc)   # the front end turns about this
wheel('wheelF', -WB, True, steer)
# gold upside-down forks raked back, a red front fender
for s in (-1, 1):
    cyl('fork', 0.05, 0.85, (s * 0.13, -WB + 0.12, WR + 0.38), mat('gold', 0.35, 0.6), steer, rot=(math.radians(-24), 0, 0))
rbox('fender', (0.24, 0.42, 0.06), (0, -WB - 0.02, WR * 2 + 0.05), red, steer, bevel=0.03, rot=(math.radians(-6), 0, 0))
# clip-on bars low beside the tank (so nothing comes up to his eyes), small fairing mirrors
for s in (-1, 1):
    cyl('clipon', 0.03, 0.3, (s * 0.26, -0.46, 1.26), mat('black', 0.5), steer, rot=(0, math.radians(90), s * math.radians(-12)))
    cyl('grip', 0.05, 0.14, (s * 0.42, -0.44, 1.26), mat('black', 0.9), steer, rot=(0, math.radians(90), 0))
    sphere('mirror', (s * 0.36, -0.8, 1.22), (0.09, 0.045, 0.05), gloss, sc, seg=(16, 10))

# bodywork from side outlines (y forward is negative, z up): gloss-black upper (nose, tank, seat hump, kicked-up tail),
# red lower fairing, a smoked screen, slit headlights, a matte seat, a can high on the right
profile('upper', [(-1.16, 0.96), (-0.98, 1.1), (-0.78, 1.3), (-0.5, 1.33), (-0.12, 1.3), (0.08, 1.14), (0.42, 1.14),
                  (0.8, 1.3), (1.2, 1.42), (1.18, 1.3), (0.78, 1.06), (0.3, 0.96), (-0.25, 0.94), (-0.8, 0.8), (-1.08, 0.84)],
        0.5, gloss, sc, bevel=0.1)
profile('lower', [(-1.02, 0.84), (-0.7, 0.9), (-0.2, 0.96), (0.28, 0.98), (0.36, 0.7), (0.1, 0.36), (-0.5, 0.36), (-0.92, 0.62)],
        0.6, red, sc, bevel=0.1)
profile('tailRed', [(0.55, 1.16), (0.85, 1.3), (1.16, 1.4), (1.15, 1.34), (0.82, 1.2), (0.55, 1.1)], 0.52, red, sc, bevel=0.02)
profile('seatPad', [(0.06, 1.15), (0.42, 1.15), (0.62, 1.24), (0.58, 1.3), (0.4, 1.22), (0.08, 1.22)], 0.42, mat('black', 0.9), sc, bevel=0.05)
profile('screen', [(-0.92, 1.12), (-0.72, 1.36), (-0.62, 1.36), (-0.78, 1.18)], 0.36, mat('smoke', 0.1, 0.2), sc, bevel=0.03)
for s in (-1, 1):
    rbox('headlight', (0.15, 0.06, 0.045), (s * 0.12, -1.1, 0.95), mat('lamp', 0.1), sc, bevel=0.02, rot=(0, 0, s * math.radians(-25)))
    rbox('vent', (0.02, 0.36, 0.1), (s * 0.3, -0.42, 0.68), gloss, sc, bevel=0.01, rot=(math.radians(16), 0, 0))
    rbox('number', (0.02, 0.3, 0.16), (s * 0.3, 0.05, 0.62), mat('white', 0.5), sc, bevel=0.02)
rbox('stripe', (0.1, 0.62, 0.02), (0, -0.32, 1.33), red, sc, bevel=0.01, rot=(math.radians(2), 0, 0))
rbox('taillight', (0.18, 0.04, 0.05), (0, 1.2, 1.35), mat('red', 0.15), sc, bevel=0.015)
rbox('engine', (0.4, 0.5, 0.32), (0, 0.05, 0.5), grey, sc, bevel=0.1)
rbox('swingarm', (0.08, 0.85, 0.1), (0.2, 0.45, 0.46), mat('silver', 0.4, 0.6), sc, bevel=0.03, rot=(math.radians(-4), 0, 0))
cyl('exhaust', 0.1, 0.5, (0.27, 0.7, 0.72), mat('silver', 0.25, 0.85), sc, rot=(math.radians(68), 0, 0))
cyl('exhaustTip', 0.075, 0.05, (0.27, 0.94, 0.81), mat('black', 0.5), sc, rot=(math.radians(68), 0, 0))

# rider and bike side by side for the preview; the page places them itself
sc.location = (2.3, 0.6, 0)

for o in scene.objects:
    if o.type == 'MESH':
        o.data.name = o.name

if PREVIEW:
    for o in shades.children:
        o.hide_render = True  # at rest he wears none
    scene.render.engine = 'BLENDER_EEVEE_NEXT'
    scene.render.resolution_x, scene.render.resolution_y = 1200, 900
    w = bpy.data.worlds.new('w'); scene.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.86, 0.88, 0.92, 1)
    w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.9
    sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 3.2
    so = bpy.data.objects.new('sun', sun); scene.collection.objects.link(so); so.rotation_euler = (math.radians(50), math.radians(15), math.radians(-30))
    cam = bpy.data.cameras.new('cam'); cam.lens = 50
    co = bpy.data.objects.new('cam', cam); scene.collection.objects.link(co); scene.camera = co
    for i, (pos, aim) in enumerate((((7.5, -8.5, 3.4), (1.2, 0.3, 1.0)), ((0.2, -9.0, 1.6), (0.0, 0.0, 1.3)), ((9.5, 0.8, 1.6), (2.3, 0.6, 0.85)))):
        co.location = pos
        co.rotation_euler = (Vector(aim) - co.location).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = PREVIEW.replace('.png', f'-{i}.png')
        bpy.ops.render.render(write_still=True)
    scene.collection.objects.unlink(so); scene.collection.objects.unlink(co)

sc.location = (0, 0, 0)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=False, export_apply=True,
                          export_yup=True, export_cameras=False, export_lights=False, export_animations=False)
print('wrote', OUT)
