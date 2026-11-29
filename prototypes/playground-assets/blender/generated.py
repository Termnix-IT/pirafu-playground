"""Brings generated models into a Blender scene and makes them fit for the web.

The models are the raw output of the image-to-3D service, kept in <asset>/source/raw/ (see 制作ガイド.md). Each is
one dense mesh of unit size with one colour texture. The functions here turn one into what the room needs: real
size, origin on the floor, parts as separate objects, far fewer faces, and the faces that the room treats
specially (a screen, a lit panel, an accent colour) found and marked.

Used by prototypes/playground-3d/blender/build_scene.py when it is run with --generated.
Axes after import: X is the model's front, Z is up. to_front_y() turns the front to -Y, the side the room's
terminals face.
"""
import os
import colorsys
from math import pi, atan2

import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix

ASSETS = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))


def raw(asset, part):
    return os.path.join(ASSETS, asset, 'source', 'raw', '%s_%s_meshopt.glb' % (asset, part))


def available(asset, parts):
    return all(os.path.exists(raw(asset, p)) for p in parts)


# ---------------------------------------------------------------- import
def import_model(asset, part, collection, texture=1024, rough=0.6, soften=0.0):
    """Returns (object, material, image). The mesh holds its world transform; the texture is scaled down and packed.
    `soften` pulls strong colours back towards the concept: the generator paints them more saturated than the
    picture it was given. 0 leaves the texture as it is; 0.4 takes a pure red to a coral."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=raw(asset, part))
    new = [o for o in bpy.data.objects if o not in before]
    ob = next(o for o in new if o.type == 'MESH')
    world = ob.matrix_world.copy()
    ob.parent = None
    ob.data.transform(world)
    ob.matrix_world = Matrix.Identity(4)
    for o in new:
        if o is not ob:
            bpy.data.objects.remove(o)
    for c in list(ob.users_collection):
        c.objects.unlink(ob)
    collection.objects.link(ob)
    ob.name = ob.data.name = 'Gen_%s_%s' % (asset, part)

    material = ob.data.materials[0]
    material.name = 'Gen_%s_%s' % (asset, part)
    image = None
    for node in material.node_tree.nodes:
        if node.type == 'TEX_IMAGE' and node.image:
            image = node.image
        if node.type == 'BSDF_PRINCIPLED':
            for name, value in (('Roughness', rough), ('Metallic', 0.0)):
                socket = node.inputs[name]
                for link in list(socket.links):
                    material.node_tree.links.remove(link)
                socket.default_value = value
    image.name = 'gen_%s_%s' % (asset.replace('-', '_'), part)
    if image.size[0] > texture:
        image.scale(texture, texture)
    if soften:
        px = np.empty(image.size[0] * image.size[1] * 4, dtype=np.float32)
        image.pixels.foreach_get(px)
        px = px.reshape(-1, 4)
        top = px[:, :3].max(axis=1, keepdims=True)
        saturation = (top - px[:, :3].min(axis=1, keepdims=True)) / np.maximum(top, 1e-4)
        px[:, :3] = top - (top - px[:, :3]) * (1 - soften * saturation)      # the more saturated, the more it gives
        image.pixels.foreach_set(px.ravel())
    image.pack()
    uv = ob.data.uv_layers[0]
    uv.name = 'UVMap'
    return ob, material, image


def to_front_y(ob):
    """Turns the model's front from +X to -Y."""
    ob.data.transform(Matrix.Rotation(-pi / 2, 4, 'Z'))


def bounds(ob):
    co = np.empty(len(ob.data.vertices) * 3, dtype=np.float32)
    ob.data.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    return Vector(co.min(axis=0)), Vector(co.max(axis=0))


def fit(ob, width=None, depth=None, height=None, scale=None):
    """Scales the mesh evenly to the one size given (width is X, depth Y, height Z) and sets it on the floor, centred."""
    lo, hi = bounds(ob)
    size = hi - lo
    if scale is None:
        scale = width / size.x if width else depth / size.y if depth else height / size.z
    centre = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
    ob.data.transform(Matrix.Scale(scale, 4) @ Matrix.Translation(-centre))
    return scale


# ---------------------------------------------------------------- loose pieces
def _islands(bm):
    seen, out = set(), []
    for v in bm.verts:
        if v.index in seen:
            continue
        stack, island = [v], []
        seen.add(v.index)
        while stack:
            x = stack.pop()
            island.append(x)
            for e in x.link_edges:
                o = e.other_vert(x)
                if o.index not in seen:
                    seen.add(o.index)
                    stack.append(o)
        out.append(island)
    return out


def drop_specks(ob, smaller_than=0.02):
    """Removes loose pieces whose longest side is under `smaller_than` (of the model's unit size): stray shells
    the generator leaves inside and around a model."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.verts.ensure_lookup_table()
    doomed = []
    for island in _islands(bm):
        co = np.array([v.co[:] for v in island])
        if (co.max(axis=0) - co.min(axis=0)).max() < smaller_than:
            doomed.extend(island)
    bmesh.ops.delete(bm, geom=doomed, context='VERTS')
    bm.to_mesh(ob.data)
    bm.free()
    return len(doomed)


def split_along(ob, axis, count, collection):
    """Splits a model of several things laid out in a row into `count` objects, cutting at the widest gaps."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.verts.ensure_lookup_table()
    islands = _islands(bm)
    spans = sorted(((min(v.co[axis] for v in i), max(v.co[axis] for v in i), i) for i in islands), key=lambda s: s[0])
    # merge overlapping spans into runs, then keep the `count` runs that are widest apart
    runs = []
    for lo, hi, island in spans:
        if runs and lo <= runs[-1][1]:
            runs[-1][1] = max(runs[-1][1], hi)
            runs[-1][2].append(island)
        else:
            runs.append([lo, hi, [island]])
    while len(runs) > count:                       # close the narrowest gap
        k = min(range(len(runs) - 1), key=lambda i: runs[i + 1][0] - runs[i][1])
        runs[k][1] = runs[k + 1][1]
        runs[k][2].extend(runs[k + 1][2])
        del runs[k + 1]
    groups = [set(v.index for island in run[2] for v in island) for run in runs]
    bm.free()
    out = []
    for n, keep in enumerate(groups):
        part = ob.copy()
        part.data = ob.data.copy()
        collection.objects.link(part)
        pm = bmesh.new()
        pm.from_mesh(part.data)
        bmesh.ops.delete(pm, geom=[v for v in pm.verts if v.index not in keep], context='VERTS')
        pm.to_mesh(part.data)
        pm.free()
        part.name = part.data.name = '%s_%d' % (ob.name, n)
        out.append(part)
    bpy.data.objects.remove(ob)
    return out


# ---------------------------------------------------------------- faces by colour
def face_table(ob, image):
    """Per face: centre, normal and the texture's colour (sRGB 0-1) at the face's middle."""
    me = ob.data
    n = len(me.polygons)
    centre = np.empty(n * 3, dtype=np.float32)
    normal = np.empty(n * 3, dtype=np.float32)
    me.polygons.foreach_get('center', centre)
    me.polygons.foreach_get('normal', normal)
    start = np.empty(n, dtype=np.int32)
    total = np.empty(n, dtype=np.int32)
    me.polygons.foreach_get('loop_start', start)
    me.polygons.foreach_get('loop_total', total)
    uv = np.empty(len(me.loops) * 2, dtype=np.float32)
    me.uv_layers[0].data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 2)
    mid = (uv[start] + uv[start + 1] + uv[start + total - 1]) / 3
    w, h = image.size
    px = np.empty(w * h * 4, dtype=np.float32)
    image.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    x = np.clip((mid[:, 0] % 1.0 * w).astype(int), 0, w - 1)
    y = np.clip((mid[:, 1] % 1.0 * h).astype(int), 0, h - 1)
    return centre.reshape(-1, 3), normal.reshape(-1, 3), px[y, x, :3]


def hsv(rgb):
    return np.array([colorsys.rgb_to_hsv(*c) for c in rgb])


def set_material(ob, faces, material):
    """Gives the chosen faces (a boolean array) another material."""
    ob.data.materials.append(material)
    index = len(ob.data.materials) - 1
    idx = np.zeros(len(ob.data.polygons), dtype=np.int32)
    ob.data.polygons.foreach_get('material_index', idx)
    idx[faces] = index
    ob.data.polygons.foreach_set('material_index', idx)


def separate(ob, faces, name, collection, material=None):
    """Moves the chosen faces (a boolean array) into an object of their own."""
    part = ob.copy()
    part.data = ob.data.copy()
    part.name = part.data.name = name
    collection.objects.link(part)
    for target, keep in ((part, faces), (ob, ~faces)):
        bm = bmesh.new()
        bm.from_mesh(target.data)
        bm.faces.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep[f.index]], context='FACES')
        bm.to_mesh(target.data)
        bm.free()
    if material is not None:
        part.data.materials.clear()
        part.data.materials.append(material)
    return part


# ---------------------------------------------------------------- fewer faces
def reduce(ob, faces, angle=42.0):
    """Collapses the mesh to about `faces` triangles and shades it smooth except across real edges."""
    # A generated mesh comes apart along the seams of its texture: the vertices there are doubled. Left that way,
    # collapsing tears the surface open along every seam, so they are joined first (each face keeps its own UVs).
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    bm.to_mesh(ob.data)
    bm.free()
    count = sum(len(p.vertices) - 2 for p in ob.data.polygons)
    if count > faces:
        mod = ob.modifiers.new('reduce', 'DECIMATE')
        mod.ratio = faces / count
        dg = bpy.context.evaluated_depsgraph_get()
        dg.update()
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
        old = ob.data
        ob.modifiers.clear()
        ob.data = me
        me.name = old.name
        bpy.data.meshes.remove(old)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    limit = angle * pi / 180
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        if len(e.link_faces) == 2:
            e.smooth = e.calc_face_angle(0.0) < limit
    bm.to_mesh(ob.data)
    bm.free()
    ob['soft'] = 1          # build_scene.py leaves the normals of soft objects alone
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def flatten(ob, faces, axis, strength=1.0):
    """Presses the vertices of the chosen faces towards their common plane along one axis: takes the ripple out
    of a face that should be flat."""
    me = ob.data
    verts = set()
    for i in np.nonzero(faces)[0]:
        verts.update(me.polygons[i].vertices)
    if not verts:
        return
    verts = list(verts)
    value = float(np.median([me.vertices[i].co[axis] for i in verts]))
    for i in verts:
        co = me.vertices[i].co
        co[axis] += (value - co[axis]) * strength


# ---------------------------------------------------------------- what a terminal needs
def find_screen(ob, image):
    """Finds the flat grey face a concept leaves where the display goes. The model must face -Y.
    Returns centre (x, y, z), width, height and the backward tilt in radians, and the faces as a boolean array."""
    centre, normal, rgb = face_table(ob, image)
    spread = rgb.max(axis=1) - rgb.min(axis=1)
    value = rgb.mean(axis=1)
    grey = (spread < 0.07) & (value > 0.25) & (value < 0.62) & (normal[:, 1] < -0.8)
    if grey.sum() < 20:
        raise RuntimeError('no screen found on ' + ob.name)
    c = centre[grey]
    # the screen is the dense middle of the grey faces; stray grey faces elsewhere are cut off by percentiles
    x0, x1 = np.percentile(c[:, 0], [1, 99])
    z0, z1 = np.percentile(c[:, 2], [1, 99])
    n = normal[grey].mean(axis=0)
    tilt = atan2(n[2], -n[1])
    y = float(np.percentile(c[:, 1], 50))
    return ((x0 + x1) / 2, y, (z0 + z1) / 2), float(x1 - x0), float(z1 - z0), tilt, grey
