"""Render two transparent page illustrations with Blender in background mode."""

from math import cos, pi, sin
from pathlib import Path

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

OUTPUT = Path(__file__).resolve().parents[1] / 'frontend' / 'assets'


def material(name, color, metal=.35, roughness=.28):
    surface = bpy.data.materials.new(name)
    surface.use_nodes = True
    shader = next(node for node in surface.node_tree.nodes if node.type == 'BSDF_PRINCIPLED')
    shader.inputs['Base Color'].default_value = (*color, 1)
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Roughness'].default_value = roughness
    return surface


def finish(obj, name, surface, bevel=0):
    obj.name = name
    obj.data.materials.append(surface)
    if bevel:
        edge = obj.modifiers.new('Rounded edges', 'BEVEL')
        edge.width = bevel
        edge.segments = 5
        obj.modifiers.new('Face normals', 'WEIGHTED_NORMAL')
    for face in obj.data.polygons:
        face.use_smooth = True
    return obj


def disc(name, center, radius, depth, surface, rotation=(0, 0, 0), bevel=.04):
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=radius, depth=depth, location=center, rotation=rotation)
    return finish(bpy.context.object, name, surface, bevel)


def box(name, center, dimensions, surface, bevel):
    bpy.ops.mesh.primitive_cube_add(size=1, location=center)
    obj = bpy.context.object
    obj.dimensions = dimensions
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(obj, name, surface, bevel)


def pipe(name, coords, radius, surface):
    curve = bpy.data.curves.new(name, 'CURVE')
    curve.dimensions = '3D'
    curve.bevel_depth = radius
    curve.bevel_resolution = 6
    curve.use_fill_caps = True
    path = curve.splines.new('POLY')
    path.points.add(len(coords) - 1)
    for point, coord in zip(path.points, coords):
        point.co = (*coord, 1)
    part = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(part)
    curve.materials.append(surface)


def light(name, location, target, color, power, size):
    bpy.ops.object.light_add(type='AREA', location=location)
    lamp = bpy.context.object
    lamp.name = name
    lamp.data.color, lamp.data.energy, lamp.data.size = color, power, size
    lamp.rotation_euler = (Vector(target) - lamp.location).to_track_quat('-Z', 'Y').to_euler()


def studio(camera_position, target, frame_width):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 1080, 582
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.color_mode = 'RGBA'
    scene.world = bpy.data.worlds.new('Studio ambient')
    scene.world.use_nodes = True
    scene.world.node_tree.nodes.get('Background').inputs['Strength'].default_value = .31
    bpy.ops.object.camera_add(location=camera_position)
    scene.camera = bpy.context.object
    scene.camera.rotation_euler = (Vector(target) - scene.camera.location).to_track_quat('-Z', 'Y').to_euler()
    scene.camera.data.type = 'ORTHO'
    scene.camera.data.ortho_scale = frame_width
    light('Softbox', (-3, -5, 6), target, (1, .83, .68), 1250, 4.5)
    light('Cool rim', (3, 1.7, 4.9), target, (.67, .77, 1), 1500, 3.2)
    light('Warm edge', (-1.7, 2.6, 2.5), target, (1, .38, .2), 850, 2.5)
    light('Face fill', (3.8, -5.3, 2), target, (.88, .91, 1), 280, 3.8)
    return scene


def render(scene, name):
    scene.render.filepath = str(OUTPUT / (name + '.png'))
    bpy.ops.render.render(write_still=True)


def scales():
    scene = studio((3.05, -11.5, 4.2), (0, 0, 1.63), 7.15)
    steel = material('Satin titanium', (.15, .18, .23), .72)
    carbon = material('Charcoal', (.035, .037, .057), .42)
    copper = material('Burnished copper', (.62, .17, .061), .68)
    green = material('Deep malachite enamel', (.022, .115, .099), .3)
    plum = material('Dark terracotta enamel', (.12, .052, .061), .3)
    disc('Foot', (0, 0, .14), .87, .25, carbon, bevel=.09)
    disc('Copper band', (0, 0, .24), .83, .045, copper, bevel=.015)
    disc('Base cap', (0, 0, .31), .73, .13, steel, bevel=.06)
    disc('Upright', (0, .12, 1.53), .15, 2.43, steel)
    disc('Column footing', (0, .12, .42), .26, .18, carbon)
    pipe('Balance arm', [(-2.24, .06, 2.7), (0, .06, 2.86), (2.24, .06, 3.02)], .075, copper)
    disc('Bearing', (0, .01, 2.86), .24, .24, carbon, (pi / 2, 0, 0))
    disc('Bearing face', (0, -.133, 2.86), .161, .055, copper, (pi / 2, 0, 0), .024)
    disc('Bearing pin', (0, -.17, 2.86), .067, .041, steel, (pi / 2, 0, 0), .016)
    for x, hook, level, enamel, name in [(-2.24, 2.7, .64, green, 'ChatGPT'), (2.24, 3.02, .96, plum, 'Claude')]:
        disc('Pan rim', (x, 0, level), .86, .14, copper, bevel=.06)
        disc('Pan well', (x, 0, level + .066), .78, .059, steel, bevel=.022)
        disc('Suspension hook', (x, .06, hook), .10, .16, copper, (pi / 2, 0, 0), .032)
        # Route the two side cables and the rear cable behind the logo tile.
        for offset_x, offset_y in ((-.79, 0), (.79, 0), (0, .79)):
            point = (x + offset_x, offset_y, level + .07)
            pipe('Suspension', [(x, .06, hook), point], .016, steel)
        box(name + ' bevel', (x, -.31, level + .56), (1.03, .26, .97), copper, .117)
        box(name + ' enamel face', (x, -.437, level + .56), (.91, .115, .85), enamel, .054)
        center = world_to_camera_view(scene, scene.camera, Vector((x, -.496, level + .56)))
        print(f'{name} logo at {center.x:.5%}, {1 - center.y:.5%}', flush=True)
    render(scene, 'compare-scales')


def headset():
    scene = studio((2.45, -11.8, 4.05), (.28, 0, 1.59), 6.45)
    steel = material('Graphite titanium', (.075, .093, .137), .67)
    padding = material('Soft graphite pads', (.035, .029, .046), .12, .54)
    copper = material('Orange anodized metal', (.77, .156, .053), .57)
    cream = material('Ivory enamel', (.85, .64, .45), .12)
    angles = [pi * index / 80 for index in range(81)]
    pipe('Headband', [(1.43 * cos(a), 0, 1.23 + 1.76 * sin(a)) for a in angles], .15, steel)
    pipe('Copper inlay', [(1.43 * cos(a), -.13, 1.23 + 1.76 * sin(a)) for a in angles], .047, copper)
    pipe('Headband cushion', [(1.33 * cos(a), .016, 1.24 + 1.66 * sin(a)) for a in angles[15:-15]], .115, padding)
    for x in (-1.43, 1.43):
        box('Adjuster', (x, 0, 1.13), (.29, .32, .5), copper, .10)
        box('Ear cup', (x, 0, .68), (.64, .74, .95), steel, .23)
        box('Ear cushion', (x * .86, .04, .67), (.5, .65, .76), padding, .20)
        disc('Ear cup trim', (x, -.375, .68), .233, .052, copper, (pi / 2, 0, 0), .02)
        disc('Ear cup inset', (x, -.406, .68), .168, .028, steel, (pi / 2, 0, 0), .015)
    pipe('Microphone arm', [(1.47, -.23, .52), (1.55, -.58, .34), (1.40, -.71, .18), (.99, -.78, .11), (.56, -.78, .19)], .054, steel)
    box('Microphone tip', (.55, -.78, .19), (.32, .19, .15), copper, .069)
    box('Message bubble', (1.98, .43, 2.34), (1.61, .32, .85), copper, .158)
    pointer = box('Message pointer', (1.63, .43, 1.95), (.43, .29, .41), copper, .07)
    pointer.rotation_euler.y = pi / 4
    for x in (1.60, 1.98, 2.36):
        disc('Message dot', (x, .259, 2.34), .089, .034, cream, (pi / 2, 0, 0), .014)
    render(scene, 'support-headset')


if __name__ == '__main__':
    if not bpy.app.background:
        raise SystemExit('Run this script in Blender background mode.')
    scales()
    headset()
