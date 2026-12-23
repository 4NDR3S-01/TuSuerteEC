"""Película de la portada: un boleto desde la compra hasta la entrega, en una sola toma (tiempos de 1 a 240).

blender -b -P design/pelicula/pelicula.py -- --vista pc|movil --cuadros 1,61,121 --salida DIR [--muestras 32] [--escala 100]

Fondo transparente: el color de cada escena lo pone la página, así la película se funde con el sitio en claro y oscuro.
"""
import bpy, math, random, sys, os, argparse
from mathutils import Vector, Matrix, Euler
from mathutils.geometry import delaunay_2d_cdt

ap = argparse.ArgumentParser()
ap.add_argument('--vista', default='pc'); ap.add_argument('--cuadros', default='1'); ap.add_argument('--salida', default='/tmp')
ap.add_argument('--muestras', type=int, default=32); ap.add_argument('--escala', type=int, default=100); ap.add_argument('--hilos', type=int, default=0)
A = ap.parse_args(sys.argv[sys.argv.index('--') + 1:])
ART = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'art')
MOVIL = A.vista == 'movil'

bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
R = S.render
R.engine = 'CYCLES'; S.cycles.device = 'CPU'; S.cycles.samples = A.muestras; S.cycles.use_denoising = True; S.cycles.denoiser = 'OPENIMAGEDENOISE'
S.cycles.denoising_prefilter = 'FAST'; S.cycles.denoising_quality = 'BALANCED'; S.cycles.adaptive_threshold = 0.05; S.cycles.max_bounces = 3; S.cycles.caustics_reflective = False; S.cycles.caustics_refractive = False; S.cycles.seed = 3; R.use_persistent_data = True; R.film_transparent = True
R.resolution_x, R.resolution_y = (720, 864) if MOVIL else (1440, 810); R.resolution_percentage = A.escala
R.image_settings.file_format = 'PNG'; R.image_settings.color_mode = 'RGBA'
if A.hilos: R.threads_mode = 'FIXED'; R.threads = A.hilos
S.view_settings.view_transform = 'Standard'

lin = lambda h: tuple((c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4) for c in (int(h[i:i + 2], 16) / 255 for i in (1, 3, 5))) + (1,)
NIGHT, ORANGE, SKY, WHITE, BLUE = map(lin, ('#0d1b45', '#ff7a1a', '#cddbff', '#ffffff', '#1746d1'))

# ---------- materiales ----------
def material(name, color=None, image=None, image2=None, rough=0.55, tint=None, emit=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']
    b.inputs['Roughness'].default_value = rough; b.inputs['Specular IOR Level'].default_value = 0.5 if rough < 0.5 else 0.12
    out = None
    if color: b.inputs['Base Color'].default_value = color
    if image:
        def tex(f):
            t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(os.path.join(ART, f + '.png'), check_existing=True); t.extension = 'EXTEND'; return t.outputs['Color']
        out = tex(image)
        if image2:
            mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.name = 'Cambio'; mix.inputs[0].default_value = 0
            nt.links.new(out, mix.inputs[6]); nt.links.new(tex(image2), mix.inputs[7]); out = mix.outputs[2]
        if tint:
            mul = nt.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.name = 'Tinte'; mul.inputs[0].default_value = 1
            nt.links.new(out, mul.inputs[6]); mul.inputs[7].default_value = tint; out = mul.outputs[2]
        nt.links.new(out, b.inputs['Base Color'])
        if emit: nt.links.new(out, b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = emit
    return m
def cambio(m, v): m.node_tree.nodes['Cambio'].inputs[0].default_value = v

# ---------- papel troquelado ----------
def arc(cx, cy, r, a0, a1, n=10): return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]
def side(x, y0, y1, into, r=0.032, step=0.125):
    """Borde vertical con el troquel: medias lunas pequeñas"""
    pts = []; n = max(1, int(abs(y1 - y0) / step)); d = 1 if y1 > y0 else -1; gap = abs(y1 - y0) / n
    for i in range(n):
        c = y0 + d * gap * (i + 0.5)
        a0, a1 = (-90, 90) if into > 0 else (270, 90)
        if d < 0: a0, a1 = a1, a0
        pts += arc(x, c, r, a0, a1, 6)
    return pts
def outline(w, h, left, right, bite=0.13):
    b = bite; pts = []
    pts += arc(0, 0, b, 90, 0); pts += arc(w, 0, b, 180, 90)
    pts += side(w, b, h - b, -1) if right else []
    pts += arc(w, h, b, 270, 180); pts += arc(0, h, b, 360, 270)
    pts += side(0, h - b, b, 1) if left else []
    clean = [pts[0]]
    for p in pts[1:]:
        if (Vector(p) - Vector(clean[-1])).length > 1e-4: clean.append(p)
    if (Vector(clean[0]) - Vector(clean[-1])).length < 1e-4: clean.pop()
    return clean
def paper(name, w, h, front, back, edge, left=False, right=False, x0=0.0, bend=0.0, t=0.022, grid=0.16):
    """Hoja con grosor, algo curvada; `x0` la sitúa dentro del boleto completo"""
    pts = outline(w, h, left, right); n = len(pts)
    inner = [(i * grid + grid / 2, j * grid + grid / 2) for i in range(int(w / grid)) for j in range(int(h / grid))]
    inner = [p for p in inner if 0.05 < p[0] < w - 0.05 and 0.05 < p[1] < h - 0.05 and min((Vector(p) - Vector(c)).length for c in ((0, 0), (w, 0), (0, h), (w, h))) > 0.19]
    v2, _, tris, *_ = delaunay_2d_cdt([Vector(p) for p in pts + inner], [(i, (i + 1) % n) for i in range(n)], [], 1, 1e-6)
    rim = {}
    for f in tris:
        for a, b in ((f[0], f[1]), (f[1], f[2]), (f[2], f[0])):
            if (b, a) in rim: del rim[(b, a)]
            else: rim[(a, b)] = 1
    curve = lambda x, y: bend * ((x + x0 - 2.15) ** 2) * 0.05 + bend * 0.03 * math.sin(y * 1.3)
    N0 = len(v2)
    verts = [(p.x + x0 - 2.15, p.y - h / 2, curve(p.x, p.y) + z) for z in (t / 2, -t / 2) for p in v2]
    # El canto usa sus propios vértices: si los comparte, el sombreado suave dibuja pliegues falsos
    M = len(verts); verts = verts + verts
    faces = [tuple(f) for f in tris] + [tuple(i + N0 for i in reversed(f)) for f in tris] + [(M + a, M + a + N0, M + b + N0, M + b) for a, b in rim]
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces)
    for m in (front, back, edge): me.materials.append(m)
    uv = me.uv_layers.new()
    for k, poly in enumerate(me.polygons):
        poly.material_index = 0 if k < len(tris) else 1 if k < 2 * len(tris) else 2
        poly.use_smooth = k < 2 * len(tris)
        for li in poly.loop_indices:
            c = verts[me.loops[li].vertex_index]; u = (c[0] + 2.15 - x0) / w
            uv.data[li].uv = (u if k < len(tris) else 1 - u, (c[1] + h / 2) / h)
    o = bpy.data.objects.new(name, me); S.collection.objects.link(o); return o

edgeM = material('Canto', lin('#c3cee9')); backM = material('Dorso', image='back')
mainM = material('Cuerpo', image='main', image2='main_stamp'); stubM = material('Talon', image='stub', image2='stub_num')
ticket = bpy.data.objects.new('Boleto', None); S.collection.objects.link(ticket)
cuerpo = paper('cuerpo', 3.0, 2.0, mainM, backM, edgeM, right=True, bend=0.55); cuerpo.parent = ticket
talon = paper('talon', 1.3, 2.0, stubM, backM, edgeM, left=True, x0=3.0, bend=0.55); talon.parent = ticket

# ---------- utilería ----------
def box(name, size, mats, bevel=0.03, segs=4, parent=None):
    bpy.ops.mesh.primitive_cube_add(size=1); o = bpy.context.object; o.name = name; o.scale = size; bpy.ops.object.transform_apply(scale=True)
    for m in mats: o.data.materials.append(m)
    b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = segs; b.limit_method = 'ANGLE'
    for p in o.data.polygons: p.use_smooth = True
    if parent: o.parent = parent
    return o
def card(name, w, h, m, parent, loc, rot=(0, 0, 0), r=0.0):
    pts = [(0, 0), (w, 0), (w, h), (0, h)] if not r else arc(r, r, r, 180, 270) + arc(w - r, r, r, 270, 360) + arc(w - r, h - r, r, 0, 90) + arc(r, h - r, r, 90, 180)
    me = bpy.data.meshes.new(name); me.from_pydata([(x - w / 2, y - h / 2, 0) for x, y in pts], [], [tuple(range(len(pts)))]); me.materials.append(m)
    uv = me.uv_layers.new()
    for li, l in enumerate(me.loops): p = pts[l.vertex_index]; uv.data[li].uv = (p[0] / w, p[1] / h)
    o = bpy.data.objects.new(name, me); S.collection.objects.link(o); o.parent = parent; o.location = loc; o.rotation_euler = rot; return o

# Celular
phone = bpy.data.objects.new('Celular', None); S.collection.objects.link(phone)
def slab(name, w, h, d, r, m, parent):
    c = bpy.data.curves.new(name, 'CURVE'); c.dimensions = '2D'; c.fill_mode = 'BOTH'; c.extrude = d / 2 - 0.03; c.bevel_depth = 0.03; c.bevel_resolution = 4
    pts = arc(r, r, r, 180, 270, 12) + arc(w - r, r, r, 270, 360, 12) + arc(w - r, h - r, r, 0, 90, 12) + arc(r, h - r, r, 90, 180, 12)
    s = c.splines.new('POLY'); s.points.add(len(pts) - 1)
    for p, q in zip(s.points, pts): p.co = (q[0] - w / 2, q[1] - h / 2, 0, 1)
    s.use_cyclic_u = True; o = bpy.data.objects.new(name, c); c.materials.append(m); S.collection.objects.link(o); o.parent = parent; return o
slab('carcasa', 1.62, 3.3, 0.17, 0.25, material('Carcasa', NIGHT, rough=0.28), phone)
screenM = material('Pantalla', image='phone0', image2='phone1', rough=0.22, emit=0.35)
card('pantalla', 1.55, 3.21, screenM, phone, (0, 0, 0.0865), r=0.22)

# Sello
stamp = bpy.data.objects.new('Sello', None); S.collection.objects.link(stamp)
woodM = material('Madera', ORANGE, rough=0.35); rubberM = material('Goma', BLUE, rough=0.7)
o = box('goma', (1.3, 0.72, 0.09), [rubberM], 0.03, parent=stamp); o.location.z = 0.045
o = box('base', (1.42, 0.84, 0.26), [material('Base', NIGHT, rough=0.35)], 0.06, parent=stamp); o.location.z = 0.22
prof = [(0.0, 1.72), (0.2, 1.70), (0.33, 1.58), (0.37, 1.40), (0.31, 1.2), (0.19, 1.02), (0.15, 0.82), (0.18, 0.6), (0.3, 0.44), (0.42, 0.36), (0.44, 0.33)]
me = bpy.data.meshes.new('mango'); SEG = 40
me.from_pydata([(r * math.cos(2 * math.pi * k / SEG), r * math.sin(2 * math.pi * k / SEG), z) for r, z in prof for k in range(SEG)], [], [(i * SEG + k, (i + 1) * SEG + k, (i + 1) * SEG + (k + 1) % SEG, i * SEG + (k + 1) % SEG) for i in range(len(prof) - 1) for k in range(SEG)])
me.materials.append(woodM); o = bpy.data.objects.new('mango', me); S.collection.objects.link(o); o.parent = stamp
for p in me.polygons: p.use_smooth = True
o.modifiers.new('s', 'SUBSURF').render_levels = 2

# La lista completa de boletos, en filas
miniM = [material(f'Mini{i}', image=f'mini{i}', tint=(1, 1, 1, 1), rough=0.6) for i in range(104)]
miniB = material('MiniDorso', lin('#2c3f86'))
base = [paper(f'm{i}', 4.3, 2.0, miniM[i], miniB, material(f'e{i}', lin('#8fa3dc')), t=0.05, grid=0.7).data for i in range(104)]
for o in [o for o in S.collection.objects if o.name.startswith('m') and o.name[1:].isdigit()]: bpy.data.objects.remove(o)
COLS, ROWS, DX, DY = (range(-1, 6) if not MOVIL else range(-3, 4)), range(0, 15), 4.75, 2.05
WIN = (1, 4) if not MOVIL else (0, 4)
G0 = Vector((-WIN[0] * DX, -WIN[1] * DY, 0))
random.seed(7); field = []
for c in COLS:
    for r in ROWS:
        if (c, r) == WIN: continue
        o = bpy.data.objects.new('f', base[len(field)]); S.collection.objects.link(o)
        o['p'] = (c * DX + (r % 2) * 0.0 + G0.x, r * DY + G0.y); o['d'] = (Vector((c - WIN[0], (r - WIN[1]) * 0.55)).length); o['j'] = random.uniform(-1, 1); field.append(o)
winM = material('Ganador', image='mini_win', rough=0.6, emit=0.001)
winner = paper('ganador', 4.3, 2.0, winM, backM, edgeM, bend=0.0, t=0.05)

# Caja del premio
gift = bpy.data.objects.new('Caja', None); S.collection.objects.link(gift)
boxM = material('Caja', NIGHT, rough=0.6); insideM = material('Interior', lin('#ffd3b0'), rough=0.8, ); bandM = material('Cinta', SKY, rough=0.4)
W, H, T = 2.5, 1.75, 0.07
for nm, sz, lc in (('f', (W, T, H), (0, -W / 2, H / 2)), ('b', (W, T, H), (0, W / 2, H / 2)), ('l', (T, W, H), (-W / 2, 0, H / 2)), ('r', (T, W, H), (W / 2, 0, H / 2)), ('s', (W, W, T), (0, 0, T / 2))):
    o = box('c' + nm, sz, [boxM], 0.02, 3, gift); o.location = lc
card('etiqueta', 1.15, 1.15, material('Etiqueta', image='label'), gift, (-0.42, -W / 2 - T / 2 - 0.006, 0.88), (math.pi / 2, 0, 0), 0.06)
o = box('cinta1', (0.34, 0.012, H), [bandM], 0.004, 2, gift); o.location = (0.72, -W / 2 - T / 2 - 0.004, H / 2)
lid = bpy.data.objects.new('Tapa', None); S.collection.objects.link(lid); lid.parent = gift
box('tapa', (W + 0.22, W + 0.22, 0.34), [boxM], 0.04, 4, lid)
o = box('cinta2', (0.34, W + 0.25, 0.35), [bandM], 0.03, 3, lid); o.location = (0.72, 0, 0.004)
glow = bpy.data.lights.new('luzcaja', 'POINT'); glow.color = (1, 0.62, 0.3); glow.shadow_soft_size = 0.5; go = bpy.data.objects.new('luzcaja', glow); S.collection.objects.link(go); go.parent = gift; go.location = (0, 0, 0.9)
bits = []; random.seed(11); bitM = [material(f'p{i}', c, rough=0.6) for i, c in enumerate((WHITE, SKY, NIGHT, BLUE))]
bm = []
for i, m in enumerate(bitM):
    k = bpy.data.meshes.new(f'papel{i}'); k.from_pydata([(-.09, -.05, 0), (0, -.055, .02), (.09, -.05, 0), (.09, .05, 0), (0, .055, .02), (-.09, .05, 0)], [], [(0, 1, 4, 5), (1, 2, 3, 4)]); k.materials.append(m); bm.append(k)
for i in range(90):
    o = bpy.data.objects.new('bit', random.choice(bm)); S.collection.objects.link(o); a = random.uniform(0, 2 * math.pi); q = random.uniform(0.15, 1)
    o['v'] = (math.cos(a) * q * 2.3, math.sin(a) * q * 1.6, random.uniform(4.2, 8.2)); o['w'] = (random.uniform(-9, 9), random.uniform(-9, 9), random.uniform(-9, 9)); s = random.uniform(.8, 1.5); o.scale = (s, s, s); bits.append(o)

# Suelo que solo recoge sombras
bpy.ops.mesh.primitive_plane_add(size=400); floor = bpy.context.object; floor.is_shadow_catcher = True

# ---------- luz y cámara ----------
w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (0.86, 0.91, 1, 1)
rig = bpy.data.objects.new('Luces', None); S.collection.objects.link(rig)
def area(name, loc, size, color=(1, 1, 1)):
    l = bpy.data.lights.new(name, 'AREA'); l.size = size; l.color = color; o = bpy.data.objects.new(name, l); S.collection.objects.link(o); o.parent = rig; o.location = loc
    o.rotation_euler = (Vector((0, 0, 1.2)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); return l
key = area('clave', (-5.5, -6.5, 9), 5, (1, 0.97, 0.93)); fill = area('relleno', (7, -7, 4), 7, (0.9, 0.94, 1)); rim = area('contra', (3, 7, 7), 4)
spot = bpy.data.lights.new('foco', 'SPOT'); spot.spot_size = math.radians(30); spot.spot_blend = 0.7; spot.shadow_soft_size = 0.4; so = bpy.data.objects.new('foco', spot); S.collection.objects.link(so)
cam = bpy.data.objects.new('Camara', bpy.data.cameras.new('c')); S.collection.objects.link(cam); S.camera = cam
cam.data.lens = 50; cam.data.sensor_fit = 'HORIZONTAL'; cam.data.clip_end = 500

# ---------- animación ----------
ease = lambda t: t * t * t * (t * (6 * t - 15) + 10)
clamp = lambda t: max(0.0, min(1.0, t))
ramp = lambda f, a, b: ease(clamp((f - a) / (b - a)))
def track(keys, f):
    """Valores entre poses; dentro de cada tramo acelera y frena"""
    ks = sorted(keys)
    if f <= ks[0]: return keys[ks[0]]
    for a, b in zip(ks, ks[1:]):
        if f <= b: t = ease((f - a) / (b - a)); return tuple(p + (q - p) * t for p, q in zip(keys[a], keys[b]))
    return keys[ks[-1]]
def pose(o, x, y, z, yaw, pitch, roll):
    """yaw/pitch/roll en grados: 0,0,0 mira de frente a la cámara; pitch 90 queda acostado boca arriba"""
    r = math.radians; o.matrix_basis = Matrix.Translation((x, y, z)) @ Matrix.Rotation(r(yaw), 4, 'Z') @ Matrix.Rotation(r(90 - pitch), 4, 'X') @ Matrix.Rotation(r(roll), 4, 'Z')
def show(o, on):
    for q in [o, *o.children_recursive]: q.hide_render = not on

TICKET = {1: (0, 0, 1.95, 26, 12, 9), 40: (0, 0, 2.05, -12, 6, -5), 64: (-.95, .9, 2.25, 20, 6, 12), 92: (-.9, .8, 2.3, 12, 8, 9), 112: (0, 0, .06, 7, 90, 0), 141: (0, 0, .06, 3, 90, 0),
          154: (0, 0, 1.03, 0, 2, 0), 174: (0, 0, 1.03, 0, 2, 0), 192: (0, -.8, 2.2, 172, 4, -4), 203: (-.3, -.8, 2.1, 186, 4, 3), 219: (-1.15, -2.3, 1.45, 196, 10, 8), 240: (-1.2, -2.35, 1.62, 189, 10, 5)}
CAM = {1: (0, -12.4, 2.5, 0, 0, 1.85), 40: (-.9, -12.2, 2.2, -.1, 0, 1.95), 66: (.4, -12.2, 2.6, 0, 0, 1.8), 92: (1.1, -11.7, 2.6, .05, 0, 1.8), 114: (0, -9.2, 7.6, 0, 0, .75), 138: (.5, -8.6, 7.1, 0, 0, .5),
       158: (3.0, -19, 8.6, 1.2, 1, .8), 174: (.6, -23, 11.5, 1.2, 3, 0), 192: (0, -12.8, 3.2, 0, 0, 2.2), 202: (0, -13.2, 3.1, 0, 0, 2.0), 218: (0, -18.2, 4.9, 0, 0, 2.0), 240: (.8, -17.6, 4.6, 0, 0, 2.15)}
if MOVIL:
    k = {1: .74, 40: .74, 66: .80, 92: .80, 114: .78, 138: .78, 158: 1, 174: 1, 192: .74, 202: .74, 218: .74, 240: .77}
    CAM = {f: tuple(v[i + 3] + (v[i] - v[i + 3]) * k[f] for i in range(3)) + v[3:] for f, v in CAM.items()}
SHIFT = {1: (-.175,), 138: (-.175,), 158: (-.13,), 174: (-.15,), 192: (-.175,), 240: (-.19,)}

def apply(f):
    # Boleto principal
    # A media vuelta, de canto, el boleto cambia por el ganador
    p = track(TICKET, f); front = p[3] < 90; show(ticket, front); pose(ticket, *p)
    show(winner, not front); pose(winner, p[0], p[1], p[2], p[3] - 180, p[4], p[5])
    cambio(mainM, clamp((f - 123) / 1.5)); cambio(stubM, ramp(f, 128, 134))
    # Celular: entra por la derecha, paga y se va
    show(phone, 44 < f < 112); a, b = ramp(f, 46, 66), ramp(f, 92, 110)
    pose(phone, 1.15 + 6 * (1 - a) + 7 * b, -.7, 1.72 + .6 * b, -34 * (1 - a) - 15 + 6 * ramp(f, 66, 92) + 30 * b, 4, -5 - 14 * (1 - a)); cambio(screenM, clamp((f - 75) / 3))
    # Sello: baja, marca y se retira
    show(stamp, 98 < f < 144); h = 6.5 * (1 - ramp(f, 100, 117)) + 1.3 * (1 - clamp((f - 117) / 6) ** 3) if f <= 123 else 0 if f < 126 else 7.5 * ramp(f, 126, 143)
    m = Matrix.Translation((.27, -.42, .1 + h)) @ Matrix.Rotation(math.radians(12), 4, 'Z') @ Matrix.Rotation(math.radians(-min(h, 1.4) * 9), 4, 'Y'); stamp.matrix_basis = m
    # La lista: se levanta en ola, cae en ola y queda un solo boleto
    on = 141 < f < 206
    for o in field:
        d = o['d']; up = ramp(f, 141 + d * 1.1, 151 + d * 1.1); down = ramp(f, 166 + d * 1.5, 174 + d * 1.5); gone = ramp(f, 190, 205)
        o.hide_render = not on or up < 0.002
        x, y = o['p']; pose(o, x, y + .0, .03 + .99 * max(.0, math.cos(math.radians(90 - 88 * up * (1 - down)))) - gone * 3, o['j'] * 1.5, 90 - 88 * up + 88 * down * up, 0)
    t = 1; winM.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = .22 * t * (1 - ramp(f, 196, 206))
    # Caja: cae, se asienta y se abre
    show(gift, f >= 200); q = clamp((f - 200) / 12); z = 8 * (1 - q * q) if q < 1 else .35 * abs(math.sin((f - 212) * math.pi / 5)) * math.exp(-(f - 212) / 3.2)
    gift.matrix_basis = Matrix.Translation((1.25, .5, z)) @ Matrix.Rotation(math.radians(24 - 40 * (1 - q)), 4, 'Z')
    u = ramp(f, 221, 238); lid.matrix_basis = Matrix.Translation((1.0 * u, .9 * u, H + .05 + 1.0 * u)) @ Matrix.Rotation(math.radians(34 * u), 4, 'Y') @ Matrix.Rotation(math.radians(-26 * u), 4, 'X')
    glow.energy = 260 * u
    for o in bits:
        s = (f - 223) / 24 * 1.15; o.hide_render = s <= 0.09; v = o['v']; s = max(s, 0)
        o.location = (1.25 + v[0] * s, .5 + v[1] * s, 1.1 + v[2] * s - 3.1 * s * s); o.rotation_euler = tuple(c * s for c in o['w'])
    # Cámara y luz
    c = track(CAM, f); cam.location = c[:3]; cam.rotation_euler = (Vector(c[3:]) - Vector(c[:3])).to_track_quat('-Z', 'Y').to_euler()
    cam.data.shift_x = 0 if MOVIL else track(SHIFT, f)[0]
    n = ramp(f, 142, 154) * (1 - ramp(f, 196, 208)); rig.location = (0, 0, 0)
    key.energy = 780 * (1 - n) + 520 * n; fill.energy = 250 * (1 - n) + 160 * n; rim.energy = 380 * (1 - n) + 900 * n; bg.inputs[1].default_value = .52 * (1 - n) + .22 * n
    k = ramp(f, 164, 182) * (1 - ramp(f, 196, 206)); spot.energy = 2600 * k; so.location = (-3, -8, 10); so.rotation_euler = (Vector((0, 0, 1.6)) - so.location).to_track_quat('-Z', 'Y').to_euler()
    g = 1 - .62 * k
    for m in miniM: m.node_tree.nodes['Tinte'].inputs[7].default_value = (.62 * g, .70 * g, .95 * g, 1)

for f in (float(x) for x in A.cuadros.split(',')):
    path = os.path.join(A.salida, f'{round(f * 10):04d}.png')
    if os.path.exists(path): continue
    apply(f); R.filepath = path; bpy.ops.render.render(write_still=True)
