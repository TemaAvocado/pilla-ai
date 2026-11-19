"""Render the rotating PILLA capsule against a transparent background."""

import importlib.util
import math
from pathlib import Path

import bpy
from mathutils import Vector

root = Path(__file__).resolve().parents[1]
project = root / 'tools' / 'pilla-studio.blend'
source = root / 'tools' / 'render_variants.py'
spec = importlib.util.spec_from_file_location('pilla_render_variants', source)
studio = importlib.util.module_from_spec(spec)
spec.loader.exec_module(studio)


def add_wordmark():
    font = bpy.data.curves.new('PILLA wordmark', 'FONT')
    font.body = 'PILLA'
    font.align_x = 'CENTER'
    font.align_y = 'CENTER'
    font_path = Path('C:/Windows/Fonts/arialbd.ttf')
    if font_path.exists():
        font.font = bpy.data.fonts.load(str(font_path), check_existing=True)
    reference = bpy.data.objects.new('Wordmark reference', font)
    studio.scene.collection.objects.link(reference)
    bpy.context.view_layer.update()
    mesh = bpy.data.meshes.new_from_object(reference.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(reference, do_unlink=True)
    half_width = max(abs(vertex.co.x) for vertex in mesh.vertices)
    ink = bpy.data.materials.new('PILLA titanium print')
    ink.use_nodes = True
    shader = next(node for node in ink.node_tree.nodes if node.type == 'BSDF_PRINCIPLED')
    shader.inputs['Base Color'].default_value = (.019, .021, .026, 1)
    shader.inputs['Roughness'].default_value = .36
    studio.scene.render.film_transparent = True
    for side in (0, math.pi):
        curved = mesh.copy()
        for vertex in curved.vertices:
            x, y, _ = vertex.co
            angle = side + y * .36 / half_width
            vertex.co = (.705 + x * .422 / half_width, -.674 * math.cos(angle), .674 * math.sin(angle))
        curved.materials.append(ink)
        label = bpy.data.objects.new('PILLA print', curved)
        studio.scene.collection.objects.link(label)
        label.parent = studio.rig


def render_turntable():
    if Path(bpy.data.filepath).resolve() != project or (not bpy.app.background and bpy.data.is_dirty):
        raise RuntimeError('Open the saved PILLA studio scene before rendering the turntable.')
    output = root / 'tools' / '.turntable-frames'
    output.mkdir(exist_ok=True)
    scene = studio.scene
    cycles = bpy.context.preferences.addons['cycles'].preferences
    original_backend = cycles.compute_device_type
    original_devices = {device.id: device.use for device in cycles.devices}
    try:
        for backend in ('OPTIX', 'CUDA'):
            try:
                cycles.compute_device_type = backend
                cycles.get_devices()
                available = [device for device in cycles.devices if device.type == backend]
                if available:
                    for device in cycles.devices:
                        device.use = device in available
                    scene.cycles.device = 'GPU'
                    break
            except (RuntimeError, TypeError):
                continue

        studio.frame('feature')
        studio.tint('peach')
        axis = bpy.data.objects.new('PILLA tilted axis', None)
        scene.collection.objects.link(axis)
        axis.location = (0, 0, .82)
        axis.rotation_euler.y = math.radians(10)
        studio.rig.parent = axis
        studio.rig.location = (0, 0, 0)
        studio.camera.location.z = 2.75
        studio.camera.rotation_euler = (Vector((0, 0, .71)) - studio.camera.location).to_track_quat('-Z', 'Y').to_euler()
        studio.camera.data.ortho_scale = 5.36
        glass = studio.shader('Amber glass').inputs
        glass['Roughness'].default_value = .095
        glass['Transmission Weight'].default_value = .88
        studio.shader('Brushed titanium').inputs['Roughness'].default_value = .24
        bpy.data.objects['Cylinder.002'].data.materials[0] = bpy.data.materials['Dark titanium']
        add_wordmark()

        scene.render.resolution_x = 560
        scene.render.resolution_y = 770
        scene.render.image_settings.file_format = 'PNG'
        scene.render.image_settings.color_mode = 'RGBA'
        scene.render.use_persistent_data = True
        scene.cycles.samples = 9
        scene.cycles.use_denoising = True
        scene.render.fps = 16
        scene.frame_start, scene.frame_end = 1, 144

        studio.rig.rotation_mode = 'XYZ'
        # Turn the capsule around its length while the parent holds the tilt.
        studio.rig.rotation_euler = (0, -math.pi / 2, .38)
        studio.rig.keyframe_insert(data_path='rotation_euler', index=2, frame=scene.frame_start)
        studio.rig.rotation_euler.z += math.tau
        studio.rig.keyframe_insert(data_path='rotation_euler', index=2, frame=scene.frame_end + 1)
        action = studio.rig.animation_data.action
        for layer in action.layers:
            for strip in layer.strips:
                for bag in strip.channelbags:
                    for curve in bag.fcurves:
                        for key in curve.keyframe_points:
                            key.interpolation = 'LINEAR'
        scene.render.filepath = str(output / 'pilla-')
        bpy.ops.render.render(animation=True)
    finally:
        cycles.compute_device_type = original_backend
        for device in cycles.devices:
            if device.id in original_devices:
                device.use = original_devices[device.id]
        if not bpy.app.background:
            bpy.ops.wm.open_mainfile(filepath=str(project))
    return None


if __name__ == '__main__':
    if bpy.app.background:
        render_turntable()
    else:
        bpy.app.timers.register(render_turntable, first_interval=.8)

