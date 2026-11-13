"""
Render the nine floor tiles (light, neutral, slightly warm stone slabs) as 128x64 RGBA diamonds,
plus the arena medallion as a 640x320 RGBA 5x5-cell diamond.

Usage:
  blender --background --python tools/blender/render_floor_tiles.py -- --out public/assets/tiles/floor

The stone is deliberately light and almost colourless: the game tints every tile
multiplicatively per stone theme (golden limestone, pale marble, warm sandstone, mossy stone),
and a multiplicative tint can only darken, so the albedo has to start light.

Each tile is rendered in a clean scene: the top face of a side-1 square (the world cell),
drawn at PLANE_SCALE (1.05) so the neighbouring tiles overlap slightly, with at most RELIEF
of relief, flat shading, one sun plus flat ambient light, and an orthographic camera at
azimuth 45 deg (looking along the cell diagonal) and elevation asin(H/W) = 30 deg -- the game
draws a tile as a 64x32 px diamond (2:1). With ortho_scale = sqrt(2) the cell diagonal spans
the 128 px width, so the cell is exactly the 128x64 diamond touching the frame edge midpoints;
the four frame corners stay transparent. The 1.05 plane pushes the diamond's four tips just
past the frame (clipped) while its diagonal edges stay inside, so adjacent tiles overlap by
~2.5% of the cell and the lattice has no gaps.

The outermost JOINT strip of every tile is flat mortar at z = 0 in the same colour, so the
diagonal edges of all nine tiles match and neighbouring tiles join without visible seams;
the joint between two slabs is that mortar strip seen from both sides. (floor_moss lays a few
moss patches on that strip; the moss albedo is close to the mortar's luminance, so the edges
still match.)

The medallion uses the same camera scaled x5 (640x320 frame, ortho_scale = 5 * sqrt(2)): a
disc of radius MEDALLION_RADIUS cells with concentric rings and a 12-point star inlaid in gold,
transparent outside the disc, drawn by the game over the centre of the arena.
"""
import sys
import os
import math
import bpy
import bmesh
import mathutils

# ---- Camera / output -------------------------------------------------------
RES_X, RES_Y = 128, 64
AZIMUTH_DEG = 45.0
ELEVATION_DEG = math.degrees(math.asin(RES_Y / RES_X))  # 30: the ground projects exactly 2:1
CELL_SIDE = 1.0
# Blender applies ortho_scale to the larger frame dimension (the 128 px width). Seen at
# azimuth 45 the cell's horizontal extent is its diagonal, sqrt(2) * side, so the cell fills
# the frame width; at elevation 30 its depth diagonal is foreshortened by sin(30) = 0.5,
# which is exactly the 64 px height.
ORTHO_SCALE = math.sqrt(2) * CELL_SIDE
# Ground plane = cell scaled PLANE_SCALE: the tips pass the frame (clipped) and the diagonal
# edges stay inside it. 1.03 was the first value tried; its anti-aliased edge left the format
# test's points just inside the cell edge (e.g. (32,48)) semi-transparent, so it went to 1.05.
PLANE_SCALE = 1.05
CAMERA_DISTANCE = 5.0
RENDER_SAMPLES = 32
# Pixel filter width (Blender default 1.5 px). The default spreads the diamond's alpha ramp
# over ~2 px across the edge; 1.0 keeps the edge soft but makes every pixel more than half a
# pixel inside the plane fully opaque.
FILTER_SIZE = 1.0

# ---- Medallion (same projection, x5) ---------------------------------------
MEDALLION_CELLS = 5
MEDALLION_RES = (RES_X * MEDALLION_CELLS, RES_Y * MEDALLION_CELLS)  # 640 x 320
MEDALLION_ORTHO_SCALE = ORTHO_SCALE * MEDALLION_CELLS  # the 5-cell diagonal spans the width
MEDALLION_CAMERA_DISTANCE = CAMERA_DISTANCE * MEDALLION_CELLS
MEDALLION_RADIUS = 2.3       # cells; the disc stays inside the 5x5 diamond
MEDALLION_SEGMENTS = 96
MEDALLION_Z = 0.004          # the disc's stone top (thin: it is a floor inlay)
INLAY_EPS = 0.0008           # gold inlays sit just above the stone to avoid z-fighting
# Rings (radius, width) in cells, outermost first; the band between the two outer rings is
# the darker EDGE_PANEL stone.
MEDALLION_RINGS = [(2.24, 0.07), (1.92, 0.05), (1.02, 0.05), (0.42, 0.05)]
MEDALLION_BAND = (1.92, 2.24)
STAR_POINTS = 12
STAR_OUTER = 1.78            # star tips
STAR_INNER = 1.18            # star valleys
STAR_HOLE = 1.02             # the star is a gold band from the valleys in to this ring
MEDALLION_CORE = 0.22        # gold disc at the centre

# ---- Geometry (world units; the cell spans -0.5..0.5 on X and Y) -----------
CELL_HALF = CELL_SIDE / 2
JOINT = 0.03                 # flat mortar strip along every cell edge (~1.7 px across)
RELIEF = 0.02                # max height of a slab top (hard limit 0.02)
CHAMFER = 0.035              # horizontal run of the slab chamfer
DECAL_Z = RELIEF + 0.0008    # decals on the slab top (cracks, grooves, veins)
DECAL_MAX_Z = RELIEF + 0.003  # sanity bound: slab tops plus the decals lying on them
GROOVE_HALF = 0.022          # floor_a: half width of the mortar groove between the two halves
CORNER_CUT = 0.24            # floor_b: leg of the cut corner
WORN_DEPTH = 0.009           # floor_worn: total depth of the shallow depression
WORN_STEPS = 4               # floor_worn: the depression is a few shallow terraces (soft rim)
WORN_STEP_INSET = 0.022      # floor_worn: horizontal run of each terrace
CRACK_WIDTH = 0.014          # floor_worn: max crack width (tapers to the tips)
DEEP_CRACK_WIDTH = 0.024     # floor_cracked: wider cracks ...
DEEP_CRACK_CORE = 0.010      # ... with a darker core strip, so they read deeper than floor_worn
EDGE_RIM = 0.045             # floor_edge: flat rim width before the inner bevel
EDGE_BEVEL = 0.03            # floor_edge: horizontal run of the inner bevel
EDGE_PANEL_DROP = 0.01       # floor_edge: how far the inner panel sits below the rim
SLAB_CHAMFER = 0.06          # floor_slab: a wider, softer chamfer -- one big flagstone
ROSETTE_RING = (0.235, 0.018)  # floor_carved: engraved ring (radius, width)
ROSETTE_SPOKES = 8           # floor_carved: short radial grooves inside the ring
ROSETTE_SPOKE_SPAN = (0.075, 0.185)
ROSETTE_SPOKE_WIDTH = 0.016
ROSETTE_HUB = 0.03           # floor_carved: small engraved hub at the centre
MOSS_RINGS = 16              # floor_moss: concentric bands per patch (so it drapes)
MOSS_LIFT = 0.0025           # floor_moss: height of a patch above the surface it lies on

# ---- Palette (linear RGB albedo; light, neutral, slightly warm) ------------
MORTAR = (0.42, 0.40, 0.37)
SLAB = (0.80, 0.78, 0.74)
SLAB_SIDE = (0.70, 0.68, 0.64)
WORN = (0.74, 0.72, 0.68)         # close to SLAB: the wear reads as a soft patch, not a hole
CRACK = (0.45, 0.43, 0.40)
CRACK_CORE = tuple(c * 0.62 for c in CRACK)  # floor_cracked: the deep centre of a crack
EDGE_SLAB = (0.66, 0.64, 0.60)
EDGE_PANEL = (0.60, 0.58, 0.55)
MOSS = (0.30, 0.42, 0.20)         # luminance close to MORTAR: moss on the joint keeps the edges matched
VEIN = tuple(SLAB[i] + (CRACK[i] - SLAB[i]) * 0.3 for i in range(3))  # floor_slab: faint veining
GOLD = (0.83, 0.62, 0.22)
GOLD_ROUGHNESS = 0.4
GOLD_SPECULAR = 0.5
GOLD_METALLIC = 1.0          # a metal inlay: reads as a deeper gold than a diffuse paint

# ---- Lighting -------------------------------------------------------------
# A weak sun over a strong ambient: the slab tops get the same light as the old 2.8 / 0.38,
# but the lit and shaded chamfers that meet across every joint stay close, which on light
# stone would otherwise read as a hard stripe at each joint (and fail the edge-similarity test).
SUN_STRENGTH = 1.2
SUN_ROTATION_DEG = (40.0, 0.0, 180.0)  # light from world +Y = the screen top-left
AMBIENT_STRENGTH = 0.74

TILE_IDS = [
    "floor_base", "floor_a", "floor_b", "floor_worn", "floor_edge",
    "floor_cracked", "floor_slab", "floor_carved", "floor_moss",
]
MEDALLION_ID = "medallion"


def parse_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    args = {}
    i = 0
    while i < len(argv):
        args[argv[i].lstrip("-")] = argv[i + 1]
        i += 2
    return args


def clean_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_material(name, color, roughness=1.0, specular=0.0, metallic=0.0):
    mat = bpy.data.materials.new(name)
    if mat.node_tree is None:  # Blender < 5 needs use_nodes; 5.x always has a node tree
        mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (color[0], color[1], color[2], 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    for name_ in ("Specular IOR Level", "Specular"):
        if name_ in bsdf.inputs:
            bsdf.inputs[name_].default_value = specular
            break
    mat.diffuse_color = (color[0], color[1], color[2], 1.0)
    return mat


def setup_render(out_path, res=(RES_X, RES_Y)):
    scene = bpy.context.scene
    try:
        scene.render.engine = "BLENDER_EEVEE"
    except TypeError as err:
        raise RuntimeError(f"EEVEE engine not available: {err}")
    try:
        scene.eevee.taa_render_samples = RENDER_SAMPLES
    except AttributeError:
        pass
    try:
        scene.view_settings.view_transform = "Standard"
        scene.view_settings.look = "None"
    except TypeError:
        pass
    scene.render.filter_size = FILTER_SIZE
    scene.render.film_transparent = True
    scene.render.resolution_x = res[0]
    scene.render.resolution_y = res[1]
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"
    scene.render.filepath = out_path


def setup_lighting():
    sun_data = bpy.data.lights.new(name="sun", type="SUN")
    sun_data.energy = SUN_STRENGTH
    sun = bpy.data.objects.new(name="sun", object_data=sun_data)
    bpy.context.collection.objects.link(sun)
    sun.rotation_euler = tuple(math.radians(a) for a in SUN_ROTATION_DEG)

    world = bpy.data.worlds.new("World")
    bpy.context.scene.world = world
    if world.node_tree is None:
        world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (1, 1, 1, 1)
    bg.inputs[1].default_value = AMBIENT_STRENGTH


def setup_camera(ortho_scale=ORTHO_SCALE, distance=CAMERA_DISTANCE):
    cam_data = bpy.data.cameras.new("cam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = ortho_scale
    cam_data.sensor_fit = "AUTO"  # ortho_scale -> larger dimension (the frame width)
    cam_data.clip_start = 0.01
    cam_data.clip_end = 100.0
    cam = bpy.data.objects.new("cam", cam_data)
    bpy.context.collection.objects.link(cam)
    el = math.radians(ELEVATION_DEG)
    az = math.radians(AZIMUTH_DEG)
    # Azimuth 45: the camera sits on the (-X, -Y) diagonal and looks along (+X, +Y), tilted
    # down. Screen right = world (+X, -Y), screen up = far = (+X, +Y): the cell corner
    # (+0.5, +0.5) is the diamond's top tip, (+0.5, -0.5) its right tip, (-0.5, +0.5) its
    # left tip and (-0.5, -0.5) its bottom tip.
    horiz = (math.cos(az), math.sin(az))
    cam.location = (-distance * math.cos(el) * horiz[0],
                    -distance * math.cos(el) * horiz[1],
                    distance * math.sin(el))
    look = mathutils.Vector((math.cos(el) * horiz[0], math.cos(el) * horiz[1], -math.sin(el)))
    cam.rotation_mode = "QUATERNION"
    cam.rotation_quaternion = look.to_track_quat("-Z", "Y")
    bpy.context.scene.camera = cam


def inset_convex(pts, d):
    """Offset a counter-clockwise convex polygon inward by d."""
    n = len(pts)
    lines = []
    for i in range(n):
        (x0, y0), (x1, y1) = pts[i], pts[(i + 1) % n]
        ex, ey = x1 - x0, y1 - y0
        ln = math.hypot(ex, ey)
        nx, ny = -ey / ln, ex / ln  # left normal = inward for CCW
        lines.append(((x0 + nx * d, y0 + ny * d), (ex, ey)))
    out = []
    for i in range(n):
        (p, r), (q, s) = lines[i - 1], lines[i]
        cross = r[0] * s[1] - r[1] * s[0]
        t = ((q[0] - p[0]) * s[1] - (q[1] - p[1]) * s[0]) / cross
        out.append((p[0] + r[0] * t, p[1] + r[1] * t))
    return out


def rect(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def add_ground(bm, mat_index):
    h = CELL_HALF * PLANE_SCALE
    vs = [bm.verts.new((x, y, 0.0)) for x, y in rect(-h, -h, h, h)]
    bm.faces.new(vs).material_index = mat_index


def add_slab(bm, footprint, side_mat, top_mat, relief=RELIEF, chamfer=CHAMFER):
    """A slab on the mortar: footprint at z=0, chamfered up to an inset top at `relief`."""
    top_pts = inset_convex(footprint, chamfer)
    lift = 0.0005  # keep the slab's base just above the mortar to avoid coplanar fighting
    bottom = [bm.verts.new((x, y, lift)) for x, y in footprint]
    top = [bm.verts.new((x, y, relief)) for x, y in top_pts]
    n = len(footprint)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([bottom[i], bottom[j], top[j], top[i]]).material_index = side_mat
    top_face = bm.faces.new(top)
    top_face.material_index = top_mat
    return top_face


def inset_face(bm, face, thickness, drop=0.0):
    res = bmesh.ops.inset_region(bm, faces=[face], thickness=thickness, depth=0.0, use_even_offset=True)
    for v in face.verts:
        v.co.z -= drop
    return res["faces"]


def add_crack(bm, points, width, z, mat_index, taper_start=True):
    """A thin tapering strip of a few faces lying flat at height z.

    With taper_start=False the strip keeps its width at the first point (a branch leaving
    a wider crack) and only tapers towards its tip.
    """
    n = len(points)
    left, right = [], []
    for i, (x, y) in enumerate(points):
        a = points[max(i - 1, 0)]
        b = points[min(i + 1, n - 1)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        ln = math.hypot(dx, dy)
        nx, ny = -dy / ln, dx / ln
        if n <= 2:
            taper = 1.0
        elif taper_start:
            taper = math.sin(math.pi * i / (n - 1))
        else:
            taper = math.cos(0.5 * math.pi * i / (n - 1))
        w = width / 2 * max(taper, 0.15)
        left.append(bm.verts.new((x + nx * w, y + ny * w, z)))
        right.append(bm.verts.new((x - nx * w, y - ny * w, z)))
    for i in range(n - 1):
        bm.faces.new([left[i], right[i], right[i + 1], left[i + 1]]).material_index = mat_index


def add_ring(bm, radius, width, z, mat_index, segments=48, center=(0.0, 0.0)):
    """A flat closed band between radius - width/2 and radius + width/2."""
    cx, cy = center
    r0, r1 = radius - width / 2, radius + width / 2
    inner, outer = [], []
    for k in range(segments):
        a = 2 * math.pi * k / segments
        ca, sa = math.cos(a), math.sin(a)
        inner.append(bm.verts.new((cx + r0 * ca, cy + r0 * sa, z)))
        outer.append(bm.verts.new((cx + r1 * ca, cy + r1 * sa, z)))
    for k in range(segments):
        j = (k + 1) % segments
        bm.faces.new([inner[k], outer[k], outer[j], inner[j]]).material_index = mat_index


def add_disc(bm, radius, z, mat_index, segments=48, center=(0.0, 0.0)):
    cx, cy = center
    vs = [bm.verts.new((cx + radius * math.cos(2 * math.pi * k / segments),
                        cy + radius * math.sin(2 * math.pi * k / segments), z))
          for k in range(segments)]
    face = bm.faces.new(vs)
    face.material_index = mat_index
    return face


def square_slab_height(s, relief=RELIEF, chamfer=CHAMFER):
    """Surface height of the mortar plus a square slab of half side s (as add_slab builds it)."""
    def height(x, y):
        inward = s - max(abs(x), abs(y))  # distance in from the slab footprint
        if inward < 0:
            return 0.0
        return min(inward / chamfer, 1.0) * relief
    return height


def add_draped_blob(bm, center, radii, height, mat_index, rings=MOSS_RINGS, lift=MOSS_LIFT):
    """An irregular patch lying on the surface `height(x, y)` (lifted by `lift`).

    The rim radius follows `radii` (one (rx, ry) per spoke); the patch is split into `rings`
    concentric bands so its small facets follow the mortar, the chamfer and the slab top.
    """
    cx, cy = center
    n = len(radii)

    def vert(x, y):
        return bm.verts.new((x, y, height(x, y) + lift))

    c = vert(cx, cy)
    prev = None
    for ring in range(1, rings + 1):
        t = ring / rings
        cur = [vert(cx + t * rx * math.cos(2 * math.pi * k / n), cy + t * ry * math.sin(2 * math.pi * k / n))
               for k, (rx, ry) in enumerate(radii)]
        for k in range(n):
            j = (k + 1) % n
            if prev is None:
                bm.faces.new([c, cur[k], cur[j]]).material_index = mat_index
            else:
                bm.faces.new([prev[k], cur[k], cur[j], prev[j]]).material_index = mat_index
        prev = cur


def slab_half():
    return CELL_HALF - JOINT


def tile_materials():
    mats = {
        "mortar": make_material("mortar", MORTAR),
        "slab": make_material("slab", SLAB),
        "slab_side": make_material("slab_side", SLAB_SIDE),
        "worn": make_material("worn", WORN),
        "crack": make_material("crack", CRACK),
        "crack_core": make_material("crack_core", CRACK_CORE),
        "edge_slab": make_material("edge_slab", EDGE_SLAB),
        "edge_panel": make_material("edge_panel", EDGE_PANEL),
        "moss": make_material("moss", MOSS),
        "vein": make_material("vein", VEIN),
    }
    for step in range(WORN_STEPS):
        t = (step + 1) / (WORN_STEPS + 1)
        mats[f"worn_{step}"] = make_material(
            f"worn_{step}", tuple(SLAB[i] + (WORN[i] - SLAB[i]) * t for i in range(3)))
    return mats


def build_tile(tile_id):
    mats = tile_materials()
    order = list(mats.keys())
    idx = {k: i for i, k in enumerate(order)}

    bm = bmesh.new()
    add_ground(bm, idx["mortar"])
    s = slab_half()

    if tile_id == "floor_base":
        add_slab(bm, rect(-s, -s, s, s), idx["slab_side"], idx["slab"])
    elif tile_id == "floor_a":
        # The groove runs along world Y: on screen it is a diagonal from the left tip's
        # upper edge to the bottom tip's lower edge, splitting the diamond in two.
        g = GROOVE_HALF
        add_slab(bm, rect(-s, -s, -g, s), idx["slab_side"], idx["slab"])
        add_slab(bm, rect(g, -s, s, s), idx["slab_side"], idx["slab"])
    elif tile_id == "floor_b":
        c = CORNER_CUT
        footprint = [(-s, -s), (s - c, -s), (s, -s + c), (s, s), (-s, s)]  # right tip (+X, -Y) cut
        add_slab(bm, footprint, idx["slab_side"], idx["slab"])
    elif tile_id == "floor_worn":
        top = add_slab(bm, rect(-s, -s, s, s), idx["slab_side"], idx["slab"])
        inset_face(bm, top, 0.08)
        # Reshape the inner face into an off-centre, irregular depression outline.
        outline = [(-0.20, -0.17), (0.10, -0.24), (0.22, -0.02), (-0.06, 0.12)]
        for v, (x, y) in zip(sorted(top.verts, key=lambda v: math.atan2(v.co.y, v.co.x)),
                             sorted(outline, key=lambda p: math.atan2(p[1], p[0]))):
            v.co.x, v.co.y = x, y
        # A few shallow terraces instead of one hard step: the rim of the wear reads soft.
        # Each terrace blends from SLAB to WORN, so the patch has no hard colour edge either.
        for step in range(WORN_STEPS):
            ring = inset_face(bm, top, WORN_STEP_INSET, drop=WORN_DEPTH / WORN_STEPS)
            for f in ring:
                f.material_index = idx[f"worn_{step}"]
        top.material_index = idx["worn"]
        add_crack(bm, [(0.08, 0.36), (0.15, 0.28), (0.12, 0.20), (0.24, 0.11), (0.30, 0.04)],
                  CRACK_WIDTH, DECAL_Z, idx["crack"])
    elif tile_id == "floor_edge":
        top = add_slab(bm, rect(-s, -s, s, s), idx["slab_side"], idx["edge_slab"])
        inset_face(bm, top, EDGE_RIM)
        bevel = inset_face(bm, top, EDGE_BEVEL, drop=EDGE_PANEL_DROP)
        for f in bevel:
            f.material_index = idx["edge_slab"]
        top.material_index = idx["edge_panel"]
    elif tile_id == "floor_cracked":
        add_slab(bm, rect(-s, -s, s, s), idx["slab_side"], idx["slab"])
        # One long crack across the slab with two branches: wider than floor_worn's hairline
        # and with a darker core strip on top, so it reads as a deep fracture.
        main = [(-0.36, 0.30), (-0.22, 0.20), (-0.15, 0.05), (0.02, -0.02),
                (0.10, -0.16), (0.26, -0.22), (0.36, -0.34)]
        branch_a = [(-0.15, 0.05), (-0.04, 0.16), (0.04, 0.22), (0.16, 0.34)]
        branch_b = [(0.10, -0.16), (0.04, -0.28), (-0.06, -0.37)]
        add_crack(bm, main, DEEP_CRACK_WIDTH, DECAL_Z, idx["crack"])
        add_crack(bm, main, DEEP_CRACK_CORE, DECAL_Z + 0.0004, idx["crack_core"])
        for branch in (branch_a, branch_b):
            add_crack(bm, branch, DEEP_CRACK_WIDTH * 0.75, DECAL_Z, idx["crack"], taper_start=False)
            add_crack(bm, branch, DEEP_CRACK_CORE * 0.75, DECAL_Z + 0.0004, idx["crack_core"],
                      taper_start=False)
    elif tile_id == "floor_slab":
        # One flagstone across the whole cell: no inner seam, a wider soft chamfer and two
        # faint veins along the stone.
        add_slab(bm, rect(-s, -s, s, s), idx["slab_side"], idx["slab"], chamfer=SLAB_CHAMFER)
        add_crack(bm, [(-0.32, -0.10), (-0.16, -0.02), (0.02, -0.06), (0.18, 0.04), (0.32, 0.02)],
                  0.012, DECAL_Z, idx["vein"])
        add_crack(bm, [(-0.10, 0.30), (0.00, 0.18), (0.08, 0.14), (0.20, 0.22)],
                  0.009, DECAL_Z, idx["vein"])
    elif tile_id == "floor_carved":
        # An engraved rosette: a ring, eight short radial grooves inside it and a small hub.
        add_slab(bm, rect(-s, -s, s, s), idx["slab_side"], idx["slab"])
        r, w = ROSETTE_RING
        add_ring(bm, r, w, DECAL_Z, idx["crack"])
        r0, r1 = ROSETTE_SPOKE_SPAN
        for k in range(ROSETTE_SPOKES):
            a = 2 * math.pi * k / ROSETTE_SPOKES + math.pi / ROSETTE_SPOKES
            ca, sa = math.cos(a), math.sin(a)
            add_crack(bm, [(r0 * ca, r0 * sa), (r1 * ca, r1 * sa)], ROSETTE_SPOKE_WIDTH,
                      DECAL_Z, idx["crack"])
        add_disc(bm, ROSETTE_HUB, DECAL_Z, idx["crack"], segments=16)
    elif tile_id == "floor_moss":
        # Moss grows out of the joint strip and creeps over the slab's chamfer along the two
        # edges of the left tip (-X, +Y), with one more patch on the far edge, and covers the
        # slab top in that corner. The patches drape over the mortar and the chamfer
        # (MOSS_LIFT above them). Most of the stone stays bare, so the theme's tint shows.
        add_slab(bm, rect(-s, -s, s, s), idx["slab_side"], idx["slab"])
        height = square_slab_height(s)
        jm = CELL_HALF - JOINT / 2  # centre line of the joint strip
        patches = [
            # (centre, radii (x, y) per spoke)
            ((-jm, 0.27), [(0.045, 0.10), (0.050, 0.07), (0.040, 0.12), (0.048, 0.09), (0.042, 0.11), (0.050, 0.08)]),
            ((-jm, -0.08), [(0.038, 0.06), (0.044, 0.05), (0.036, 0.07), (0.042, 0.05), (0.040, 0.06), (0.036, 0.05)]),
            ((-0.20, jm), [(0.09, 0.046), (0.12, 0.040), (0.10, 0.050), (0.11, 0.042), (0.08, 0.046), (0.10, 0.040)]),
            ((jm, -0.20), [(0.040, 0.06), (0.044, 0.05), (0.038, 0.06), (0.044, 0.05), (0.040, 0.06), (0.042, 0.05)]),
            # the corner of the left tip, on the slab top, and two small satellites
            ((-s + 0.07, s - 0.07), [(0.12, 0.10), (0.10, 0.13), (0.13, 0.11), (0.09, 0.14),
                                     (0.11, 0.09), (0.14, 0.10), (0.10, 0.12), (0.12, 0.11)]),
            ((-s + 0.24, s - 0.10), [(0.04, 0.03), (0.03, 0.04), (0.05, 0.03), (0.03, 0.04), (0.04, 0.03)]),
            ((-s + 0.10, s - 0.25), [(0.03, 0.04), (0.04, 0.03), (0.03, 0.05), (0.04, 0.03), (0.03, 0.04)]),
        ]
        for center, radii in patches:
            add_draped_blob(bm, center, radii, height, idx["moss"])
    else:
        raise ValueError(f"unknown tile id {tile_id!r}")

    finish_mesh(bm, tile_id, mats, order, max_z=DECAL_MAX_Z)


def finish_mesh(bm, name, mats, order, max_z):
    for f in bm.faces:
        f.smooth = False
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for k in order:
        mesh.materials.append(mats[k])
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)

    zs = [v.co.z for v in mesh.vertices]
    if max(zs) > max_z or min(zs) < 0.0:
        raise RuntimeError(f"{name}: relief out of range ({min(zs)}..{max(zs)})")


def star_polygon(points, outer, inner, angle0):
    pts = []
    for k in range(2 * points):
        r = outer if k % 2 == 0 else inner
        a = angle0 + math.pi * k / points
        pts.append((r * math.cos(a), r * math.sin(a)))
    return pts


def build_medallion():
    mats = {
        "stone": make_material("stone", SLAB),
        "band": make_material("band", EDGE_PANEL),
        "gold": make_material("gold", GOLD, roughness=GOLD_ROUGHNESS, specular=GOLD_SPECULAR,
                              metallic=GOLD_METALLIC),
    }
    order = list(mats.keys())
    idx = {k: i for i, k in enumerate(order)}
    bm = bmesh.new()
    seg = MEDALLION_SEGMENTS

    # Stone disc (the medallion's ground), the darker outer band and the inlays above it.
    add_disc(bm, MEDALLION_RADIUS, MEDALLION_Z, idx["stone"], segments=seg)
    b0, b1 = MEDALLION_BAND
    add_ring(bm, (b0 + b1) / 2, b1 - b0, MEDALLION_Z + INLAY_EPS / 2, idx["band"], segments=seg)
    for r, w in MEDALLION_RINGS:
        add_ring(bm, r, w, MEDALLION_Z + INLAY_EPS, idx["gold"], segments=seg)

    # 12-point star: a gold band from the star outline in to the STAR_HOLE ring. Built as
    # quads between each outline vertex and the matching point on the hole circle.
    outline = star_polygon(STAR_POINTS, STAR_OUTER, STAR_INNER, math.pi / 4)
    z = MEDALLION_Z + INLAY_EPS
    outer_vs = [bm.verts.new((x, y, z)) for x, y in outline]
    hole_vs = []
    for x, y in outline:
        a = math.atan2(y, x)
        hole_vs.append(bm.verts.new((STAR_HOLE * math.cos(a), STAR_HOLE * math.sin(a), z)))
    n = len(outline)
    for k in range(n):
        j = (k + 1) % n
        bm.faces.new([hole_vs[k], outer_vs[k], outer_vs[j], hole_vs[j]]).material_index = idx["gold"]
    # A faint stone outline inside the star so its points read on the gold.
    inner_outline = star_polygon(STAR_POINTS, STAR_OUTER - 0.16, STAR_INNER - 0.06, math.pi / 4)
    for k in range(n):
        a, b = inner_outline[k], inner_outline[(k + 1) % n]
        add_crack(bm, [a, b], 0.035, z + INLAY_EPS, idx["band"])

    add_disc(bm, MEDALLION_CORE, MEDALLION_Z + INLAY_EPS, idx["gold"], segments=32)

    finish_mesh(bm, MEDALLION_ID, mats, order, max_z=DECAL_MAX_Z)


def render_tile(tile_id, out_dir):
    clean_scene()
    out_path = os.path.join(out_dir, f"{tile_id}.png")
    setup_render(out_path)
    setup_lighting()
    setup_camera()
    build_tile(tile_id)
    bpy.ops.render.render(write_still=True)
    return out_path


def render_medallion(out_dir):
    clean_scene()
    out_path = os.path.join(out_dir, f"{MEDALLION_ID}.png")
    setup_render(out_path, res=MEDALLION_RES)
    setup_lighting()
    setup_camera(ortho_scale=MEDALLION_ORTHO_SCALE, distance=MEDALLION_CAMERA_DISTANCE)
    build_medallion()
    bpy.ops.render.render(write_still=True)
    return out_path


def main():
    args = parse_args()
    out_dir = os.path.abspath(args.get("out", os.path.join("public", "assets", "tiles", "floor")))
    os.makedirs(out_dir, exist_ok=True)
    written = [render_tile(t, out_dir) for t in TILE_IDS]
    written.append(render_medallion(out_dir))
    print("wrote floor tiles:")
    for p in written:
        print(f"  {p}")


main()
