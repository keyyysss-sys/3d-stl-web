"""Builds a picture from exported toolpaths. Every bead in the image is one extrusion move from the slicer.

blender -b -P render.py -- <paths-dir> <out-dir> <slug> [--size 1200x1200] [--samples 64] [--cut 0.6]
    [--view AZ,EL] [--shift X,Y] [--fill 0.7] [--nozzle] [--oidn DIR] [--field '#hex'] [--filament '#hex']

With --above PIXELS_PER_MM the camera looks straight down and nothing is behind the part but its own shadow, so it can
be laid on any surface at its true size. That also writes <name>.json: where the part sits inside the picture, in mm.
"""
import argparse, json, math, os, subprocess, sys
import bpy, numpy as np
from mathutils import Matrix, Vector

ap = argparse.ArgumentParser()
ap.add_argument("paths"); ap.add_argument("out"); ap.add_argument("slug")
ap.add_argument("--size", default="1200x1200"); ap.add_argument("--samples", type=int, default=64)
ap.add_argument("--cut", type=float, default=1.0); ap.add_argument("--view", default="38,30")
ap.add_argument("--shift", default="0,0"); ap.add_argument("--fill", type=float, default=0.7)
ap.add_argument("--nozzle", help="where the nozzle sits: RIGHT,BACK weights"); ap.add_argument("--oidn", default="")
ap.add_argument("--field"); ap.add_argument("--filament"); ap.add_argument("--name"); ap.add_argument("--turn", type=float, default=0)
ap.add_argument("--stand", default=""); ap.add_argument("--assemble", default=""); ap.add_argument("--threads", type=int, default=0)
ap.add_argument("--above", type=float, default=0)
a = ap.parse_args(sys.argv[sys.argv.index("--") + 1:])
W, H = map(int, a.size.split("x"))
meta = json.load(open(os.path.join(a.paths, a.slug + ".json")))
pts = np.fromfile(os.path.join(a.paths, a.slug + ".f32"), dtype=np.float32).reshape(-1, 2)
last = max(1, round(meta["layers"] * a.cut))

def linear(h):
    c = np.array([int(h.lstrip("#")[i:i + 2], 16) / 255 for i in (0, 2, 4)])
    return tuple(np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4))

# --- beads -------------------------------------------------------------------------------------------
RING = np.array([(math.cos(t), math.sin(t)) for t in np.linspace(0, 2 * math.pi, 10, endpoint=False)])
RING = np.sign(RING) * np.abs(RING) ** np.array([0.75, 0.62])  # a squashed bead: flat top and bottom, round sides
K = len(RING)
verts, faces, count = [], [], 0
for start, n, layer, z, w, h, kind in meta["index"]:
    if layer > last or n < 2:
        continue
    p = pts[start:start + n].astype(np.float64)
    closed = n > 3 and np.hypot(*(p[0] - p[-1])) < w * 1.2
    if closed:
        p = np.vstack([p, p[:1]]) if np.hypot(*(p[0] - p[-1])) > 1e-4 else p
    d = np.diff(p, axis=0); ln = np.hypot(d[:, 0], d[:, 1]); ok = ln > 1e-5
    p = np.vstack([p[:1], p[1:][ok]]); d = d[ok] / ln[ok, None]
    m = len(p)
    if m < 2:
        continue
    seg = np.column_stack([-d[:, 1], d[:, 0]])
    nrm = np.vstack([seg[:1], (seg[:-1] + seg[1:]) / 2, seg[-1:]])
    if closed:
        nrm[0] = nrm[-1] = (seg[0] + seg[-1]) / 2
    l2 = np.maximum((nrm ** 2).sum(1), 0.25)
    nrm = nrm / l2[:, None]
    ring = np.empty((m, K, 3))
    ring[:, :, 0] = p[:, None, 0] + nrm[:, None, 0] * RING[None, :, 0] * w / 2
    ring[:, :, 1] = p[:, None, 1] + nrm[:, None, 1] * RING[None, :, 0] * w / 2
    ring[:, :, 2] = z - h / 2 + RING[None, :, 1] * h * 0.53
    i = count + np.arange(m - 1)[:, None] * K + np.arange(K)[None, :]
    j = count + np.arange(m - 1)[:, None] * K + (np.arange(K)[None, :] + 1) % K
    faces.append(np.stack([i, j, j + K, i + K], -1).reshape(-1, 4))
    if not closed:
        c0 = count + np.arange(K); c1 = c0 + (m - 1) * K
        for c in (c0[::-1], c1):
            faces.append(np.stack([np.full(K // 2 - 1, c[0]), c[1:K - 2:2], c[2:K - 1:2], c[3::2]], -1))
    verts.append(ring.reshape(-1, 3)); count += m * K
V = np.concatenate(verts); F = np.concatenate(faces)
mid = (V.min(0) + V.max(0)) / 2; V -= [mid[0], mid[1], V[:, 2].min()]
if a.assemble:  # two parts are printed corner to corner; put the first one back where it belongs
    one = V[:, 0] + V[:, 1] < 2.9; V[one] += np.array([float(v) for v in a.assemble.split(",")])
    mid2 = (V.min(0) + V.max(0)) / 2; V[:, :2] -= mid2[:2]
if a.turn:
    c, s = math.cos(math.radians(a.turn)), math.sin(math.radians(a.turn)); V[:, :2] = V[:, :2] @ np.array([[c, s], [-s, c]])
if a.stand:  # show the part the way it is used, not the way it was printed
    R = np.array(Matrix.Rotation(math.radians(float(a.stand.split(",")[1])), 3, a.stand.split(",")[0]))
    V = V @ R.T; mid = (V.min(0) + V.max(0)) / 2; V -= [mid[0], mid[1], V[:, 2].min()]
print(f"beads: {len(V):,} vertices, {len(F):,} faces")

bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
me = bpy.data.meshes.new("part")
me.vertices.add(len(V)); me.vertices.foreach_set("co", V.astype(np.float32).ravel())
me.loops.add(F.size); me.loops.foreach_set("vertex_index", F.astype(np.int32).ravel())
me.polygons.add(len(F)); me.polygons.foreach_set("loop_start", np.arange(0, F.size, 4, dtype=np.int32)); me.polygons.foreach_set("loop_total", np.full(len(F), 4, dtype=np.int32))
me.polygons.foreach_set("use_smooth", np.ones(len(F), dtype=bool)); me.update()
part = bpy.data.objects.new("part", me); S.collection.objects.link(part)

def plastic(name, colour, rough=0.38, **kw):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*colour, 1); b.inputs["Roughness"].default_value = rough
    for k, v in kw.items():
        b.inputs[k.replace("_", " ")].default_value = v
    return m
me.materials.append(plastic("filament", linear(a.filament or meta["filament"]), 0.36))

# --- floor, wide enough that a long lens never sees the end of it ------------------------------------------
size = np.linalg.norm(V.max(0) - V.min(0)); top = V[:, 2].max()
az, el = [math.radians(float(v)) for v in a.view.split(",")]
g = 60 * size; bm = bpy.data.meshes.new("field"); bm.from_pydata([(-g, -g, -0.02), (g, -g, -0.02), (g, g, -0.02), (-g, g, -0.02)], [], [(0, 1, 2, 3)])
bm.materials.append(plastic("field", linear(a.field or meta["field"]), 0.95, Specular_IOR_Level=0.0)); floor = bpy.data.objects.new("field", bm); S.collection.objects.link(floor)
if a.above: floor.is_shadow_catcher = True; S.render.film_transparent = True

# --- a plain brass nozzle, resting where the last bead ended --------------------------------------------
if a.nozzle:
    li = [r for r in meta["index"] if r[2] == last]
    # A point on this layer's outer wall, picked so the nozzle does not hide the part.
    cand = np.vstack([pts[r[0]:r[0] + r[1]] for r in li if r[6] == 0]) - mid[:2]
    if a.turn: cand = cand @ np.array([[c, s], [-s, c]])
    cam2 = np.array([math.cos(az), math.sin(az)]); right = np.array([-cam2[1], cam2[0]])
    wr, wb = map(float, a.nozzle.split(",")); tip = cand[np.argmax(cand @ right * wr - cand @ cam2 * wb)]
    def lathe(name, prof2, mat, seg=96, hexes=()):
        vs, fs = [], []
        for r, z in prof2:
            for k in range(seg):
                t = 2 * math.pi * k / seg
                rr = r if (r, z) not in hexes else r / max(math.cos((t + math.pi / 6) % (math.pi / 3) - math.pi / 6), 0.5)
                vs.append((tip[0] + rr * math.cos(t), tip[1] + rr * math.sin(t), top + z))
        for i in range(len(prof2) - 1):
            for k in range(seg): fs.append((i * seg + k, i * seg + (k + 1) % seg, (i + 1) * seg + (k + 1) % seg, (i + 1) * seg + k))
        fs += [tuple(range(seg))[::-1], tuple(range((len(prof2) - 1) * seg, len(prof2) * seg))]
        g = bpy.data.meshes.new(name); g.from_pydata(vs, [], fs); g.materials.append(mat)
        o = bpy.data.objects.new(name, g); S.collection.objects.link(o)
        g.polygons.foreach_set("use_smooth", np.ones(len(g.polygons), dtype=bool)); g.use_auto_smooth = True; g.auto_smooth_angle = math.radians(28)
    brass = plastic("brass", (0.72, 0.42, 0.13), 0.24, Metallic=1.0)
    steel = plastic("steel", (0.42, 0.42, 0.44), 0.35, Metallic=1.0)
    sock = plastic("sock", (0.012, 0.012, 0.014), 0.55)
    hx = [(3.0, 2.6), (3.0, 5.2)]
    lathe("nozzle", [(0.2, 0), (0.42, 0), (2.4, 2.0), (2.6, 2.3), *hx, (2.6, 5.5), (2.45, 5.6), (2.45, 6.4)], brass, hexes=hx)
    lathe("block", [(0.5, 6.2), (6.2, 6.2), (6.8, 6.8), (6.8, 16.4), (6.2, 17)], sock)
    lathe("tube", [(1.55, 16.8), (1.55, 24), (4.6, 24), (4.6, 80)], steel)

# --- camera: long lens, framed on the part ---------------------------------------------------------------
cam = bpy.data.cameras.new("cam"); cam.lens = 110; cam.sensor_width = 36; cam.sensor_fit = "HORIZONTAL" if W >= H else "VERTICAL"
if H > W: cam.sensor_height = 36
co = bpy.data.objects.new("cam", cam); S.collection.objects.link(co); S.camera = co
look = -Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)))
rot = look.to_track_quat("-Z", "Y"); R = np.array(rot.to_matrix())
Q = (V[:: max(1, len(V) // 60000)]) @ R
lo, hi = Q.min(0), Q.max(0)
halfw = 18 / 110; aspect = W / H
sx, sy = (halfw, halfw / aspect) if W >= H else (halfw * aspect, halfw)
dist = max((hi[0] - lo[0]) / 2 / sx, (hi[1] - lo[1]) / 2 / sy) / a.fill + (hi[2] - lo[2]) / 2
ox, oy = map(float, a.shift.split(","))
centre = R @ np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2])
cam.shift_x, cam.shift_y = -ox, -oy
co.rotation_euler = rot.to_euler(); co.location = Vector(centre) - look * dist
cam.clip_end = dist * 20; cam.clip_start = dist / 100
if a.above:  # straight down and without perspective, so a millimetre is the same everywhere in the picture
    lo, hi = V.min(0), V.max(0); reach = hi[2] * 0.58 + 12  # how far the shadow falls to the right and down
    W, H = (round((hi[i] - lo[i] + 12 + reach) * a.above) for i in (0, 1))
    cam.type, cam.sensor_fit, cam.ortho_scale = "ORTHO", "AUTO", max(W, H) / a.above; cam.shift_x = cam.shift_y = 0
    co.rotation_euler = (0, 0, 0); co.location = (lo[0] - 12 + W / a.above / 2, hi[1] + 12 - H / a.above / 2, 1000); cam.clip_start, cam.clip_end = 1, 2000

# --- light: a wide soft sun raking across the layers, a weak one opposite, and an even sky -----------------
def sun(turn, up, soft, power):
    l = bpy.data.lights.new("l", "SUN"); l.angle = math.radians(soft); l.energy = power
    o = bpy.data.objects.new("l", l); t = az + math.radians(turn); e = math.radians(up)
    o.rotation_euler = (-Vector((math.cos(t) * math.cos(e), math.sin(t) * math.cos(e), math.sin(e)))).to_track_quat("-Z", "Y").to_euler(); S.collection.objects.link(o)
if a.above:
    az, sky = 0, 0.85; sun(135, 56, 16, 2.9); lit = 2.9 * math.sin(math.radians(56)) / math.pi + sky
else: sky = 0.5; sun(-108, 38, 26, 3.6); sun(64, 30, 50, 0.7)
w = bpy.data.worlds.new("w"); S.world = w; w.use_nodes = True
w.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1); w.node_tree.nodes["Background"].inputs[1].default_value = sky

# --- render --------------------------------------------------------------------------------------------------
S.render.engine = "CYCLES"; c = S.cycles; c.device = "CPU"; c.samples = a.samples; c.use_adaptive_sampling = False; c.use_denoising = False
c.max_bounces = 5; c.diffuse_bounces = 3; c.glossy_bounces = 3; c.caustics_reflective = c.caustics_refractive = False; c.sample_clamp_indirect = 4
if a.threads: S.render.threads_mode = "FIXED"; S.render.threads = a.threads
S.render.resolution_x, S.render.resolution_y, S.render.resolution_percentage = W, H, 100
bpy.context.view_layer.cycles.denoising_store_passes = True
S.use_nodes = True; T = S.node_tree; T.nodes.clear()
rl = T.nodes.new("CompositorNodeRLayers"); name = a.name or a.slug
os.makedirs(a.out, exist_ok=True); tmp = os.path.join(a.out, "tmp-" + name)
fo = T.nodes.new("CompositorNodeOutputFile"); fo.base_path = tmp; fo.format.file_format = "OPEN_EXR"; fo.format.color_depth = "32"; fo.file_slots.clear()
for k, sock_ in (("c", "Image"), ("a", "Denoising Albedo"), ("n", "Denoising Normal")):
    fo.file_slots.new(k); T.links.new(rl.outputs[sock_], fo.inputs[k])
S.render.filepath = os.path.join(tmp, "x.png"); bpy.ops.render.render(write_still=False)

def load(k):
    im = bpy.data.images.load(os.path.join(tmp, f"{k}{S.frame_current:04d}.exr")); im.colorspace_settings.name = im.colorspace_settings.name
    buf = np.empty(W * H * 4, dtype=np.float32); im.pixels.foreach_get(buf); return buf.reshape(H, W, 4)
def pfm(path, d):
    with open(path, "wb") as f: f.write(f"PF\n{W} {H}\n-1.0\n".encode()); f.write(d.astype("<f4").tobytes())
img = {k: load(k) for k in "can"}
alpha = img["c"][:, :, 3]
if a.above:  # again without the floor, to tell the part from its shadow
    floor.hide_render = True; c.samples = 12; c.max_bounces = 0; bpy.ops.render.render(write_still=False); bpy.data.images.remove(bpy.data.images[0]); solid = load("c")[:, :, 3].copy()
def clean(d):
    if not a.oidn: return d
    for k, v in (("c", d), ("a", img["a"][:, :, :3]), ("n", img["n"][:, :, :3])): pfm(os.path.join(tmp, k + ".pfm"), v)
    subprocess.run([os.path.join(a.oidn, "bin/oidnDenoise"), "--hdr", tmp + "/c.pfm", "--alb", tmp + "/a.pfm", "--nrm", tmp + "/n.pfm", "-o", tmp + "/o.pfm"], check=True, stdout=subprocess.DEVNULL, env={**os.environ, "LD_LIBRARY_PATH": os.path.join(a.oidn, "lib")})
    raw = open(tmp + "/o.pfm", "rb").read(); return np.frombuffer(raw[-W * H * 12:], dtype="<f4").reshape(H, W, 3)
out = clean(img["c"][:, :, :3])
# Set the exposure from the backdrop, so a field comes out as the colour it was asked for.
if a.above:
    alpha = np.clip(clean(np.repeat(alpha[:, :, None], 3, 2)).mean(2), 0, 1)
    # Lighter shadows than the real ones, so the surface still shows through them. The faintest shade reaches the picture's edge, so it goes.
    shade = np.clip((alpha - solid) / np.maximum(1 - solid, 1e-3), 0, 1); shade = 0.6 * np.clip((shade - 0.06) / 0.94, 0, 1); shade[shade < 0.012] = 0
    alpha = solid + (1 - solid) * shade; out = out / np.maximum(alpha, 1e-4)[:, :, None] / lit
lum = np.array([0.2126, 0.7152, 0.0722]); cw, ch = W // 12, H // 12; patch = np.concatenate([out[y:y + ch, x:x + cw].reshape(-1, 3) for y in (0, H - ch) for x in (0, W - cw)])
if not a.above: out = out * np.clip(np.dot(linear(a.field or meta["field"]), lum) / np.median(patch @ lum), 0.6, 2.4)
# Leave mid-tones alone and roll the highlights off gently, so a colour field stays the colour it was given.
x = np.maximum(out, 0); x = np.where(x < 0.7, x, 0.7 + 0.3 * (1 - np.exp(-(x - 0.7) / 0.3)))
srgb = np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - 0.055)
rgba = np.dstack([np.clip(srgb, 0, 1), alpha if a.above else np.ones((H, W))]).astype(np.float32)
if a.above:  # trim to what can be seen, and note where the part itself sits (rows run from the bottom up)
    ys, xs = np.where(alpha.max(1) > 0)[0], np.where(alpha.max(0) > 0)[0]; x0, x1, y0, y1 = xs[0], xs[-1] + 1, ys[0], ys[-1] + 1
    json.dump({"wide": round(float(hi[0] - lo[0]), 1), "deep": round(float(hi[1] - lo[1]), 1), "left": round(12 - x0 / a.above, 2), "top": round(12 - (H - y1) / a.above, 2),
               "pictureWide": round((x1 - x0) / a.above, 2), "pictureDeep": round((y1 - y0) / a.above, 2)}, open(os.path.join(a.out, name + ".json"), "w"))
    rgba = np.ascontiguousarray(rgba[y0:y1, x0:x1]); H, W = rgba.shape[:2]
o = bpy.data.images.new("o", W, H, alpha=bool(a.above), float_buffer=False); o.alpha_mode = "STRAIGHT" if a.above else o.alpha_mode; o.colorspace_settings.name = "Non-Color" if "Non-Color" in [i.name for i in type(o.colorspace_settings).bl_rna.properties["name"].enum_items] else o.colorspace_settings.name
o.pixels.foreach_set(rgba.ravel()); o.filepath_raw = os.path.join(a.out, name + ".png"); o.file_format = "PNG"; o.save()
import shutil; shutil.rmtree(tmp)
print("saved", name, f"{W}x{H}" if a.above else ("field at corner", (srgb[-20, 20] * 255).round().astype(int).tolist()))
