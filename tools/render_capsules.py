import math
from pathlib import Path
import bpy
from mathutils import Vector

root = Path(__file__).resolve().parents[1]
scene = bpy.context.scene
for obj in list(scene.objects):
    bpy.data.objects.remove(obj, do_unlink=True)

def material(name, color, metal=0, roughness=.24, transmission=0, emission=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    for key, value in {
        'Base Color': (*color, 1), 'Metallic': metal, 'Roughness': roughness,
        'Transmission Weight': transmission, 'IOR': 1.46, 'Coat Weight': .32,
        'Emission Color': (*color, 1), 'Emission Strength': emission,
    }.items():
        if key in shader.inputs:
            shader.inputs[key].default_value = value
    return mat

silver = material('Brushed titanium', (.51, .55, .63), .95, .21)
dark_metal = material('Dark titanium', (.075, .067, .079), .86, .27)
orange = material('Amber glass', (1, .155, .018), .12, .12, .8)
copper = material('Copper', (.89, .16, .022), .76, .19)
glow = material('Orange light', (1, .16, .025), .23, .23, 0, 2.4)
hot = material('Light core', (1, .39, .12), .15, .24, 0, 3.6)

capsule = bpy.data.objects.new('PILLA capsule', None)
scene.collection.objects.link(capsule)
capsule.rotation_euler = (.12, -.5, -.14)
capsule.location.z = .37

def lathe(name, profile, mat):
    sides = 128
    verts = [(x, r * math.cos(2*math.pi*j/sides), r * math.sin(2*math.pi*j/sides))
             for x, r in profile for j in range(sides)]
    faces = [(i*sides+j, i*sides+(j+1)%sides, (i+1)*sides+(j+1)%sides, (i+1)*sides+j)
             for i in range(len(profile)-1) for j in range(sides)]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    obj.parent = capsule
    for poly in mesh.polygons:
        poly.use_smooth = True
    return obj

radius = .67
left = [(-1.24 - radius*math.cos(a*math.pi/64), max(.001, radius*math.sin(a*math.pi/64))) for a in range(33)]
left += [(-.035, radius), (-.004, radius-.018), (-.004, .001)]
right = [(-.008, .001), (-.008, radius-.025), (.03, radius)]
right += [(1.21 + radius*math.sin(a*math.pi/64), max(.001, radius*math.cos(a*math.pi/64))) for a in range(33)]
glass = lathe('Transparent orange shell', left, orange)
lathe('Titanium shell', right, silver)

def torus(name, x, radius, width, mat):
    bpy.ops.mesh.primitive_torus_add(major_segments=96, minor_segments=12, location=(x,0,0),
                                   rotation=(0, math.pi/2, 0), major_radius=radius, minor_radius=width)
    obj = bpy.context.object
    obj.name = name
    obj.parent = capsule
    obj.data.materials.append(mat)
    for poly in obj.data.polygons:
        poly.use_smooth = True
    return obj

torus('Copper joint', -.027, .663, .022, copper)
torus('Light at joint', -.059, .656, .009, glow)
torus('Seal', .08, .668, .008, dark_metal)
torus('Titanium groove', 1.21, .666, .007, dark_metal)
for x, r in [(-1.57,.49),(-1.43,.53),(-1.08,.55),(-.88,.55),(-.22,.55)]:
    torus('Internal ring', x, r, .012 if x != -.22 else .024, glow if x in (-1.57,-.22) else copper)

def tube(name, coords, radius, mat, parent=None, closed=False):
    curve = bpy.data.curves.new(name, 'CURVE')
    curve.dimensions = '3D'
    curve.bevel_depth = radius
    curve.bevel_resolution = 4
    line = curve.splines.new('POLY')
    line.points.add(len(coords)-1)
    for point, xyz in zip(line.points, coords):
        point.co = (*xyz, 1)
    line.use_cyclic_u = closed
    obj = bpy.data.objects.new(name, curve)
    scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    obj.parent = parent
    return obj

for phase in (0, math.pi):
    tube('Filament', [(-1.62 + 1.43*q/159, .24*math.cos(q*.07+phase), .24*math.sin(q*.07+phase))
                      for q in range(160)], .018, hot, capsule)

coords = []
for j in range(128):
    angle = math.tau*j/128
    radius = .30 * (abs(math.cos(2*angle))**9 * .69 + .31)
    coords.append((-.93 + radius*math.cos(angle), -.653, .045 + radius*math.sin(angle)))
verts = [(-.93,-.668,.045), *coords]
mesh = bpy.data.meshes.new('Spark')
mesh.from_pydata(verts, [], [(0, (i+1)%128+1, i+1) for i in range(128)])
spark = bpy.data.objects.new('PILLA spark', mesh)
scene.collection.objects.link(spark)
spark.parent = capsule
spark.data.materials.append(hot)

stage = []
for z, radius, depth, mat in [(-1.34,1.72,.18,dark_metal),(-1.225,1.69,.07,silver),(-1.183,1.54,.018,copper)]:
    bpy.ops.mesh.primitive_cylinder_add(vertices=128, radius=radius, depth=depth, location=(0,0,z))
    obj = bpy.context.object
    stage.append(obj)
    obj.data.materials.append(mat)
    bevel=obj.modifiers.new('Machined edge','BEVEL')
    bevel.width=.037
    bevel.segments=4
    obj.modifiers.new('Normals','WEIGHTED_NORMAL')
stage.append(tube('Platform light', [(1.706*math.cos(t*math.tau/160), 1.706*math.sin(t*math.tau/160), -1.305) for t in range(160)], .012, glow, closed=True))

def point_at(obj, target):
    obj.rotation_euler = (Vector(target)-obj.location).to_track_quat('-Z','Y').to_euler()

bpy.ops.object.camera_add(location=(0,-9,3.15))
camera=bpy.context.object
point_at(camera, (0,0,-.05))
camera.data.type='ORTHO'
camera.data.ortho_scale=5.55
scene.camera=camera

for name, location, power, size, height, color in [
    ('Long softbox',(-1,-3,4),690,4.2,1.1,(1,.91,.84)),
    ('Ice rim',(3,1.5,3),900,3,1,(.68,.8,1)),
    ('Warm strip',(-3,.25,.75),280,2,.45,(1,.16,.03)),
    ('Front strip',(1,-4,.3),220,3,.42,(.75,.83,1)),
    ('Base light',(0,-1,-2),100,3,.5,(1,.34,.10)),
]:
    bpy.ops.object.light_add(type='AREA', location=location)
    light=bpy.context.object
    light.name=name
    light.data.shape='RECTANGLE'
    light.data.energy=power
    light.data.size=size
    light.data.size_y=height
    light.data.color=color
    point_at(light,(0,0,.1))

scene.world = bpy.data.worlds.new('Studio ambient')
scene.world.use_nodes = True
next(n for n in scene.world.node_tree.nodes if n.type == 'BACKGROUND').inputs['Color'].default_value = (.19,.19,.23,1)
scene.render.engine='CYCLES'
scene.cycles.samples=24
scene.cycles.use_denoising=True
scene.render.film_transparent=True
scene.render.image_settings.color_mode='RGBA'
scene.render.resolution_percentage=100

def render_assets():
    import traceback
    try:
        scene.render.resolution_x=1040
        scene.render.resolution_y=820
        scene.render.filepath='//../frontend/assets/capsule-hero.png'
        bpy.ops.wm.save_as_mainfile(filepath=str(root/'tools'/'pilla-studio.blend'), compress=True, relative_remap=False)
        bpy.ops.render.render(write_still=True)

        for obj in stage:
            obj.hide_render=True
        spark.hide_render=True
        capsule.location.z=0
        capsule.rotation_euler=(.09,-.31,-.15)
        camera.data.ortho_scale=4.55
        point_at(camera,(0,0,0))
        scene.render.resolution_x=620
        scene.render.resolution_y=340
        scene.render.filepath=str(root/'frontend'/'assets'/'capsule-card.png')
        bpy.ops.render.render(write_still=True)
    except Exception:
        (root/'tools'/'render-error.txt').write_text(traceback.format_exc(),encoding='utf-8')
    return None

if bpy.app.background:
    render_assets()
else:
    bpy.app.timers.register(render_assets, first_interval=1.0)
    print('PILLA scene created. Two studio renders queued.')
