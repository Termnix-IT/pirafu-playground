"""Builds every asset of the Pirafu2411 Playground space and saves build/playground.blend.

    blender --background --factory-startup --python build_scene.py [-- --generated terminal-game,floor-lamp,daybed,...]

--generated names the assets to take from generated models (prototypes/playground-assets) instead of building
them here. Without it everything is built from the functions below.

Axes: X right, Y away from the camera, Z up. The viewer stands near (1.2, -9, 1.6) looking +Y.
Each object carries two custom properties used by bake_export.py:
  grp : which exported mesh it is joined into (structure / interior / glass / plants / ...)
  ao  : which ambient-occlusion atlas it is baked into (room / terms), if any
"""
import os
import sys
import random
from math import sin, cos, pi, radians, sqrt, exp

import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import lib as L  # noqa: E402

sys.path.insert(0, os.path.abspath(os.path.join(HERE, '..', '..', 'playground-assets', 'blender')))
import generated as G  # noqa: E402

ARGV = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
GENERATED = set(ARGV[ARGV.index('--generated') + 1].split(',')) if '--generated' in ARGV else set()
# Parts left out for comparing: 'wall' (the free-standing wall with the arched doorway) and 'bench' (the bench in
# front of it). With --name the scene is saved beside the usual one instead of over it.
WITHOUT = set(ARGV[ARGV.index('--without') + 1].split(',')) if '--without' in ARGV else set()
if WITHOUT - {'wall', 'bench'}:
    raise SystemExit('unknown part to leave out: ' + ','.join(sorted(WITHOUT - {'wall', 'bench'})))
NAME = ARGV[ARGV.index('--name') + 1] if '--name' in ARGV else 'playground'
GEN_PARTS = {'terminal-game': ('body', 'parts'), 'terminal-tool': ('body', 'parts'), 'terminal-experiment': ('body', 'parts'),
             'terminal-media': ('body',), 'floor-lamp': ('lamp',), 'daybed': ('body', 'parts'),
             'tree': ('tree',), 'vine': ('vine',),
             # modelled here from their adopted concepts, so they need no generated model
             'desk-game': (), 'desk-tool': (), 'table-experiment': (), 'cabinet-media': (), 'signpost': (), 'grass': (),
             'side-table': (), 'wall-bench': (), 'armillary': (), 'architecture': ()}
for asset in GENERATED:
    if asset not in GEN_PARTS:
        raise SystemExit('unknown generated asset: ' + asset)
    if not G.available(asset, GEN_PARTS[asset]):
        raise SystemExit('generated model missing for %s: see prototypes/playground-assets/制作ガイド.md' % asset)

OUT = os.path.join(HERE, 'build')
os.makedirs(OUT, exist_ok=True)
rng = random.Random(2411)
scene = L.reset_scene()

ARCH = L.coll('Architecture')
INTERIOR = L.coll('Interior')
PLANTS = L.coll('Plants')
TERMS = L.coll('Terminals')

# ---------------------------------------------------------------- materials
M = {}
M['steel'] = L.mat('WhiteSteel', '#f1f3f6', rough=0.36, coat=0.35)          # painted structure
M['plaster'] = L.mat('Plaster', '#e9e6e1', rough=0.86)                       # walls, plinths, dais
M['ceramic'] = L.mat('Ceramic', '#f7f6f2', rough=0.2, coat=0.6)              # terminal housings
M['alu'] = L.mat('Aluminum', '#c9d0d8', rough=0.27, metal=1.0)
M['champagne'] = L.mat('Champagne', '#d9c7a3', rough=0.3, metal=1.0)
M['rubber'] = L.mat('Rubber', '#39434f', rough=0.7)
M['cream'] = L.mat('Cream', '#f3e6d0', rough=0.6)                          # painted legs of the playroom desk
M['coral'] = L.mat('Coral', '#ee8a72', rough=0.55)
M['navy'] = L.mat('Navy', '#3d5389', rough=0.55)                           # feet of the workshop desk
M['mint'] = L.mat('Mint', '#a3cfb8', rough=0.5)                            # column of the laboratory table
M['copper'] = L.mat('Copper', '#c98a62', rough=0.35, metal=1.0)
M['lilac'] = L.mat('Lilac', '#aaa4c4', rough=0.95, sheen=0.2)              # cloth fronts of the cinema cabinet
M['keycap'] = L.mat('Keycap', '#e3e9f0', rough=0.48)
M['ink'] = L.mat('Ink', '#5c6878', rough=0.6)                                # engraved lettering
M['glass'] = L.mat('GlassClear', '#ffffff', rough=0.02, transmission=1.0, ior=1.5)
M['frost'] = L.mat('GlassFrost', '#eef6ff', rough=0.42, transmission=1.0, ior=1.45)
M['vault'] = L.mat('GlassVault', '#eaf4ff', rough=0.04, alpha=0.08, double_sided=True)
M['fabric'] = L.mat('Fabric', '#e6ebf1', rough=0.95, sheen=0.25)
M['fabric_dark'] = L.mat('FabricDark', '#9fb0c6', rough=1.0, sheen=0.2)
M['curtain'] = L.mat('Curtain', '#ffffff', rough=0.9, alpha=0.55, sheen=0.5, double_sided=True)
M['floor'] = L.mat('Floor', '#dfe5ec', rough=0.1)
M['pot'] = L.mat('Pot', '#efeee8', rough=0.72)
M['soil'] = L.mat('Soil', '#463c35', rough=1.0)
M['bark'] = L.mat('Bark', '#8b8178', rough=0.9)
M['stem'] = L.mat('Stem', '#6d7c57', rough=0.8)
M['leaf_a'] = L.mat('LeafA', '#5aa46e', rough=0.55, double_sided=True)
M['leaf_b'] = L.mat('LeafB', '#3f8a57', rough=0.55, double_sided=True)
M['leaf_c'] = L.mat('LeafC', '#8cbf8f', rough=0.55, double_sided=True)
M['blade_a'] = L.mat('BladeA', '#b7cc5c', rough=0.8)                        # the planter grass of the adopted concept
M['blade_b'] = L.mat('BladeB', '#8db65a', rough=0.8)
M['ear'] = L.mat('Ear', '#e2b660', rough=0.85)
M['stucco'] = L.mat('Stucco', '#f4e8d2', rough=0.9)                        # the arched wall of the adopted concept; paler than the concept, to sit with the porcelain
M['stone'] = L.mat('Stone', '#e2d4b9', rough=0.85)
M['brass'] = L.mat('Brass', '#cfa24c', rough=0.38, metal=1.0)              # the armillary sphere of the adopted concept
M['sage'] = L.mat('Sage', '#86a07c', rough=0.7)
M['porcelain'] = L.mat('Porcelain', '#f6f3ee', rough=0.3)                  # the vault, plinths and dais of the adopted concept
M['satin'] = L.mat('PorcelainSatin', '#f6f3ee', rough=0.62)                 # the dais and plinths: a glossier top flares under a low sun
M['fine'] = L.mat('PorcelainFine', '#f6f3ee', rough=0.3)                   # its slim members, which cast no shadow (see room.js)
M['olive_a'] = L.mat('OliveA', '#8fb59a', rough=0.6, double_sided=True)
M['olive_b'] = L.mat('OliveB', '#6f9e7f', rough=0.6, double_sided=True)
M['emit_cool'] = L.mat('EmitCool', '#ffffff', emission='#eaf2ff', strength=4.0)
M['emit_warm'] = L.mat('EmitWarm', '#ffffff', emission='#ffe2b8', strength=5.0)
BOOKS = [L.mat('BookGlass%d' % i, c, rough=0.08, transmission=1.0)
         for i, c in enumerate(('#bfe3ff', '#9fd0ff', '#d8ecff', '#a9e4f2', '#c9d6ff'))]

ACCENT = {'game': '#3184e5', 'tool': '#6692df', 'experiment': '#4dc19d', 'media': '#9fb4d6'}
# what the signposts and the nameplates say; EXPERIMENT reads LAB, after the navigation of the site
LABEL = {'game': 'GAME', 'tool': 'TOOL', 'experiment': 'LAB', 'media': 'MEDIA'}
SIGN_SCALE = {'media': 1.15}      # the farthest signpost is a little larger; larger still, it looms behind the panel of its own view
M['sign_face'] = L.mat('SignFace', '#f3e6d0', rough=0.6)                   # board of a signpost: glows after dusk (room.js)
M['sign_ink'] = L.mat('SignInk', '#3b4656', rough=0.6)
for key, hexcol in ACCENT.items():
    on = key != 'media'
    M['screen_' + key] = L.mat('Screen_' + key, '#10203a', rough=0.1,
                               emission=hexcol if on else '#0c1424', strength=2.5 if on else 0.05)
    M['core_' + key] = L.mat('Core_' + key, '#ffffff', emission=hexcol, strength=6.0 if on else 0.0)
    M['tint_' + key] = L.mat('GlassTint_' + key, hexcol, rough=0.38, transmission=1.0)
    M['accent_' + key] = L.mat('Accent_' + key, hexcol, rough=0.45)


def wood_material():
    """Pale ash with a generated grain texture (packed into the .blend and the GLB)."""
    size = 1024
    g = np.random.default_rng(7)
    streak = np.repeat(g.random((size, 32)), size // 32, axis=1)
    for _ in range(6):
        streak = (np.roll(streak, 9, axis=1) + streak + np.roll(streak, -9, axis=1)) / 3
    fine = g.random((size, 1)) * np.ones((1, size))
    for _ in range(3):
        fine = (np.roll(fine, 1, axis=0) + fine + np.roll(fine, -1, axis=0)) / 3
    rings = 0.5 + 0.5 * np.sin(np.linspace(0, 40 * pi, size))[:, None] * np.ones((1, size))
    grain = 0.55 * streak + 0.3 * fine + 0.15 * rings
    grain = (grain - grain.min()) / (grain.max() - grain.min())
    base = np.array(L.srgb('#e3d3ba'))
    dark = np.array(L.srgb('#c9b08a'))
    rgb = base[None, None, :] * (1 - grain[..., None] * 0.55) + dark[None, None, :] * (grain[..., None] * 0.55)
    px = np.concatenate([rgb, np.ones((size, size, 1))], axis=2).astype(np.float32)
    img = bpy.data.images.new('wood_ash', size, size, alpha=False)
    img.colorspace_settings.name = 'sRGB'
    srgb_px = np.where(px <= 0.0031308, px * 12.92, 1.055 * np.power(np.clip(px, 1e-6, 1), 1 / 2.4) - 0.055)
    srgb_px[..., 3] = 1.0
    img.pixels.foreach_set(srgb_px.ravel())
    img.pack()
    m = L.mat('Wood', '#e3d3ba', rough=0.5, coat=0.15, coat_rough=0.3)
    nt = m.node_tree
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = img
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    return m


M['wood'] = wood_material()


def box_uv(ob, scale=1.0):
    """Planar UVs along the longest horizontal axis, for the wood grain."""
    me = ob.data
    uv = me.uv_layers.new(name='UVMap')
    for poly in me.polygons:
        n = poly.normal
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            if abs(n.z) > 0.6:
                uv.data[li].uv = (co.x * scale, co.y * scale)
            elif abs(n.y) > 0.6:
                uv.data[li].uv = (co.x * scale, co.z * scale)
            else:
                uv.data[li].uv = (co.y * scale, co.z * scale)


def place(name, bm, material, matrix, collection, grp, ao=None, **kw):
    ob = L.new_obj(name, bm, collection, material, grp=grp, ao=ao, **kw)
    ob.matrix_world = matrix
    return ob


def T(x=0, y=0, z=0):
    return Matrix.Translation((x, y, z))


def Rz(a):
    return Matrix.Rotation(a, 4, 'Z')


def Rx(a):
    return Matrix.Rotation(a, 4, 'X')


def Ry(a):
    return Matrix.Rotation(a, 4, 'Y')


# ---------------------------------------------------------------- architecture
A, B, Z0 = 8.6, 7.9, 0.45        # half span, rise and springing height of the vault
Y0, Y1 = -8.0, 16.0              # first and last rib
RIBS = (-8.0, -2.0, 4.0, 10.0, 16.0)


def arch(theta, y, off=0.0):
    return ((A + off) * cos(theta), y, Z0 + (B + off) * sin(theta))


def arch_top(x, off=0.0):
    return Z0 + (B + off) * sqrt(max(0.0, 1 - (x / (A + off)) ** 2))


ARCHI = 'architecture' in GENERATED


def porcelain_rib(y):
    """A rib of the adopted concept: broad where it rises out of the plinth, slender at the crown."""
    loops = []
    n = 72
    for k in range(n + 1):
        t = pi * k / n
        f = 1 - sin(t)                              # 1 at the feet, 0 at the crown
        depth = 0.25 + 0.4 * f ** 1.6               # across the glass, towards the room
        width = 0.16 + 0.24 * f ** 1.6              # along the hall
        h = B * sin(t)                              # height above the plinth
        width += 0.7 * max(0.0, 1 - h / 1.5) ** 2.2  # the foot flares into the plinth
        depth += 0.2 * max(0.0, 1 - h / 1.5) ** 2.2
        c = Vector(arch(t, y, -depth / 2))
        nrm = Vector((cos(t), 0, sin(t)))           # close enough to the ellipse's normal for a section this small
        loops.append([c + nrm * u + Vector((0, v, 0)) for u, v in L.rrect(depth, width, min(depth, width) * 0.42, 4)])
    return L.loft(loops)


if ARCHI:
    for i, y in enumerate(RIBS):
        L.new_obj('Rib_%d' % i, porcelain_rib(y), ARCH, M['porcelain'], grp='structure')
    # few, thin glazing bars: their shadows are what drew a grid on the floor
    for i, deg in enumerate((30, 90, 150)):
        t = radians(deg)
        L.new_obj('Purlin_%d' % i, L.tube([arch(t, Y0, -0.03), arch(t, Y1, -0.03)], 0.02, 8), ARCH, M['fine'], grp='structure')
    # a rail between two ribs for the vines to hang from
    t = radians(120)
    L.new_obj('VineRail', L.tube([arch(t, 4.0, -0.05), arch(t, 10.0, -0.05)], 0.022, 8), ARCH, M['fine'], grp='structure')
else:
    # main ribs: deep, slender fins so their edges catch the light
    rib_section = L.rrect(0.30, 0.11, 0.022, 3)
    for i, y in enumerate(RIBS):
        pts = [arch(pi * k / 96, y, -0.15) for k in range(97)]
        L.new_obj('Rib_%d' % i, L.sweep(pts, rib_section, fixed_b=(0, 1, 0)), ARCH, M['steel'], grp='structure')
        for s in (-1, 1):
            L.new_obj('RibShoe_%d_%d' % (i, s), L.box(0.36, 0.2, 0.07, 0.008), ARCH, M['alu'],
                      loc=(s * (A - 0.15), y, Z0 + 0.035), grp='structure')

    # purlins and thin secondary arches form the glazing grid
    for i, deg in enumerate((18, 42, 66, 90, 114, 138, 162)):
        t = radians(deg)
        L.new_obj('Purlin_%d' % i, L.tube([arch(t, Y0, -0.03), arch(t, Y1, -0.03)], 0.028, 8), ARCH, M['steel'], grp='structure')
    for i, y in enumerate((-5.0, 1.0, 7.0, 13.0)):
        pts = [arch(pi * k / 64, y, -0.03) for k in range(65)]
        L.new_obj('GlazingArch_%d' % i, L.tube(pts, 0.02, 6), ARCH, M['steel'], grp='structure')

# glass skin
bm = bmesh.new()
grid = [[bm.verts.new(arch(radians(2 + 176 * a / 72), Y0 + (Y1 - Y0) * b / 8, 0.02)) for a in range(73)] for b in range(9)]
for b in range(8):
    for a in range(72):
        bm.faces.new((grid[b][a], grid[b][a + 1], grid[b + 1][a + 1], grid[b + 1][a]))
L.new_obj('VaultGlass', bm, ARCH, M['vault'], grp='glass', recalc=False)

# plinths under the ribs, with planter strips on the left
for s in (-1, 1):
    L.new_obj('Plinth_%d' % s, L.box(0.9, 25.0, Z0, 0.09 if ARCHI else 0.02, 4 if ARCHI else 2), ARCH, M['satin' if ARCHI else 'plaster'],
              loc=(s * (A - 0.05), 4.0, Z0 / 2), grp='interior', ao='room')
PLANTERS = ((-8.5, 1.0), (-8.5, 7.0), (8.5, 13.0))
for i, (x, y) in enumerate(PLANTERS):
    L.new_obj('PlanterSoil_%d' % i, L.box(0.52, 4.7, 0.03, 0.004), ARCH, M['soil'], loc=(x, y, Z0 + 0.012), grp='interior', ao='room')

# gable: glazed end wall with an open doorway onto the terrace
TRANSOM = 3.15
DOOR_HALF = 1.25
if ARCHI:
    # the adopted concept: a door frame and two slim mullions, so the end wall is nearly all glass
    for x in (-4.6, 4.6):
        h = arch_top(x, -0.02)
        L.new_obj('Mullion_%.1f' % x, L.box(0.04, 0.09, h, 0.006), ARCH, M['fine'], loc=(x, Y1, h / 2), grp='structure')
    # the doorway is an arch, like the opening in the free-standing wall, rather than a bare rectangle
    door_spring = TRANSOM - DOOR_HALF
    path = [(-DOOR_HALF, Y1, 0), (-DOOR_HALF, Y1, door_spring / 2)]
    path += [(-DOOR_HALF * cos(pi * k / 24), Y1, door_spring + DOOR_HALF * sin(pi * k / 24)) for k in range(25)]
    path += [(DOOR_HALF, Y1, door_spring / 2), (DOOR_HALF, Y1, 0)]
    L.new_obj('DoorArch', L.sweep(path, L.rrect(0.09, 0.16, 0.02, 3), fixed_b=(0, 1, 0)), ARCH, M['porcelain'], grp='structure')
else:
    for x in (-5.6, -2.9, 2.9, 5.6):
        h = arch_top(x, -0.02)
        L.new_obj('Mullion_%.1f' % x, L.box(0.06, 0.12, h, 0.006), ARCH, M['steel'], loc=(x, Y1, h / 2), grp='structure')
    for s in (-1, 1):
        h = arch_top(DOOR_HALF, -0.02)
        L.new_obj('Jamb_%d' % s, L.box(0.1, 0.16, TRANSOM, 0.008), ARCH, M['steel'], loc=(s * DOOR_HALF, Y1, TRANSOM / 2), grp='structure')
        L.new_obj('JambUpper_%d' % s, L.box(0.06, 0.12, h - TRANSOM, 0.006), ARCH, M['steel'],
                  loc=(s * DOOR_HALF, Y1, (h + TRANSOM) / 2), grp='structure')
    half = A * sqrt(1 - ((TRANSOM - Z0) / B) ** 2) - 0.05
    L.new_obj('Transom', L.box(2 * half, 0.14, 0.08, 0.006), ARCH, M['steel'], loc=(0, Y1, TRANSOM), grp='structure')


def gable_pane(name, x0, x1, z_base):
    bm = bmesh.new()
    pts = [(x0, z_base), (x1, z_base)]
    for k in range(25):
        x = x1 + (x0 - x1) * k / 24
        pts.append((x, arch_top(x, 0.0) if abs(x) < A else Z0))
    if abs(x0) >= A - 1e-3:
        pts.append((x0, Z0))
    bm.faces.new([bm.verts.new((x, Y1, z)) for x, z in pts])
    L.new_obj(name, bm, ARCH, M['vault'], grp='glass', recalc=False)


gable_pane('GablePane_L', -A, -DOOR_HALF, 0.0)
gable_pane('GablePane_R', DOOR_HALF, A, 0.0)
gable_pane('GablePane_T', -DOOR_HALF, DOOR_HALF, TRANSOM)

# door leaves, swung open towards the horizon
for s, angle in ((-1, radians(104)), (1, radians(-98))):
    hinge = T(s * DOOR_HALF, Y1, 0) @ Rz(angle) @ (Matrix.Identity(4) if s < 0 else Matrix.Scale(-1, 4, (1, 0, 0)))
    for nm, bmx, loc in (('StileA', L.box(0.05, 0.045, TRANSOM - 0.06, 0.005), (0.035, 0, TRANSOM / 2)),
                         ('StileB', L.box(0.05, 0.045, TRANSOM - 0.06, 0.005), (1.2, 0, TRANSOM / 2)),
                         ('RailTop', L.box(1.2, 0.045, 0.05, 0.005), (0.62, 0, TRANSOM - 0.06)),
                         ('RailBottom', L.box(1.2, 0.045, 0.09, 0.005), (0.62, 0, 0.065))):
        place('Door%d_%s' % (s, nm), bmx, M['steel'], hinge @ T(*loc), ARCH, 'structure')
    bm = bmesh.new()
    bm.faces.new([bm.verts.new(p) for p in ((0.06, 0, 0.11), (1.18, 0, 0.11), (1.18, 0, TRANSOM - 0.09), (0.06, 0, TRANSOM - 0.09))])
    place('Door%d_Glass' % s, bm, M['vault'], hinge, ARCH, 'glass', recalc=False)
    place('Door%d_Handle' % s, L.tube([(1.1, -0.05, 0.9), (1.1, -0.05, 1.5)], 0.012, 10), M['alu'], hinge, ARCH, 'structure')

# floor and its slab
bm = bmesh.new()
FX, FY0, FY1 = 9.1, -13.0, 25.0
quad = [bm.verts.new(p) for p in ((-FX, FY0, 0), (FX, FY0, 0), (FX, FY1, 0), (-FX, FY1, 0))]
face = bm.faces.new(quad)
uv = bm.loops.layers.uv.new('UVMap')
for loop, co in zip(face.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
    loop[uv].uv = co
L.new_obj('Floor', bm, ARCH, M['floor'], grp='floor', recalc=False)
L.new_obj('FloorSlab', L.box(2 * FX + 0.12, FY1 - FY0 + 0.12, 0.3, 0.012), ARCH, M['plaster'],
          loc=(0, (FY0 + FY1) / 2, -0.152), grp='structure')

# central dais: two shallow steps and a metal inlay
DAIS = (1.1, 0.8)
if ARCHI:
    # the adopted concept: rounded edges, and the lower step lifted off the floor over a line of light
    L.new_obj('DaisBase', L.cyl(2.86, 0.052, 0.004, 96), ARCH, M['satin'], loc=(*DAIS, 0), grp='interior', ao='room')
    L.new_obj('DaisGlow', L.lathe([(2.864, 0.006), (2.864, 0.044)], 96, caps=False), ARCH, M['emit_warm'], loc=(*DAIS, 0), grp='emit', recalc=False)
    L.new_obj('DaisLower', L.cyl(2.95, 0.07, 0.03, 96), ARCH, M['satin'], loc=(*DAIS, 0.05), grp='interior', ao='room')
    L.new_obj('DaisUpper', L.cyl(2.5, 0.12, 0.04, 96), ARCH, M['satin'], loc=(*DAIS, 0.12), grp='interior', ao='room')
    L.new_obj('DaisInlay', L.lathe([(2.3, 0.2408), (2.325, 0.2408)], 96, caps=False), ARCH, M['champagne'], loc=(*DAIS, 0), grp='interior', recalc=False)
else:
    L.new_obj('DaisLower', L.cyl(2.95, 0.12, 0.012, 96), ARCH, M['plaster'], loc=(*DAIS, 0), grp='interior', ao='room')
    L.new_obj('DaisUpper', L.cyl(2.5, 0.12, 0.012, 96), ARCH, M['plaster'], loc=(*DAIS, 0.12), grp='interior', ao='room')
    L.new_obj('DaisInlay', L.lathe([(2.3, 0.2408), (2.34, 0.2408)], 96, caps=False), ARCH, M['champagne'], loc=(*DAIS, 0), grp='interior', recalc=False)
DAIS_Z = 0.24

# free-standing wall with an arched doorway, and a bench in front of it
WALL = T(-4.9, 9.4, 0) @ Rz(1.2)        # turned to face the viewer, so the doorway frames the sky
wl, wh, s0, hw, spring = 2.6, 4.3, 0.6, 1.0, 2.2
outline = [(-wl, 0), (s0 - hw, 0)] + [(s0 - hw * cos(pi * k / 20), spring + hw * sin(pi * k / 20)) for k in range(21)] + [(s0 + hw, 0), (wl, 0), (wl, wh), (-wl, wh)]
bm, caps = L.prism_y(outline, 0.34)
L.bevel(bm, [e for c in caps for e in c.edges], 0.014, 2)
if 'wall-bench' in GENERATED:
    # the adopted concept: a stone surround to the arch, a coping, a plinth, and a bench on two stone blocks
    FACE = WALL @ Rz(pi / 2)                # x along the wall, z up; the wall is 0.34 thick

    def stone(name, w, d, h, x, z, b=0.02):
        if 'wall' in WITHOUT:
            return
        place(name, L.box(w, d, h, b), M['stone'], FACE @ T(x, 0, z), ARCH, 'interior', 'room')

    if 'wall' not in WITHOUT:
        place('Wall', bm, M['stucco'], FACE, ARCH, 'interior', 'room')
    stone('WallCoping', 2 * wl + 0.18, 0.5, 0.22, 0, wh + 0.11, 0.03)
    fw = 0.28                               # width of the surround
    ri = hw - 0.02                          # just inside the opening, so that the surround lines it
    ring = [(s0 - hw - fw, 0), (s0 - ri, 0)] + [(s0 - ri * cos(pi * k / 20), spring + ri * sin(pi * k / 20)) for k in range(21)]
    ring += [(s0 + ri, 0), (s0 + hw + fw, 0)] + [(s0 + (hw + fw) * cos(pi * k / 20), spring + (hw + fw) * sin(pi * k / 20)) for k in range(21)]
    surround, caps = L.prism_y(ring, 0.46)
    L.bevel(surround, [e for c in caps for e in c.edges], 0.016, 2)
    if 'wall' not in WITHOUT:
        place('WallSurround', surround, M['stone'], FACE, ARCH, 'interior', 'room')
    for i, side in enumerate((-1, 1)):
        x = s0 + side * (hw + fw / 2)
        stone('WallImpost_%d' % i, fw + 0.1, 0.54, 0.2, x, spring)
        stone('WallFoot_%d' % i, fw + 0.1, 0.54, 0.36, x, 0.18)
    stone('WallKeystone', 0.3, 0.54, fw + 0.12, s0, spring + hw + fw / 2, 0.025)
    left, right = s0 - hw - fw - 0.05, s0 + hw + fw + 0.05
    stone('WallPlinth_0', left + wl + 0.04, 0.42, 0.3, (left - wl - 0.04) / 2, 0.15)
    stone('WallPlinth_1', wl + 0.04 - right, 0.42, 0.3, (right + wl + 0.04) / 2, 0.15)
    if 'bench' not in WITHOUT:
        for i, y in enumerate((-0.52, 0.52)):
            place('WallBenchBlock_%d' % i, L.box(0.42, 0.26, 0.38, 0.03), M['stone'], WALL @ T(0.45, -1.7 + y, 0.19), INTERIOR, 'interior', 'room')
        ob = place('WallBenchTop', L.slab_z(0.5, 1.6, 0.07, 0.03, 0.008), M['wood'], WALL @ T(0.45, -1.7, 0.415), INTERIOR, 'interior', 'room')
        box_uv(ob, 1.2)
        place('WallBenchCap', L.box(0.52, 0.12, 0.09, 0.012), M['lilac'], WALL @ T(0.45, -1.7 + 0.76, 0.415), INTERIOR, 'interior', 'room')
else:
    place('Wall', bm, M['plaster'], WALL @ Rz(pi / 2), ARCH, 'interior', 'room')
    place('WallBench', L.box(0.5, 1.5, 0.4, 0.014), M['plaster'], WALL @ T(0.45, -1.7, 0.2), INTERIOR, 'interior', 'room')
    ob = place('WallBenchTop', L.slab_z(0.54, 1.56, 0.035, 0.02, 0.005), M['wood'], WALL @ T(0.45, -1.7, 0.418), INTERIOR, 'interior', 'room')
    box_uv(ob, 1.2)

# ring light
RING = (DAIS[0], DAIS[1], 5.5)
L.new_obj('RingHousing', L.lathe([(2.35 + u, v) for u, v in L.rrect(0.07, 0.05, 0.02, 3)], 160, closed=True), ARCH, M['fine' if ARCHI else 'steel'], loc=RING, grp='structure')
L.new_obj('RingGlow', L.lathe([(2.325, -0.0262), (2.375, -0.0262)], 160, caps=False), ARCH, M['emit_cool'], loc=RING, grp='emit', recalc=False)
if ARCHI:
    # the adopted concept: the ring hangs from a slim arch of its own, by a stem and three arms
    pts = [arch(pi * k / 64, RING[1], -0.04) for k in range(65)]
    L.new_obj('RingArch', L.tube(pts, 0.03, 8), ARCH, M['fine'], grp='structure')
    top = arch_top(RING[0], -0.07)
    hub = 6.45
    L.new_obj('RingRose', L.lathe([(0, top), (0.17, top), (0.18, top - 0.02), (0.14, top - 0.06), (0.05, top - 0.1), (0.03, top - 0.2), (0, top - 0.2)], 32),
              ARCH, M['fine'], loc=(RING[0], RING[1], 0), grp='structure')
    L.new_obj('RingStem', L.tube([(RING[0], RING[1], top - 0.1), (RING[0], RING[1], hub)], 0.026, 10), ARCH, M['fine'], grp='structure')
    L.new_obj('RingHub', L.lathe([(0, hub + 0.1), (0.05, hub + 0.09), (0.085, hub + 0.03), (0.085, hub - 0.03), (0.05, hub - 0.08), (0, hub - 0.09)], 24),
              ARCH, M['fine'], loc=(RING[0], RING[1], 0), grp='structure')
    for k in range(3):
        a = k * 2.094 + 0.5
        d = Vector((cos(a), sin(a), 0))
        c = Vector((RING[0], RING[1], 0))
        arm = L.bezier(c + d * 0.05 + Vector((0, 0, hub)), c + d * 1.3 + Vector((0, 0, hub + 0.12)),
                       c + d * 2.3 + Vector((0, 0, hub - 0.25)), c + d * 2.35 + Vector((0, 0, RING[2] + 0.04)), 24)
        L.new_obj('RingArm_%d' % k, L.tube(arm, 0.02, 8), ARCH, M['fine'], grp='structure')
        L.new_obj('RingSocket_%d' % k, L.cyl(0.045, 0.09, 0.012, 16), ARCH, M['fine'],
                  loc=(c.x + d.x * 2.35, c.y + d.y * 2.35, RING[2] - 0.01), grp='structure')
else:
    for k in range(3):
        a = k * 2.094 + 0.5
        x, y = RING[0] + cos(a) * 2.35, RING[1] + sin(a) * 2.35
        L.new_obj('RingCable_%d' % k, L.tube([(x, y, RING[2]), (x, y, arch_top(x, -0.3))], 0.004, 5), ARCH, M['alu'], grp='structure')
L.empty('Light_ring', ARCH, loc=(RING[0], RING[1], RING[2] - 0.25))

# ---------------------------------------------------------------- interior
_lamp_model = None


def generated_lamp(name, x, y, height):
    """The lighthouse lamp. Its milky panes become a mesh of their own, lit like the other lamps."""
    global _lamp_model
    if _lamp_model is None:
        ob, _, image = G.import_model('floor-lamp', 'lamp', INTERIOR, texture=512)
        G.drop_specks(ob)
        G.fit(ob, height=1.0)
        centre, normal, rgb = G.face_table(ob, image)
        hsv = G.hsv(rgb)
        frame = (hsv[:, 0] > 0.42) & (hsv[:, 0] < 0.6) & (hsv[:, 1] > 0.15)
        panes = (centre[:, 2] > 0.775) & (centre[:, 2] < 0.862) & (np.abs(normal[:, 2]) < 0.3) & ~frame & (hsv[:, 2] > 0.6)
        glow = G.separate(ob, panes, 'GenLampGlow', INTERIOR, M['emit_warm'])
        G.reduce(ob, 3000)
        G.reduce(glow, 300)
        _lamp_model = (ob.data, glow.data)          # of unit height; each lamp is a scaled copy
        bpy.data.objects.remove(ob)
        bpy.data.objects.remove(glow)
    for template, suffix, grp in zip(_lamp_model, ('_Body', '_Glow'), ('interior', 'emit')):
        me = template.copy()
        me.name = name + suffix
        me.transform(Matrix.Scale(height, 4))
        o = bpy.data.objects.new(name + suffix, me)
        INTERIOR.objects.link(o)
        o.location = (x, y, 0)
        o['grp'], o['soft'] = grp, 1
        if grp == 'interior':
            o['ao'] = 'room'
    L.empty('Light_' + name, INTERIOR, loc=(x, y, 0.82 * height))


def floor_lamp(name, x, y, h=1.5):
    if 'floor-lamp' in GENERATED:
        generated_lamp(name, x, y, h + 0.32)
        return
    L.new_obj(name + '_Base', L.cyl(0.15, 0.022, 0.006, 48), INTERIOR, M['alu'], loc=(x, y, 0), grp='interior', ao='room')
    L.new_obj(name + '_Stem', L.tube([(x, y, 0.02), (x, y, h)], 0.011, 10), INTERIOR, M['alu'], grp='interior')
    L.new_obj(name + '_Collar', L.cyl(0.035, 0.03, 0.006, 24), INTERIOR, M['champagne'], loc=(x, y, h - 0.01), grp='interior')
    L.new_obj(name + '_Globe', L.sphere(0.16, 40, 20), INTERIOR, M['frost'], loc=(x, y, h + 0.16), grp='glass_solid', soft=True)
    L.new_obj(name + '_Bulb', L.sphere(0.055, 20, 10), INTERIOR, M['emit_warm'], loc=(x, y, h + 0.16), grp='emit', soft=True)
    L.empty('Light_' + name, INTERIOR, loc=(x, y, h + 0.16))


floor_lamp('lampA', -6.7, 3.9, 1.55)
floor_lamp('lampB', *((5.3, -3.6) if 'floor-lamp' in GENERATED and 'daybed' in GENERATED else (5.0, -4.3)), 1.35)   # clear of the daybed's shell

def band(radius, width, thick):
    """A ring with a flat, band-like section, lying in the XY plane."""
    r0, r1, h = radius - thick / 2, radius + thick / 2, width / 2
    bm = L.lathe([(r0, -h), (r1, -h), (r1, h), (r0, h)], 72, closed=True)
    L.bevel(bm, bm.edges[:], min(width, thick) * 0.22, 2)
    return bm


def armillary(x, y):
    """The armillary sphere of the adopted concept: two broad brass rings about a lamp, on a drum. It replaces
    the light orbs and carries the light of the largest one."""
    at = T(x, y, 0) @ Rz(-0.35)
    c = 1.04                                # height of the centre

    def brass(name, bm, m, ao='room'):
        place('Armillary' + name, bm, M['brass'], at @ m, INTERIOR, 'interior', ao, angle=50)

    brass('Plinth', L.lathe([(0, 0), (0.3, 0), (0.31, 0.02), (0.3, 0.05), (0.27, 0.06), (0, 0.06)], 48), T())
    place('ArmillaryDrum', L.cyl(0.265, 0.36, 0.02, 48), M['sage'], at @ T(0, 0, 0.06), INTERIOR, 'interior', 'room')
    brass('Cap', L.lathe([(0, 0.42), (0.28, 0.42), (0.29, 0.44), (0.28, 0.47), (0.18, 0.49), (0.1, 0.52), (0.07, 0.58), (0.06, 0.66),
                          (0.085, 0.72), (0.13, 0.76), (0.15, 0.775), (0, 0.775)], 48), T())
    brass('RingOuter', band(0.5, 0.1, 0.04), T(0, 0, c) @ Rx(pi / 2))
    tilt = T(0, 0, c) @ Ry(radians(-18)) @ Rx(radians(8))
    brass('RingInner', band(0.42, 0.085, 0.036), tilt)
    for i, side in enumerate((-1, 1)):
        brass('Pivot_%d' % i, L.cyl(0.075, 0.07, 0.014, 28), tilt @ T(side * 0.46, 0, 0) @ Ry(side * pi / 2) @ T(0, 0, -0.035), None)
    brass('Yoke', L.box(0.2, 0.14, 0.09, 0.02), T(0, 0, 0.535))
    place('ArmillaryGlobe', L.sphere(0.25, 40, 20), M['frost'], at @ T(0, 0, c), INTERIOR, 'glass_solid', soft=True)
    place('ArmillaryBulb', L.sphere(0.08, 20, 10), M['emit_warm'], at @ T(0, 0, c), INTERIOR, 'emit', soft=True)
    L.empty('Light_orb0', INTERIOR, loc=(x, y, c))


if 'armillary' in GENERATED:
    # far enough back to show small between the TOOL and the LAB signposts, as seen from the lobby
    armillary(4.86, 9.0)
else:
    ORB_X = 0.0     # they were once moved clear of the signpost of EXPERIMENT, which now stands beside its terminal
    for i, (x, y, r) in enumerate(((3.2 + ORB_X, 3.9, 0.3), (3.85 + ORB_X, 3.3, 0.17), (2.75 + ORB_X, 3.25, 0.11))):
        L.new_obj('Orb_%d' % i, L.sphere(r, 48, 24), INTERIOR, M['glass'], loc=(x, y, r + 0.012), grp='glass_solid', soft=True)
        L.new_obj('OrbCore_%d' % i, L.sphere(r * 0.26, 20, 10), INTERIOR, M['emit_warm'], loc=(x, y, r + 0.012), grp='emit', soft=True)
        L.new_obj('OrbFoot_%d' % i, L.torus(r * 0.42, 0.012, 48, 8), INTERIOR, M['champagne'], loc=(x, y, 0.012), grp='interior')
        L.empty('Light_orb%d' % i, INTERIOR, loc=(x, y, r + 0.012))


def soft_box(w, d, h, b=0.04):
    return L.box(w, d, h, b, 1)


# round daybed in the foreground: seen from above, it frames the lower right of the view
SOFA = T(3.15, -4.9, 0)


def generated_daybed():
    """The shell daybed with its two cushions and folded throw. The model's open side is +X."""
    base = SOFA @ Rz(DAYBED_YAW)
    ob, _, _ = G.import_model('daybed', 'body', INTERIOR, rough=0.85)
    G.drop_specks(ob)
    G.fit(ob, depth=1.9)
    G.reduce(ob, 9000)
    ob.name = ob.data.name = 'Daybed'
    ob.matrix_world = base
    ob['grp'], ob['ao'] = 'interior', 'room'
    parts, _, _ = G.import_model('daybed', 'parts', INTERIOR, texture=512, rough=0.9)
    seat = 0.41
    # laid out in the model as: large cushion, small cushion, throw
    spots = (T(-0.42, 0.22, seat + 0.2) @ Rz(0.25) @ Ry(radians(58)),
             T(-0.12, -0.1, seat + 0.1) @ Rz(-0.2) @ Ry(radians(32)),
             T(0.4, -0.38, seat) @ Rz(0.5))
    for cushion, spot, name in zip(G.split_along(parts, 1, 3, INTERIOR), spots, ('DaybedCushionA', 'DaybedCushionB', 'DaybedThrow')):
        G.fit(cushion, scale=1.6)
        G.reduce(cushion, 1500)
        cushion.name = cushion.data.name = name
        cushion.matrix_world = base @ spot
        cushion['grp'], cushion['ao'] = 'interior', 'room'


DAYBED_YAW = radians(-140)
if 'daybed' in GENERATED:
    generated_daybed()
else:
    place('DaybedPlinth', L.cyl(0.98, 0.07, 0.006, 72), M['rubber'], SOFA, INTERIOR, 'interior', 'room')
    place('DaybedBase', L.cyl(1.1, 0.15, 0.02, 96), M['plaster'], SOFA @ T(0, 0, 0.07), INTERIOR, 'interior', 'room')
    place('DaybedCushion', L.cyl(1.06, 0.2, 0.085, 96), M['fabric'], SOFA @ T(0, 0, 0.22), INTERIOR, 'interior', 'room', soft=True)
    place('DaybedPillowA', soft_box(0.5, 0.46, 0.15, 0.05), M['fabric_dark'], SOFA @ T(-0.3, 0.42, 0.49) @ Rz(0.5) @ Rx(0.12), INTERIOR, 'interior', 'room', subsurf=2)
    place('DaybedPillowB', soft_box(0.42, 0.4, 0.13, 0.05), M['fabric'], SOFA @ T(0.12, 0.55, 0.5) @ Rz(-0.25) @ Rx(-0.2), INTERIOR, 'interior', 'room', subsurf=2)

# side table with glass books and a cup
TABLE = SOFA @ T(-1.5, -0.25, 0)
if 'side-table' in GENERATED:
    # the adopted concept: one thick leg flaring to a round foot and to a plate under a thick top
    leg = [(0, 0), (0.2, 0), (0.215, 0.018), (0.212, 0.04), (0.17, 0.06), (0.1, 0.075), (0.08, 0.1), (0.062, 0.2), (0.058, 0.3), (0.072, 0.37),
           (0.13, 0.415), (0.24, 0.432), (0.262, 0.44), (0.262, 0.456), (0, 0.456)]
    place('SideTableLeg', L.lathe(leg, 48), M['cream'], TABLE, INTERIOR, 'interior', 'room', angle=50)
    band = [(0.07, 0.078), (0.094, 0.078), (0.099, 0.094), (0.094, 0.11), (0.07, 0.11)]
    place('SideTableBand', L.lathe(band, 48), M['mint'], TABLE, INTERIOR, 'interior', angle=50)
    ob = place('SideTableTop', L.cyl(0.3, 0.05, 0.014, 56), M['wood'], TABLE @ T(0, 0, 0.454), INTERIOR, 'interior', 'room')
else:
    place('SideTableBase', L.cyl(0.17, 0.016, 0.005, 40), M['alu'], TABLE, INTERIOR, 'interior', 'room')
    place('SideTableStem', L.tube([(0, 0, 0.016), (0, 0, 0.48)], 0.013, 10), M['alu'], TABLE, INTERIOR, 'interior')
    ob = place('SideTableTop', L.cyl(0.27, 0.024, 0.006, 56), M['wood'], TABLE @ T(0, 0, 0.48), INTERIOR, 'interior', 'room')
box_uv(ob, 1.6)
for i, hgt in enumerate((0.21, 0.25, 0.18, 0.23, 0.2)):
    lean = Ry(-0.26) if i == 4 else Matrix.Identity(4)
    place('Book_%d' % i, L.box(0.03, 0.15, hgt, 0.003), BOOKS[i], TABLE @ T(-0.1 + i * 0.034 + (0.03 if i == 4 else 0), 0.02, 0.504 + hgt / 2) @ lean, INTERIOR, 'glass_solid')
cup = [(0, 0), (0.03, 0), (0.036, 0.004), (0.04, 0.075), (0.036, 0.075), (0.032, 0.008), (0, 0.008)]
place('Cup', L.lathe(cup, 32), M['ceramic'], TABLE @ T(0.12, -0.09, 0.504), INTERIOR, 'interior')

# sheer curtain on the right, gathered by a tie-back
CUR_C = Vector((6.3, 0.6, 0.0))
CUR_W = Vector((0.276, -0.961, 0.0))       # along the rail
CUR_N = Vector((0.961, 0.276, 0.0))        # fold direction
CW, CTOP, CBOT = 5.0, 5.5, 0.04
bm = bmesh.new()
uvl = bm.loops.layers.uv.new('UVMap')
NU, NV = 150, 72
rows = []
for j in range(NV + 1):
    k = j / NV
    gather = 1 - 0.7 * exp(-((k - 0.6) / 0.2) ** 2) - 0.08 * k
    kk = min(1.0, k / 0.6)
    shift = 1.45 * kk * kk * (3 - 2 * kk)
    row = []
    for i in range(NU + 1):
        u = i / NU
        along = (u - 0.5) * CW * gather + shift
        fold = sin(u * 2 * pi * 13 + 1.4 * sin(k * 4.0)) * (0.045 + 0.05 * k) * sqrt(gather)
        fold += 0.03 * sin(u * 2 * pi * 3.5 + k * 2.0)
        p = CUR_C + CUR_W * along + CUR_N * fold + Vector((0, 0, CTOP + (CBOT - CTOP) * k))
        row.append((bm.verts.new(p), (u, 1 - k)))
    rows.append(row)
for j in range(NV):
    for i in range(NU):
        corners = (rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i])
        f = bm.faces.new([c[0] for c in corners])
        for loop, c in zip(f.loops, corners):
            loop[uvl].uv = c[1]
L.new_obj('Curtain', bm, INTERIOR, M['curtain'], grp='curtain', soft=True, recalc=False)
rail = [CUR_C + CUR_W * ((u - 0.5) * CW * 0.94) + Vector((0, 0, CTOP + 0.03)) for u in (0, 1)]
L.new_obj('CurtainRail', L.tube(rail, 0.012, 10), INTERIOR, M['alu'], grp='structure')

# ---------------------------------------------------------------- plants
def leaf_object(name, leaves, materials, grp='plants'):
    bm = bmesh.new()
    for origin, direction, up, length, width, mi in leaves:
        for f in L.add_leaf(bm, origin, direction, up, length, width):
            f.material_index = mi
    return L.new_obj(name, bm, PLANTS, materials, grp=grp, angle=80, recalc=False)


def scattered(asset, name, faces, texture=512):
    """One generated model, cut down to `faces` triangles, to be set out many times. Returns its mesh, of unit
    height, standing on z=0 and centred there."""
    ob, _, _ = G.import_model(asset, asset, PLANTS, texture=texture, rough=0.8)
    G.drop_specks(ob, 0.01)
    G.fit(ob, height=1.0)
    G.reduce(ob, faces, angle=80.0)      # shaded soft: fewer vertices are doubled, and it is set out many times
    me = ob.data
    me.name = name
    bpy.data.objects.remove(ob)
    return me


def scatter(me, name, matrix):
    o = bpy.data.objects.new(name, me.copy())
    PLANTS.objects.link(o)
    o.data.transform(matrix)
    o['grp'], o['soft'] = 'plants', 1
    return o


def generated_vines():
    """The hanging vines: one generated strand with clusters of leaves, hung 12 times at different lengths."""
    me = scattered('vine', 'Vine', 700)
    co = np.empty(len(me.vertices) * 3, dtype=np.float32)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    tip = co[co[:, 2] > 0.96]                       # the strand hangs from the cut end of its stem
    me.transform(Matrix.Translation((-tip[:, 0].mean(), -tip[:, 1].mean(), -1.0)))
    for i in range(22):
        # hung to the right of the panel at the upper left of the lobby's screen: the further back, the further
        # round the vault a strand may hang. Every strand draws its numbers, so that what follows does not change.
        # The strands are spread evenly from front to back, and end above the coping of the wall behind them.
        u, v = (rng.uniform(113, 148) - 113) / 35, (rng.uniform(0.3, 7.6) - 0.3) / 7.3
        y = 3.0 + 6.5 * (min(i, 11) + v) / 12
        top = Vector(arch(radians(113 + u * (1.5 + (y - 3.0) * 2.0)), y, -0.08))
        turn, length = rng.uniform(0, 2 * pi), 1.4 + (rng.uniform(1.6, 3.8) - 1.6) / 2.2 * 1.4
        if i < 12:
            scatter(me, 'Vine_%d' % i, Matrix.Translation(top) @ Rz(turn) @ Matrix.Scale(length, 4))
    bpy.data.meshes.remove(me)


if 'vine' in GENERATED:
    generated_vines()
else:
    # hanging vines from the upper left of the vault
    stems = bmesh.new()
    vine_leaves = []
    for i in range(36):
        t = radians(rng.uniform(113, 148))
        y = rng.uniform(0.3, 7.6)
        top = Vector(arch(t, y, -0.08))
        length = rng.uniform(1.1, 3.9)
        ph = rng.uniform(0, 6.28)
        pts = []
        n = int(length / 0.12) + 2
        for k in range(n):
            d = k / (n - 1) * length
            pts.append(top + Vector((sin(d * 2.2 + ph) * 0.035 * d, cos(d * 1.7 + ph) * 0.03 * d, -d)))
        L.join_bm(stems, L.tube(pts, 0.0035, 3))
        d = 0.18
        while d < length:
            k = d / length * (n - 1)
            p = pts[int(k)].lerp(pts[min(n - 1, int(k) + 1)], k - int(k))
            a = rng.uniform(0, 6.28)
            size = rng.uniform(0.1, 0.17) * (1.0 - 0.3 * d / length)
            direction = Vector((cos(a), sin(a), rng.uniform(-0.9, -0.2)))
            vine_leaves.append((p, direction, (0, 0, 1), size, size * 0.66, rng.randrange(3)))
            d += rng.uniform(0.035, 0.075)
    L.new_obj('VineStems', stems, PLANTS, M['stem'], grp='plants')
    leaf_object('VineLeaves', vine_leaves, [M['leaf_a'], M['leaf_b'], M['leaf_c']])

TREE = Vector((-6.0, 2.2, 0.0))


def generated_tree():
    """The fruit tree in its pot, one generated model. Its foliage is solid clumps, not single leaves.
    The model is broadest seen from its front (+X), so that side is turned to the lobby."""
    ob, _, _ = G.import_model('tree', 'tree', PLANTS, rough=0.8)
    G.drop_specks(ob, 0.01)
    G.fit(ob, height=2.9)
    co = np.empty(len(ob.data.vertices) * 3, dtype=np.float32)
    ob.data.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    foot = co[co[:, 2] < 0.3]                       # the crown leans, so the pot is what is centred
    ob.data.transform(Matrix.Translation((-(foot[:, 0].min() + foot[:, 0].max()) / 2, -(foot[:, 1].min() + foot[:, 1].max()) / 2, 0)))
    G.reduce(ob, 14000)
    ob.name = ob.data.name = 'Tree'
    ob.matrix_world = Matrix.Translation(TREE) @ Rz(radians(-57))
    ob['grp'], ob['ao'] = 'interior', 'room'


if 'tree' in GENERATED:
    generated_tree()
else:
    # olive tree in a ceramic pot
    pot = [(0, 0), (0.2, 0), (0.225, 0.012), (0.3, 0.5), (0.31, 0.53), (0.285, 0.53), (0.275, 0.5), (0.27, 0.47), (0, 0.47)]
    L.new_obj('TreePot', L.lathe(pot, 56), PLANTS, M['pot'], loc=TREE, grp='interior', ao='room')
    L.new_obj('TreeSoil', L.cyl(0.268, 0.01, 0.002, 40), PLANTS, M['soil'], loc=TREE + Vector((0, 0, 0.462)), grp='interior')
    trunk = L.bezier(TREE + Vector((0, 0, 0.46)), TREE + Vector((0.1, 0.02, 1.1)), TREE + Vector((-0.12, 0.05, 1.7)), TREE + Vector((0.06, 0.0, 2.45)), 24)
    wood = L.tube(trunk, 0.05, 10, taper=lambda u: 1.0 - 0.62 * u)
    tree_leaves = []
    for i in range(9):
        start = trunk[rng.randrange(12, 24)]
        a = i * 0.7 + rng.uniform(-0.2, 0.2)
        reach = rng.uniform(0.55, 0.95)
        end = start + Vector((cos(a) * reach, sin(a) * reach, rng.uniform(0.25, 0.75)))
        mid = start.lerp(end, 0.5) + Vector((0, 0, 0.22))
        branch = L.bezier(start, start.lerp(mid, 0.6), mid, end, 12)
        L.join_bm(wood, L.tube(branch, 0.016, 6, taper=lambda u: 1.0 - 0.7 * u))
        for k in range(150):
            u = rng.uniform(0.2, 1.0)
            spread = 0.07 + 0.12 * u
            p = branch[int(u * 12)] + Vector((rng.uniform(-spread, spread), rng.uniform(-spread, spread), rng.uniform(-spread, spread * 1.2)))
            direction = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.3, 0.9)))
            size = rng.uniform(0.12, 0.2)
            tree_leaves.append((p, direction, (0, 0, 1), size, size * 0.32, rng.randrange(2)))
    L.new_obj('TreeWood', wood, PLANTS, M['bark'], grp='plants')
    leaf_object('TreeLeaves', tree_leaves, [M['olive_a'], M['olive_b']])

def tuft(r):
    """One tuft of the adopted concept, of unit height: thick arching blades around three ears on their stalks."""
    bm = bmesh.new()
    for b in range(11):
        a = b * 2 * pi / 11 + r.uniform(-0.25, 0.25)
        h, bend = r.uniform(0.42, 0.7), r.uniform(0.45, 0.95)
        out, side = Vector((cos(a), sin(a), 0)), Vector((-sin(a), cos(a), 0))
        pts = [out * (0.03 + bend * h * u * u) + Vector((0, 0, h * (u - 0.35 * bend * u ** 3))) for u in (0, 0.25, 0.5, 0.75, 1)]
        blade = L.sweep(pts, [(0, -0.07), (0, 0.07), (0.03, 0)], fixed_b=side, scale=lambda u: (0.5 + 2.2 * u * (1 - u)) * (1 - u ** 3) + 0.04)
        for f in blade.faces:
            f.material_index = b % 2
        L.join_bm(bm, blade)
    for i in range(3):
        a = i * 2 * pi / 3 + r.uniform(-0.4, 0.4)
        lean = 0.05 if i == 0 else r.uniform(0.14, 0.22)
        top = 0.72 if i == 0 else r.uniform(0.56, 0.64)       # the middle ear stands tallest
        out = Vector((cos(a), sin(a), 0))
        end = out * lean + Vector((0, 0, top))
        stalk = L.tube([(0, 0, 0), out * (lean * 0.25) + Vector((0, 0, top * 0.5)), end], 0.012, 3)
        for f in stalk.faces:
            f.material_index = 1
        L.join_bm(bm, stalk)
        axis = (out * (lean * 1.5) + Vector((0, 0, 1))).normalized()
        u = axis.cross(Vector((0, 1, 0))).normalized()
        v = axis.cross(u)
        ear = bmesh.new()
        length, rad = 0.28, 0.056
        foot, tip = ear.verts.new(end - axis * 0.01), ear.verts.new(end + axis * length)
        rings = [[ear.verts.new(end + axis * (length * t) + (u * cos(k * 2 * pi / 5 + t) + v * sin(k * 2 * pi / 5 + t)) * (rad * w)) for k in range(5)]
                 for t, w in ((0.3, 1.0), (0.68, 0.74))]
        for k in range(5):
            j = (k + 1) % 5
            ear.faces.new((foot, rings[0][j], rings[0][k]))
            ear.faces.new((rings[0][k], rings[0][j], rings[1][j], rings[1][k]))
            ear.faces.new((rings[1][k], rings[1][j], tip))
        for f in ear.faces:
            f.material_index = 2
        L.join_bm(bm, ear)
    return bm


def concept_grass():
    """The planter grass, modelled here from the adopted concept: 14 tufts along each strip."""
    r = random.Random(42)
    bm = bmesh.new()
    for x, y in PLANTERS:
        for i in range(14):
            at = (x + r.uniform(-0.08, 0.08), y - 2.1 + 4.2 * (i + r.uniform(0.2, 0.8)) / 14, Z0 + 0.025)
            L.join_bm(bm, tuft(r), Matrix.Translation(at) @ Rz(r.uniform(0, 2 * pi)) @ Matrix.Scale(r.uniform(0.34, 0.56), 4))
    L.new_obj('Grass', bm, PLANTS, [M['blade_a'], M['blade_b'], M['ear']], grp='plants', angle=80)


if 'grass' in GENERATED:
    concept_grass()
else:
    # grass tufts in the planter strips
    bm = bmesh.new()
    for x, y in PLANTERS:
        for i in range(22):
            base = Vector((x + rng.uniform(-0.18, 0.18), y + rng.uniform(-2.2, 2.2), Z0 + 0.027))
            for b in range(11):
                a = rng.uniform(0, 6.28)
                h = rng.uniform(0.22, 0.52)
                bend = rng.uniform(0.15, 0.55)
                d = Vector((cos(a), sin(a), 0))
                side = Vector((-sin(a), cos(a), 0))
                prev = None
                for k in range(5):
                    u = k / 4
                    c = base + d * (bend * u * u * h) + Vector((0, 0, h * (u - 0.25 * u * u)))
                    w = 0.011 * (1 - u) + 0.0008
                    cur = (bm.verts.new(c - side * w), bm.verts.new(c + side * w))
                    if prev:
                        f = bm.faces.new((prev[0], prev[1], cur[1], cur[0]))
                        f.material_index = rng.randrange(2)
                    prev = cur
    L.new_obj('Grass', bm, PLANTS, [M['leaf_a'], M['leaf_c']], grp='plants', angle=80, recalc=False)

# ---------------------------------------------------------------- terminals
def keyboard(key, root, grp, x, y, z, yaw=0.0):
    """Slim keyboard: metal tray, sculpted key grid, one accent-coloured key."""
    kb = L.empty('Keyboard_' + key, TERMS, loc=(x, y, z), rot=(0, 0, yaw), parent=root)
    L.new_obj('KbTray_' + key, L.slab_z(0.43, 0.15, 0.011, 0.014, 0.003), TERMS, M['alu'], loc=(0, 0, 0.0055), parent=kb, grp=grp, ao='terms')
    pitch, size, kh = 0.0265, 0.0225, 0.0065
    bm = bmesh.new()
    accent = bmesh.new()
    for row in range(5):
        col = 0
        while col < 15:
            span = 1
            if row == 0 and col == 5:
                span = 5                       # space bar
            elif col == 14 and row in (1, 2):
                span = 1
            w = size + pitch * (span - 1)
            cx = (col + span / 2 - 7.5) * pitch
            cy = (row - 2) * pitch
            target = accent if (row == 2 and col == 14) else bm
            bmesh.ops.create_cube(target, size=1.0, matrix=Matrix.Translation((cx, cy, 0.011 + kh / 2)) @ Matrix.Diagonal((w, size, kh, 1.0)))
            col += span
    L.bevel(bm, bm.edges[:], 0.0022, 1)
    L.bevel(accent, accent.edges[:], 0.0022, 1)
    L.new_obj('KbKeys_' + key, bm, TERMS, M['keycap'], parent=kb, grp=grp, ao='terms')
    L.new_obj('KbAccent_' + key, accent, TERMS, M['accent_' + key], parent=kb, grp=grp)
    return kb


def nameplate(key, root, grp, x, y, z, yaw=0.0):
    """Tilted metal plate with the category engraved on it."""
    np_root = L.empty('Nameplate_' + key, TERMS, loc=(x, y, z), rot=(0, 0, yaw), parent=root)
    w = 0.05 + 0.0165 * len(LABEL[key])
    tilt = L.empty('NameplateTilt_' + key, TERMS, loc=(0, 0, 0.028), rot=(-0.42, 0, 0), parent=np_root)
    L.new_obj('PlateFoot_' + key, L.slab_z(w * 0.7, 0.04, 0.006, 0.006, 0.0015), TERMS, M['alu'], loc=(0, 0.012, 0.003), parent=np_root, grp=grp)
    L.new_obj('Plate_' + key, L.slab_y(w, 0.046, 0.004, 0.006, 0.001), TERMS, M['ceramic'], parent=tilt, grp=grp)
    L.text('PlateText_' + key, LABEL[key], 0.017, TERMS, M['ink'], loc=(0, -0.0022, 0), parent=tilt, grp=grp)


def waymark(key, root, grp, x, y, yaw=0.0):
    """The signpost of the adopted concept: a broad board on a thick timber post, rimmed in the accent colour.
    The lettering is sized to the board, so that the short names are as large as the board allows."""
    s = SIGN_SCALE.get(key, 1.0)
    grp = 'term_sign-' + key        # a mesh of its own, so that the lobby can put it away (room.js)
    sp = L.empty('Sign_' + key, TERMS, loc=(x, y, 0), rot=(0, 0, yaw), parent=root)
    sp.scale = (s, s, s)
    W, H, D, mid = 0.66, 0.27, 0.1, 1.0
    # a round porcelain foot with a brass collar, after the dais and the inlay of the floor
    L.new_obj('SignBase_' + key, L.lathe([(0.19, 0), (0.19, 0.022), (0.175, 0.04), (0.1, 0.058), (0.075, 0.062), (0, 0.062)], 40), TERMS,
              M['satin'], parent=sp, grp=grp, ao='terms', angle=50)
    L.new_obj('SignCollar_' + key, L.cyl(0.07, 0.03, 0.006, 32), TERMS, M['brass'], loc=(0, 0, 0.058), parent=sp, grp=grp)
    ob = L.new_obj('SignPost_' + key, L.box(0.085, 0.085, 1.17, 0.02, 3), TERMS, M['wood'], loc=(0, 0, 0.645), parent=sp, grp=grp, ao='terms')
    box_uv(ob, 0.9)
    L.new_obj('SignRim_' + key, L.slab_y(W, H, D, 0.075, 0.016), TERMS, M['accent_' + key], loc=(0, 0, mid), parent=sp, grp=grp, ao='terms')
    # the face is lit from within after dusk (room.js), so that the name stays readable at night
    L.new_obj('SignPlate_' + key, L.slab_y(W - 0.06, H - 0.06, 0.012, 0.05, 0.004), TERMS, M['sign_face'], loc=(0, -D / 2 - 0.002, mid), parent=sp, grp=grp)
    text = L.text('SignText_' + key, LABEL[key], 0.1, TERMS, M['sign_ink'], loc=(0, -D / 2 - 0.0085, mid), parent=sp, grp=grp, spacing=1.15)
    bpy.context.view_layer.update()
    text.data.size *= min(1.25, (W - 0.15) / (text.dimensions.x / s))
    # a crest over the board, with the mark of its category in the colour of the lettering
    zc, front = mid + H / 2 + 0.075, -D / 2 - 0.008
    L.new_obj('SignCrest_' + key, L.cyl(0.092, D + 0.008, 0.012, 40), TERMS, M['accent_' + key], loc=(0, D / 2, zc), rot=(pi / 2, 0, 0), parent=sp, grp=grp)
    L.new_obj('SignCrestFace_' + key, L.cyl(0.072, 0.006, 0.002, 40), TERMS, M['sign_face'], loc=(0, front, zc), rot=(pi / 2, 0, 0), parent=sp, grp=grp)
    mark = dict(loc=(0, front - 0.011, zc), parent=sp, grp=grp)
    if key == 'game':          # a game pad: its cross and a button
        L.new_obj('SignMark_' + key, L.prism_y(L.rrect(0.112, 0.064, 0.032, 8), 0.012)[0], TERMS, M['sign_ink'], **mark)
        a, e = 0.0055, 0.017
        pts = [(a, e), (-a, e), (-a, a), (-e, a), (-e, -a), (-a, -a), (-a, -e), (a, -e), (a, -a), (e, -a), (e, a), (a, a)]
        L.new_obj('SignMarkCross_' + key, L.prism_y(pts, 0.004)[0], TERMS, M['sign_face'], loc=(-0.027, front - 0.018, zc), parent=sp, grp=grp)
        L.new_obj('SignMarkKey_' + key, L.cyl(0.0095, 0.004, 0.001, 20), TERMS, M['sign_face'], loc=(0.029, front - 0.016, zc), rot=(pi / 2, 0, 0), parent=sp, grp=grp)
    elif key == 'tool':        # the brackets of code, as on the navigation of the site
        text = L.text('SignMark_' + key, '</>', 0.07, TERMS, M['sign_ink'], loc=(0, front - 0.0065, zc), parent=sp, grp=grp, spacing=1.0)
        bpy.context.view_layer.update()
        text.data.offset = 0.0035      # heavier strokes: the thin glyphs were lost at the distance of the lobby
        bpy.context.view_layer.update()
        text.data.size *= 0.1 / (text.dimensions.x / s)
    elif key == 'experiment':  # a flask
        pts = [(-0.017, 0.05), (-0.017, 0.042), (-0.011, 0.042), (-0.011, 0.012), (-0.046, -0.034), (-0.04, -0.046), (0.04, -0.046),
               (0.046, -0.034), (0.011, 0.012), (0.011, 0.042), (0.017, 0.042), (0.017, 0.05)]
        L.new_obj('SignMark_' + key, L.prism_y(pts, 0.012)[0], TERMS, M['sign_ink'], **mark)
    else:                      # the play mark
        pts = [(-0.03, 0.046), (-0.03, -0.046), (0.05, 0)]
        L.new_obj('SignMark_' + key, L.prism_y(pts, 0.012)[0], TERMS, M['sign_ink'], **mark)


def signpost(key, root, grp, x, y, yaw=0.0):
    """Gallery-style placard on a slim post: the category can be read from across the room."""
    if 'signpost' in GENERATED:
        waymark(key, root, grp, x, y, yaw)
        return
    sp = L.empty('Sign_' + key, TERMS, loc=(x, y, 0), rot=(0, 0, yaw), parent=root)
    w = 0.16 + 0.05 * len(LABEL[key])
    L.new_obj('SignBase_' + key, L.cyl(0.13, 0.014, 0.004, 40), TERMS, M['alu'], parent=sp, grp=grp, ao='terms')
    L.new_obj('SignPost_' + key, L.tube([(0, 0, 0.014), (0, 0, 0.96)], 0.009, 10), TERMS, M['alu'], parent=sp, grp=grp)
    tilt = L.empty('SignTilt_' + key, TERMS, loc=(0, -0.012, 1.0), rot=(-0.3, 0, 0), parent=sp)
    L.new_obj('SignPlate_' + key, L.slab_y(w, 0.13, 0.009, 0.014, 0.002), TERMS, M['ceramic'], parent=tilt, grp=grp)
    L.new_obj('SignRule_' + key, L.box(w - 0.06, 0.001, 0.0022, 0.0004, 1), TERMS, M['accent_' + key], loc=(0, -0.0048, -0.043), parent=tilt, grp=grp)
    L.text('SignText_' + key, LABEL[key], 0.056, TERMS, M['ink'], loc=(0, -0.0048, 0.006), parent=tilt, grp=grp, spacing=1.2)


def pedestal(key, root, grp, x, y, z, neck):
    """Weighted base that flares into a slim neck, with a ball joint on top."""
    prof = [(0, 0), (0.19, 0), (0.196, 0.005), (0.19, 0.013), (0.12, 0.019), (0.06, 0.03), (0.036, 0.055), (0.03, 0.09), (0.03, neck), (0, neck)]
    L.new_obj('StandBase_' + key, L.lathe(prof, 56), TERMS, M['ceramic'], loc=(x, y, z), parent=root, grp=grp, ao='terms', angle=50)
    L.new_obj('StandJoint_' + key, L.sphere(0.04, 24, 12), TERMS, M['alu'], loc=(x, y, z + neck + 0.02), parent=root, grp=grp, soft=True)


def display(key, root, grp, loc, tilt, W, H, chin, depth, radius=0.04):
    """Front of a terminal: ceramic frame, dark gasket, screen, chin with lettering and controls.

    Returns the head empty and (screen width, height, vertical offset).
    """
    head = L.empty('Head_' + key, TERMS, loc=loc, rot=(-tilt, 0, 0), parent=root)
    L.new_obj('Frame_' + key, L.slab_y(W, H, depth, radius, 0.006, 8), TERMS, M['ceramic'], parent=head, grp=grp, ao='terms')
    bz = 0.016
    sw, sh = W - 2 * bz, H - chin - bz
    zc = (chin - bz) / 2
    front = -depth / 2
    L.new_obj('Gasket_' + key, L.slab_y(sw + 0.007, sh + 0.007, 0.004, 0.02, 0.0012, 6), TERMS, M['rubber'], loc=(0, front - 0.0012, zc), parent=head, grp=grp)
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new('UVMap')
    pts = L.rrect(sw, sh, 0.017, 6)
    f = bm.faces.new([bm.verts.new((x, 0, z)) for x, z in pts])
    for loop, (x, z) in zip(f.loops, pts):
        loop[uvl].uv = (x / sw + 0.5, z / sh + 0.5)
    scr = L.new_obj('Screen_' + key, bm, TERMS, M['screen_' + key], loc=(0, front - 0.0036, zc), parent=head, grp='screen', recalc=False)
    if scr.data.polygons[0].normal.y > 0:
        scr.data.flip_normals()
    zchin = -H / 2 + chin / 2 + 0.002
    L.text('Label_' + key, LABEL[key], 0.017, TERMS, M['ink'], loc=(-W / 2 + 0.03, front - 0.0002, zchin), parent=head, grp=grp, align='LEFT', spacing=1.25)
    L.new_obj('Dial_' + key, L.cyl(0.011, 0.007, 0.0015, 28), TERMS, M['alu'], loc=(W / 2 - 0.04, front, zchin), rot=(pi / 2, 0, 0), parent=head, grp=grp)
    for i in range(2):
        L.new_obj('Button_%s_%d' % (key, i), L.cyl(0.0042, 0.003, 0.0008, 16), TERMS, M['rubber'], loc=(W / 2 - 0.075 - i * 0.02, front, zchin), rot=(pi / 2, 0, 0), parent=head, grp=grp)
    L.new_obj('Led_' + key, L.cyl(0.0026, 0.0015, 0.0004, 12), TERMS, M['core_' + key], loc=(W / 2 - 0.122, front, zchin), rot=(pi / 2, 0, 0), parent=head, grp='emit')
    return head, (sw, sh, zc)


def crt_back(key, head, grp, W, H, depth, length=0.24, shrink=0.42):
    """Translucent housing that tapers back like a tube monitor; the core light shows through."""
    loops = []
    for t in (0.0, 0.18, 0.4, 0.62, 0.82, 1.0):
        s = 1 - shrink * t * t
        loops.append([(x, depth / 2 + length * t, z + 0.01 * t) for x, z in L.rrect(W * 0.94 * s, H * 0.94 * s, 0.05 * s + 0.01, 8)])
    L.new_obj('Back_' + key, L.loft(loops, cap_start=False), TERMS, M['tint_' + key], parent=head, grp='glass_solid', angle=60)
    L.new_obj('Core_' + key, L.cyl(0.026, 0.16, 0.012, 20), TERMS, M['core_' + key], loc=(-0.08, depth / 2 + length * 0.45, 0), rot=(0, pi / 2, 0), parent=head, grp='emit')
    for i in range(5):
        L.new_obj('Fin_%s_%d' % (key, i), L.box(0.004, 0.09, 0.11, 0.001, 1), TERMS, M['alu'], loc=(-0.06 + i * 0.03, depth / 2 + length * 0.45, -0.06), parent=head, grp=grp)


ACCENT_HUES = {
    'teal': lambda h: (h[:, 0] > 0.42) & (h[:, 0] < 0.56) & (h[:, 1] > 0.35),
    'blue': lambda h: (h[:, 0] > 0.56) & (h[:, 0] < 0.70) & (h[:, 1] > 0.6) & (h[:, 2] > 0.5),
    'yellow': lambda h: (h[:, 0] > 0.08) & (h[:, 0] < 0.17) & (h[:, 1] > 0.6) & (h[:, 2] > 0.7),
}


def generated_terminal(key, asset, root, top, accent, faces, pieces, width=None, height=None, squash=1.0, back=0.1,
                       soften=0.0, accent_where=None):
    """A terminal taken from a generated model, with the things that lie on the desk before it.

    The grey face the concept left for the display is found on the model and a clean screen is set just in front
    of it. Faces of the concept's accent colour take the accent material, which the room dyes in the colour of the
    work on show. `pieces` lists what lies before the terminal, widest first: (name, width, faces, (x, y), yaw).
    """
    grp = 'term_' + key
    ob, _, image = G.import_model(asset, 'body', TERMS, soften=soften)
    G.to_front_y(ob)
    G.drop_specks(ob)
    G.fit(ob, width=width, height=height)
    if squash != 1.0:
        ob.data.transform(Matrix.Diagonal((1, squash, 1, 1)))     # pressed front to back, to leave the desk's front free
    (cx, cy, cz), sw, sh, tilt, grey = G.find_screen(ob, image)
    centre, _, rgb = G.face_table(ob, image)
    mark = ACCENT_HUES[accent](G.hsv(rgb))
    if accent_where:
        mark &= accent_where(centre, cz)
    G.set_material(ob, mark, M['accent_' + key])
    G.set_material(ob, grey, M['rubber'])           # what shows around the screen reads as its dark surround
    G.reduce(ob, faces)
    ob.name = ob.data.name = 'Body_' + key
    ob.parent = root
    ob.location = (0, back, top)
    ob['grp'], ob['ao'] = grp, 'terms'

    # a little smaller than the face it covers and clear of the frame's uneven inner edge
    sw, sh = sw * 0.97, sh * 0.96
    head = L.empty('Head_' + key, TERMS, loc=(cx, back + cy - 0.012, top + cz), rot=(-tilt, 0, 0), parent=root)
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new('UVMap')
    pts = L.rrect(sw, sh, 0.03, 6)
    f = bm.faces.new([bm.verts.new((x, 0, z)) for x, z in pts])
    for loop, (x, z) in zip(f.loops, pts):
        loop[uvl].uv = (x / sw + 0.5, z / sh + 0.5)
    scr = L.new_obj('Screen_' + key, bm, TERMS, M['screen_' + key], parent=head, grp='screen', recalc=False)
    if scr.data.polygons[0].normal.y > 0:
        scr.data.flip_normals()

    if pieces and G.available(asset, ('parts',)):
        parts, _, _ = G.import_model(asset, 'parts', TERMS, texture=512, soften=soften)
        G.to_front_y(parts)
        found = sorted(G.split_along(parts, 0, len(pieces), TERMS), key=lambda o: -(G.bounds(o)[1].x - G.bounds(o)[0].x))
        for piece, (name, piece_width, piece_faces, (x, y), yaw) in zip(found, pieces):
            G.fit(piece, width=piece_width)
            G.reduce(piece, piece_faces)
            piece.name = piece.data.name = '%s_%s' % (name, key)
            piece.parent = root
            piece.location = (x, y, top)
            piece.rotation_euler = (0, 0, yaw)
            piece['grp'], piece['ao'] = grp, 'terms'
    return sw, sh, 0.0


def playroom_desk(root, top):
    """The GAME desk and stool, modelled from the adopted concept: a rounded timber top on four thick round legs.
    Built here and not generated, because the top has to be flat and at an exact height."""
    grp = 'term_game'
    ob = L.new_obj('DeskTop_game', L.slab_z(1.7, 0.82, 0.06, 0.11, 0.018), TERMS, M['wood'], loc=(0, 0, top - 0.03), parent=root, grp=grp, ao='terms')
    box_uv(ob, 0.9)
    L.new_obj('DeskApron_game', L.slab_z(1.6, 0.72, 0.05, 0.09, 0.012), TERMS, M['cream'], loc=(0, 0, top - 0.085), parent=root, grp=grp, ao='terms')
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * 0.71, sy * 0.27
            L.new_obj('DeskLeg_game_%d_%d' % (sx, sy), L.cyl(0.075, top - 0.14, 0.012, 32), TERMS, M['cream'], loc=(x, y, 0.03), parent=root, grp=grp, ao='terms')
            L.new_obj('DeskFoot_game_%d_%d' % (sx, sy), L.cyl(0.078, 0.034, 0.012, 32), TERMS, M['coral'], loc=(x, y, 0), parent=root, grp=grp, ao='terms')
    st = L.empty('Stool_game', TERMS, loc=(0.25, -0.95, 0), parent=root)
    ob = L.new_obj('StoolSeat_game', L.cyl(0.2, 0.06, 0.022, 48), TERMS, M['wood'], loc=(0, 0, 0.38), parent=st, grp='interior', ao='room')
    box_uv(ob, 0.9)
    for k in range(3):
        a = radians(90 + 120 * k)
        up, down = (cos(a) * 0.1, sin(a) * 0.1, 0.39), (cos(a) * 0.17, sin(a) * 0.17, 0.03)
        L.new_obj('StoolLeg_game_%d' % k, L.tube([down, up], 0.042, 16), TERMS, M['cream'], parent=st, grp='interior', ao='room')
        L.new_obj('StoolFoot_game_%d' % k, L.cyl(0.045, 0.034, 0.01, 24), TERMS, M['coral'], loc=(down[0], down[1], 0), parent=st, grp='interior', ao='room')


def splayed(w, h, lean, b=0.012):
    """A square leg standing on z=0 whose top is shifted by `lean` along Y. Top and bottom stay level."""
    bm = L.box(w, w, h, b)
    for v in bm.verts:
        v.co.z += h / 2
        v.co.y += lean * v.co.z / h
    return bm


def workshop_desk(root, top):
    """The TOOL desk, modelled from the adopted concept: a timber top on two thick A-shaped trestles.
    The space between the trestles is left open, so the sea shows through from the lobby."""
    grp = 'term_tool'
    ob = L.new_obj('DeskTop_tool', L.slab_z(2.05, 0.9, 0.05, 0.04, 0.012), TERMS, M['wood'], loc=(0, 0, top - 0.025), parent=root, grp=grp, ao='terms')
    box_uv(ob, 0.9)
    h, foot, spread, lean = top - 0.1, 0.07, 0.34, 0.24
    for s in (-1, 1):
        x = s * 0.8
        L.new_obj('TrestleRail_tool_%d' % s, L.box(0.12, 0.44, 0.06, 0.012), TERMS, M['cream'], loc=(x, 0, top - 0.08), parent=root, grp=grp, ao='terms')
        for sy in (-1, 1):
            L.new_obj('Trestle_tool_%d_%d' % (s, sy), splayed(0.085, h, -sy * lean), TERMS, M['cream'], loc=(x, sy * spread, 0), parent=root, grp=grp, ao='terms')
            L.new_obj('TrestleFoot_tool_%d_%d' % (s, sy), splayed(0.093, foot, -sy * lean * foot / h, 0.01), TERMS, M['navy'], loc=(x, sy * spread, 0), parent=root, grp=grp, ao='terms')
        z = 0.3
        reach = spread - lean * z / h
        L.new_obj('TrestleBar_tool_%d' % s, L.box(0.035, 2 * reach + 0.13, 0.075, 0.012), TERMS, M['cream'], loc=(x + s * 0.055, 0, z), parent=root, grp=grp, ao='terms')
        for sy in (-1, 1):
            L.new_obj('TrestlePin_tool_%d_%d' % (s, sy), L.cyl(0.014, 0.008, 0.002, 16), TERMS, M['champagne'], loc=(x + s * 0.072, sy * reach, z), rot=(0, s * pi / 2, 0), parent=root, grp=grp)


def lab_table(root, top):
    """The EXPERIMENT table, modelled from the adopted concept: a round top on one mint column bound with two
    copper pipes. Nothing here is translucent, unlike the column it replaces."""
    grp = 'term_experiment'
    slab = [(0, top - 0.06), (0.6, top - 0.06), (0.63, top - 0.052), (0.64, top - 0.03), (0.632, top - 0.008), (0.615, top), (0, top)]
    L.new_obj('TableTop_experiment', L.lathe(slab, 80), TERMS, M['cream'], parent=root, grp=grp, ao='terms', angle=50)
    L.new_obj('TableBase_experiment', L.cyl(0.42, 0.06, 0.026, 64), TERMS, M['cream'], parent=root, grp=grp, ao='terms')
    L.new_obj('TableStep_experiment', L.cyl(0.3, 0.035, 0.012, 56), TERMS, M['cream'], loc=(0, 0, 0.055), parent=root, grp=grp, ao='terms')
    column = [(0, 0.07), (0.25, 0.07), (0.256, 0.08), (0.256, 0.112), (0.246, 0.122), (0.206, 0.128), (0.2, 0.142), (0.2, top - 0.13),
              (0.214, top - 0.114), (0.254, top - 0.1), (0.26, top - 0.086), (0.26, top - 0.058), (0, top - 0.058)]
    L.new_obj('TableColumn_experiment', L.lathe(column, 56), TERMS, M['mint'], parent=root, grp=grp, ao='terms', angle=50)
    for i, z in enumerate((0.37, 0.46)):
        L.new_obj('TablePipe_experiment_%d' % i, L.torus(0.214, 0.022, 56, 10), TERMS, M['copper'], loc=(0, 0, z), parent=root, grp=grp, soft=True)
    for i, (a, material) in enumerate(((-pi / 2 - 0.5, M['mint']), (0.6, M['cream']))):
        L.new_obj('TableClip_experiment_%d' % i, L.box(0.055, 0.075, 0.17, 0.02), TERMS, material, loc=(cos(a) * 0.218, sin(a) * 0.218, 0.415), rot=(0, 0, a), parent=root, grp=grp)


def cinema_cabinet(root, top):
    """The MEDIA cabinet, modelled from the adopted concept: three cloth-fronted doors under a timber top.
    It stands far from the lobby, so it is drawn with large faces of colour rather than fine detail."""
    grp = 'term_media'
    ob = L.new_obj('CredenzaTop_media', L.slab_z(1.8, 0.54, 0.04, 0.05, 0.012), TERMS, M['wood'], loc=(0, 0, top - 0.02), parent=root, grp=grp, ao='terms')
    box_uv(ob, 0.9)
    low, high = 0.07, top - 0.04
    L.new_obj('Credenza_media', L.slab_z(1.74, 0.5, high - low, 0.07, 0.01), TERMS, M['cream'], loc=(0, 0, (low + high) / 2), parent=root, grp=grp, ao='terms')
    L.new_obj('CredenzaBand_media', L.slab_z(1.752, 0.512, 0.055, 0.075, 0.008), TERMS, M['lilac'], loc=(0, 0, low + 0.0275), parent=root, grp=grp, ao='terms')
    for sx in (-0.72, 0.72):
        for sy in (-0.16, 0.16):
            L.new_obj('CredenzaFoot_media_%d_%d' % (int(sx * 10), int(sy * 10)), L.box(0.12, 0.12, 0.09, 0.03), TERMS, M['cream'], loc=(sx, sy, 0.045), parent=root, grp=grp, ao='terms')
    door_low, door_high, front = low + 0.07, high - 0.015, -0.25
    dh, dz = door_high - door_low, (door_low + door_high) / 2
    for i in (-1, 0, 1):
        x = i * 0.565
        L.new_obj('CredenzaDoor_media_%d' % i, L.slab_y(0.545, dh, 0.03, 0.04, 0.008), TERMS, M['cream'], loc=(x, front - 0.004, dz), parent=root, grp=grp, ao='terms')
        L.new_obj('CredenzaCloth_media_%d' % i, L.slab_y(0.465, dh - 0.08, 0.01, 0.022, 0.003), TERMS, M['lilac'], loc=(x, front - 0.016, dz), parent=root, grp=grp)
        L.new_obj('CredenzaKnob_media_%d' % i, L.cyl(0.034, 0.04, 0.014, 24), TERMS, M['cream'], loc=(x, front - 0.02, dz), rot=(pi / 2, 0, 0), parent=root, grp=grp)


def generated_terminal_game(root, top):
    return generated_terminal(
        'game', 'terminal-game', root, top, accent='teal', faces=10000, width=1.15, squash=0.72, back=0.13, soften=0.4,
        accent_where=lambda centre, cz: (centre[:, 1] < 0) & (centre[:, 2] < cz),     # the knob, not the vents on the back
        pieces=(('Keyboard', 0.44, 5000, (-0.12, -0.27), 0.0), ('Pad', 0.19, 2000, (0.47, -0.25), -0.3)))


def build_game(root):
    key, grp = 'game', 'term_game'
    top = 0.72
    if 'desk-game' in GENERATED:
        playroom_desk(root, top)
    else:
        # desk: white top carried by two thick frosted panels
        L.new_obj('DeskTop_game', L.slab_z(1.7, 0.82, 0.042, 0.05, 0.008), TERMS, M['steel'], loc=(0, 0, top - 0.021), parent=root, grp=grp, ao='terms')
        for s in (-1, 1):
            L.new_obj('DeskLeg_game_%d' % s, L.slab_y(0.66, top - 0.06, 0.03, 0.02, 0.004), TERMS, M['frost'], loc=(s * 0.7, 0, (top - 0.06) / 2 + 0.012), rot=(0, 0, pi / 2), parent=root, grp='glass_solid')
            for z in (0.006, top - 0.048):
                L.new_obj('DeskShoe_game_%d_%d' % (s, int(z * 100)), L.box(0.05, 0.68, 0.012, 0.003, 1), TERMS, M['alu'], loc=(s * 0.7, 0, z), parent=root, grp=grp, ao='terms')
    nameplate(key, root, grp, -0.74 if 'terminal-game' in GENERATED else -0.68, -0.3, top, 0.2)
    # the new signposts stand where the view of a chosen terminal leaves them out
    signpost(key, root, grp, *((1.5, -0.6) if 'signpost' in GENERATED else (1.08, -0.5)), -0.12)
    if 'terminal-game' in GENERATED:
        scr = generated_terminal_game(root, top)
    else:
        W, H, chin, depth = 0.74, 0.62, 0.062, 0.05
        pedestal(key, root, grp, 0, 0.1, top, 0.085)
        head, scr = display(key, root, grp, (0, 0.085, top + 0.105 + H / 2), 0.1, W, H, chin, depth, 0.05)
        crt_back(key, head, grp, W, H, depth, 0.26)
        # carry handle
        handle = L.bezier((-0.17, 0.06, H / 2 - 0.004), (-0.17, 0.06, H / 2 + 0.085), (0.17, 0.06, H / 2 + 0.085), (0.17, 0.06, H / 2 - 0.004), 24)
        L.new_obj('Handle_game', L.tube(handle, 0.011, 12), TERMS, M['alu'], parent=head, grp=grp)
        for s in (-1, 1):
            L.new_obj('HandleLug_game_%d' % s, L.cyl(0.02, 0.012, 0.003, 20), TERMS, M['ceramic'], loc=(s * 0.17, 0.06, H / 2 - 0.004), parent=head, grp=grp)
        keyboard(key, root, grp, -0.05, -0.2, top, 0.0)
        # game pad
        pad = L.empty('Pad_game', TERMS, loc=(0.52, -0.2, top), rot=(0, 0, -0.25), parent=root)
        L.new_obj('PadBody_game', L.slab_z(0.16, 0.085, 0.024, 0.036, 0.008), TERMS, M['ceramic'], loc=(0, 0, 0.012), parent=pad, grp=grp, ao='terms')
        for s in (-1, 1):
            L.new_obj('PadStick_game_%d' % s, L.cyl(0.011, 0.012, 0.003, 20), TERMS, M['rubber'], loc=(s * 0.045, -0.006, 0.024), parent=pad, grp=grp)
        L.new_obj('PadKey_game', L.cyl(0.007, 0.004, 0.001, 16), TERMS, M['accent_game'], loc=(0, 0.018, 0.024), parent=pad, grp=grp)
    if 'desk-game' not in GENERATED:
        # stool
        st = L.empty('Stool_game', TERMS, loc=(0.25, -0.95, 0), parent=root)
        L.new_obj('StoolFoot_game', L.lathe([(0, 0), (0.2, 0), (0.205, 0.006), (0.2, 0.014), (0.06, 0.024), (0.022, 0.06), (0.022, 0.4), (0, 0.4)], 48), TERMS, M['alu'], parent=st, grp='interior', ao='room', angle=50)
        L.new_obj('StoolSeat_game', L.cyl(0.19, 0.075, 0.03, 48), TERMS, M['fabric'], loc=(0, 0, 0.4), parent=st, grp='interior', ao='room', soft=True)
    return scr


def build_tool(root):
    key, grp = 'tool', 'term_tool'
    top = 0.74
    if 'desk-tool' in GENERATED:
        workshop_desk(root, top)
    else:
        ob = L.new_obj('DeskTop_tool', L.slab_z(2.05, 0.9, 0.036, 0.03, 0.006), TERMS, M['wood'], loc=(0, 0, top - 0.018), parent=root, grp=grp, ao='terms')
        box_uv(ob, 0.9)
        for s in (-1, 1):                               # trestles
            x = s * 0.78
            apex = top - 0.04
            for sy in (-1, 1):
                L.new_obj('Trestle_tool_%d_%d' % (s, sy), L.tube([(x, sy * 0.36, 0.0), (x, sy * 0.1, apex)], 0.016, 10), TERMS, M['steel'], parent=root, grp=grp, ao='terms')
            L.new_obj('TrestleBar_tool_%d' % s, L.tube([(x, -0.24, 0.33), (x, 0.24, 0.33)], 0.011, 8), TERMS, M['steel'], parent=root, grp=grp)
            L.new_obj('TrestleCap_tool_%d' % s, L.box(0.07, 0.3, 0.02, 0.004, 1), TERMS, M['steel'], loc=(x, 0, apex + 0.008), parent=root, grp=grp, ao='terms')
    if 'terminal-tool' in GENERATED:
        nameplate(key, root, grp, -0.9, -0.36, top, 0.15)
        # to the right of the desk, so that two signposts stand on either side of the lobby
        signpost(key, root, grp, *((1.2, -0.52, -0.6) if 'signpost' in GENERATED else (-1.3, -0.52, 0.18)))
        return generated_terminal(
            key, 'terminal-tool', root, top, accent='blue', faces=9000, width=1.5, back=0.16, soften=0.25,
            pieces=(('Keyboard', 0.44, 5000, (-0.28, -0.22), 0.0), ('Tablet', 0.32, 1500, (0.3, -0.22), -0.12),
                    ('Dial', 0.13, 1500, (0.66, -0.24), 0.0)))
    W, H, chin, depth = 1.2, 0.5, 0.05, 0.03
    hz = top + 0.2 + H / 2
    head, scr = display(key, root, grp, (0, 0.12, hz), 0.05, W, H, chin, depth, 0.028)
    L.new_obj('BackPlate_tool', L.slab_y(W * 0.9, H * 0.82, 0.016, 0.04, 0.004), TERMS, M['alu'], loc=(0, depth / 2 + 0.006, 0), parent=head, grp=grp, ao='terms')
    L.new_obj('BiasLight_tool', L.box(W * 0.6, 0.006, 0.006, 0.001, 1), TERMS, M['core_tool'], loc=(0, depth / 2 + 0.006, -H / 2 + 0.03), parent=head, grp='emit')
    # articulated arm clamped to the back edge
    ax, ay = 0.0, 0.41
    L.new_obj('ArmClamp_tool', L.box(0.08, 0.07, 0.085, 0.006), TERMS, M['alu'], loc=(ax, ay, top - 0.005), parent=root, grp=grp, ao='terms')
    L.new_obj('ArmPost_tool', L.tube([(ax, ay, top + 0.03), (ax, ay, hz - 0.02)], 0.017, 14), TERMS, M['alu'], parent=root, grp=grp)
    L.new_obj('ArmLink_tool', L.tube([(ax, ay, hz - 0.03), (ax, 0.17, hz + 0.01)], 0.014, 12), TERMS, M['steel'], parent=root, grp=grp)
    for p in ((ax, ay, hz - 0.03), (ax, 0.17, hz + 0.01)):
        L.new_obj('ArmJoint_tool_%d' % int(p[1] * 100), L.cyl(0.024, 0.05, 0.004, 24), TERMS, M['alu'], loc=(p[0] - 0.025, p[1], p[2]), rot=(0, pi / 2, 0), parent=root, grp=grp)
    keyboard(key, root, grp, -0.1, -0.2, top, 0.0)
    nameplate(key, root, grp, -0.86, -0.33, top, 0.15)
    signpost(key, root, grp, -1.3, -0.52, 0.18)
    # pen tablet, stylus and a machined dial
    L.new_obj('Tablet_tool', L.slab_z(0.34, 0.23, 0.008, 0.016, 0.002), TERMS, M['rubber'], loc=(0.5, -0.2, top + 0.004), rot=(0, 0, -0.12), parent=root, grp=grp, ao='terms')
    L.new_obj('Stylus_tool', L.lathe([(0, 0), (0.0045, 0.012), (0.0045, 0.15), (0, 0.15)], 12), TERMS, M['keycap'], loc=(0.46, -0.27, top + 0.013), rot=(pi / 2, 0, 0.9), parent=root, grp=grp)
    L.new_obj('Knob_tool', L.cyl(0.03, 0.022, 0.004, 40), TERMS, M['alu'], loc=(0.78, -0.24, top), parent=root, grp=grp, ao='terms')
    L.new_obj('KnobRing_tool', L.lathe([(0.018, 0.0222), (0.026, 0.0222)], 40, caps=False), TERMS, M['accent_tool'], loc=(0.78, -0.24, top), parent=root, grp=grp, recalc=False)
    return scr


def build_experiment(root):
    key, grp = 'experiment', 'term_experiment'
    top = 0.76
    if 'table-experiment' in GENERATED:
        lab_table(root, top)
    else:
        L.new_obj('TableTop_experiment', L.cyl(0.64, 0.036, 0.008, 80), TERMS, M['steel'], loc=(0, 0, top - 0.036), parent=root, grp=grp, ao='terms')
        L.new_obj('TableColumn_experiment', L.lathe([(0.11, 0.024), (0.075, 0.2), (0.07, top - 0.036)], 40, caps=False), TERMS, M['frost'], parent=root, grp='glass_solid')
        L.new_obj('TableBase_experiment', L.cyl(0.34, 0.024, 0.006, 64), TERMS, M['alu'], parent=root, grp=grp, ao='terms')
    if 'terminal-experiment' in GENERATED:
        nameplate(key, root, grp, -0.42, -0.36, top, 0.35)
        # beside its terminal, clear of the side table in the foreground of the lobby
        signpost(key, root, grp, *((-0.89, 0.17) if 'signpost' in GENERATED else (-0.95, -0.42)), 0.45)
        return generated_terminal(
            key, 'terminal-experiment', root, top, accent='blue', faces=11000, height=1.25, squash=0.8, back=0.2, soften=0.25,
            pieces=(('Keyboard', 0.4, 5000, (-0.05, -0.4), 0.0), ('Key', 0.2, 2500, (0.36, -0.27), -0.35)))
    W, H, chin, depth = 0.56, 0.9, 0.055, 0.045
    pedestal(key, root, grp, 0, 0.12, top, 0.1)
    head, scr = display(key, root, grp, (0, 0.1, top + 0.12 + H / 2), 0.05, W, H, chin, depth, 0.045)
    # clear dome on the back with the working parts on show
    dome = L.lathe([(0.2 * sin(pi / 2 * i / 12), 0.2 * cos(pi / 2 * i / 12)) for i in range(13)][::-1], 40, caps=False)
    bmesh.ops.scale(dome, vec=(W * 0.43 / 0.2, H * 0.43 / 0.2, 1.0), verts=dome.verts[:])
    L.new_obj('Dome_experiment', dome, TERMS, M['glass'], loc=(0, depth / 2, 0), rot=(-pi / 2, 0, 0), parent=head, grp='glass_solid', soft=True)
    L.new_obj('Core_experiment', L.cyl(0.016, 0.13, 0.006, 16), TERMS, M['core_experiment'], loc=(0, depth / 2 + 0.02, 0), rot=(-pi / 2, 0, 0), parent=head, grp='emit')
    for i in range(3):
        L.new_obj('Coil_experiment_%d' % i, L.torus(0.05 - i * 0.008, 0.005, 40, 8), TERMS, M['champagne'], loc=(0, depth / 2 + 0.045 + i * 0.038, 0), rot=(pi / 2, 0, 0), parent=head, grp=grp)
    L.new_obj('DomeCollar_experiment', L.torus(0.2, 0.006, 4, 4), TERMS, M['alu'], loc=(0, depth / 2 + 0.002, 0), rot=(pi / 2, pi / 4, 0), parent=head, grp=grp).scale = (W * 0.43 / 0.2 * 0.72, 1, H * 0.43 / 0.2 * 0.72)
    keyboard(key, root, grp, 0.03, -0.25, top, 0.0)
    nameplate(key, root, grp, -0.38, -0.36, top, 0.35)
    signpost(key, root, grp, -0.95, -0.42, 0.45)
    # flask with a little glowing liquid, and a dish
    flask = [(0, 0), (0.06, 0), (0.066, 0.006), (0.066, 0.012), (0.02, 0.105), (0.02, 0.15), (0.024, 0.154), (0.024, 0.158), (0.017, 0.158), (0.017, 0.106), (0.06, 0.014), (0, 0.012)]
    L.new_obj('Flask_experiment', L.lathe(flask, 40), TERMS, M['glass'], loc=(0.36, -0.12, top), parent=root, grp='glass_solid', angle=60)
    L.new_obj('FlaskLiquid_experiment', L.lathe([(0, 0.013), (0.058, 0.015), (0.04, 0.05), (0, 0.05)], 32), TERMS, M['core_experiment'], loc=(0.36, -0.12, top), parent=root, grp='emit')
    L.new_obj('Dish_experiment', L.lathe([(0, 0), (0.05, 0), (0.052, 0.014), (0.049, 0.014), (0.047, 0.003), (0, 0.003)], 36), TERMS, M['glass'], loc=(0.3, -0.33, top), parent=root, grp='glass_solid')
    L.empty('Light_flask', TERMS, loc=(0.36, -0.12, top + 0.05), parent=root)
    return scr


def build_media(root):
    key, grp = 'media', 'term_media'
    top = 0.54
    if 'cabinet-media' in GENERATED:
        cinema_cabinet(root, top)
    else:
        # low credenza: white body, timber top, slatted front
        L.new_obj('Credenza_media', L.slab_y(1.76, top - 0.1, 0.5, 0.03, 0.006), TERMS, M['steel'], loc=(0, 0, 0.08 + (top - 0.1) / 2), parent=root, grp=grp, ao='terms')
        ob = L.new_obj('CredenzaTop_media', L.slab_z(1.8, 0.54, 0.03, 0.03, 0.005), TERMS, M['wood'], loc=(0, 0, top - 0.015), parent=root, grp=grp, ao='terms')
        box_uv(ob, 0.9)
        slats = bmesh.new()
        for i in range(34):
            bmesh.ops.create_cube(slats, size=1.0, matrix=Matrix.Translation((-0.8 + i * 0.0485, -0.256, 0.08 + (top - 0.13) / 2)) @ Matrix.Diagonal((0.022, 0.014, top - 0.16, 1.0)))
        L.bevel(slats, slats.edges[:], 0.003, 1)
        ob = L.new_obj('CredenzaSlats_media', slats, TERMS, M['wood'], parent=root, grp=grp, ao='terms')
        box_uv(ob, 0.9)
        for sx in (-0.74, 0.74):
            for sy in (-0.18, 0.18):
                L.new_obj('CredenzaFoot_media_%d_%d' % (int(sx * 10), int(sy * 10)), L.cyl(0.022, 0.08, 0.003, 20), TERMS, M['alu'], loc=(sx, sy, 0), parent=root, grp=grp, ao='terms')
    if 'terminal-media' in GENERATED:
        nameplate(key, root, grp, -0.74, -0.2, top, 0.1)
        # seen from the lobby its post passes behind the GAME signpost; further right it met the edge of the wall
        signpost(key, root, grp, *((1.7, -0.3) if 'signpost' in GENERATED else (1.12, -0.42)), -0.25)
        return generated_terminal(
            key, 'terminal-media', root, top, accent='yellow', faces=8000, width=1.3, squash=0.62, back=0.02, soften=0.25,
            pieces=(('Speaker', 0.3, 1500, (0.72, -0.08), -0.2),))
    W, H, chin, depth = 1.14, 0.62, 0.05, 0.04
    for s in (-1, 1):
        L.new_obj('Foot_media_%d' % s, L.slab_z(0.045, 0.24, 0.012, 0.02, 0.003), TERMS, M['alu'], loc=(s * 0.34, 0.03, top + 0.006), parent=root, grp=grp, ao='terms')
        L.new_obj('FootPost_media_%d' % s, L.box(0.03, 0.02, 0.07, 0.004, 1), TERMS, M['alu'], loc=(s * 0.34, 0.06, top + 0.045), parent=root, grp=grp)
    head, scr = display(key, root, grp, (0, 0.04, top + 0.07 + H / 2), 0.04, W, H, chin, depth, 0.035)
    L.new_obj('BackPlate_media', L.slab_y(W * 0.86, H * 0.8, 0.03, 0.06, 0.008), TERMS, M['alu'], loc=(0, depth / 2 + 0.012, 0), parent=head, grp=grp, ao='terms')
    # speaker bar and a film reel
    L.new_obj('Speaker_media', L.slab_y(0.9, 0.075, 0.085, 0.036, 0.01), TERMS, M['fabric_dark'], loc=(0, -0.14, top + 0.04), parent=root, grp=grp, ao='terms')
    for s in (-1, 1):
        L.new_obj('SpeakerCap_media_%d' % s, L.cyl(0.03, 0.012, 0.003, 28), TERMS, M['alu'], loc=(s * 0.45 + (0 if s > 0 else 0.012), -0.14, top + 0.04), rot=(0, pi / 2, 0), parent=root, grp=grp)
    L.new_obj('Reel_media', L.lathe([(0.012, 0), (0.09, 0), (0.092, 0.003), (0.09, 0.006), (0.03, 0.006), (0.03, 0.03), (0.09, 0.03), (0.092, 0.033), (0.09, 0.036), (0.012, 0.036)], 48), TERMS, M['alu'], loc=(0.68, -0.1, top), parent=root, grp=grp, ao='terms', angle=50)
    nameplate(key, root, grp, -0.68, -0.2, top, 0.1)
    signpost(key, root, grp, 1.12, -0.42, -0.25)
    return scr


# position (x, depth) and yaw of each terminal; asymmetry is deliberate
LAYOUT = {
    'game': ((-2.1, -3.0, 0.0), 0.10, build_game),
    'tool': ((1.1, 0.8, DAIS_Z), 0.40, build_tool),
    'experiment': ((3.7, -2.4, 0.0), -0.70, build_experiment),
    'media': ((-3.9, 5.2, 0.0), 0.68, build_media),
}
SCREEN_INFO = {}
for key, (loc, yaw, builder) in LAYOUT.items():
    root = L.empty('Terminal_' + key, TERMS, loc=loc, rot=(0, 0, yaw))
    SCREEN_INFO[key] = builder(root)

# ---------------------------------------------------------------- finish
L.finalize_meshes()
bpy.context.view_layer.update()
tris = sum(sum(len(p.vertices) - 2 for p in ob.data.polygons) for ob in scene.objects if ob.type == 'MESH')
print('OBJECTS', len(scene.objects), 'TRIANGLES', tris)
for key, (sw, sh, zc) in SCREEN_INFO.items():
    print('SCREEN', key, round(sw, 3), round(sh, 3))
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, NAME + '.blend'))
print('SAVED', os.path.join(OUT, NAME + '.blend'))
