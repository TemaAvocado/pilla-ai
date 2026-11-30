from pathlib import Path
import sys

import bpy
from mathutils import Vector

root = Path(__file__).resolve().parents[1]
scene = bpy.context.scene
rig = bpy.data.objects['PILLA capsule']
camera = scene.camera
stand = [obj for obj in scene.objects if obj.name.startswith('Cylinder') or obj.name == 'Platform light']
spark = bpy.data.objects['PILLA spark']
warm = bpy.data.objects['Warm strip']
base_light = bpy.data.objects['Base light']

palettes = {
    'peach': ((1, .115, .012), (1, .13, .022), (1, .39, .11)),
    'mint': ((.012, .64, .38), (.014, 1, .51), (.22, 1, .68)),
    'lilac': ((.22, .052, .99), (.29, .11, 1), (.65, .39, 1)),
    'blue': ((.012, .26, .99), (.02, .43, 1), (.24, .8, 1)),
    'rose': ((1, .032, .21), (1, .031, .32), (1, .27, .44)),
    'gold': ((.99, .37, .016), (1, .49, .029), (1, .73, .2)),
}

def shader(name):
    return next(node for node in bpy.data.materials[name].node_tree.nodes if node.type == 'BSDF_PRINCIPLED')

def tint(tone):
    glass, highlight, core = palettes[tone]
    for name, color in [('Amber glass', glass), ('Copper', glass), ('Orange light', highlight), ('Light core', core)]:
        inputs = shader(name).inputs
        inputs['Base Color'].default_value = (*color, 1)
        inputs['Emission Color'].default_value = (*color, 1)
    warm.data.color = highlight
    base_light.data.color = core

def frame(kind):
    large = kind == 'feature'
    for obj in stand:
        obj.hide_render = not large
    spark.hide_render = not large
    rig.location.z = .37 if large else 0
    rig.scale = (1, 1, 1) if large else (.95, 1.12, 1.12)
    rig.rotation_euler = (.12, -.5, -.14) if large else (.09, -.31, -.15)
    camera.data.ortho_scale = 5.12 if large else 4.55
    aim = Vector((0, 0, -.05 if large else 0))
    camera.rotation_euler = (aim - camera.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.resolution_x, scene.render.resolution_y = (1160, 930) if large else (580, 320)
    scene.cycles.samples = 20 if large else 13

def renders(kinds=('feature', 'chip')):
    try:
        scene.render.image_settings.file_format = 'PNG'
        scene.render.image_settings.color_mode = 'RGBA'
        scene.render.film_transparent = True
        scene.cycles.use_denoising = True
        glass = shader('Amber glass').inputs
        glass['Roughness'].default_value = .095
        glass['Transmission Weight'].default_value = .88
        shader('Brushed titanium').inputs['Roughness'].default_value = .24
        stand_top = bpy.data.objects['Cylinder.002']
        stand_top.data.materials[0] = bpy.data.materials['Dark titanium']
        if 'cover' in kinds:
            frame('feature')
            tint('peach')
            scene.render.resolution_x, scene.render.resolution_y = 2240, 1796
            scene.cycles.samples = 40
            scene.render.filepath = str(root / 'frontend' / 'assets' / 'studio-cover.png')
            bpy.ops.render.render(write_still=True)
        for kind, tones in [('feature', ['peach', 'lilac', 'mint']), ('chip', list(palettes))]:
            if kind not in kinds:
                continue
            frame(kind)
            for tone in tones:
                tint(tone)
                scene.render.filepath = str(root / 'frontend' / 'assets' / f'{kind}-{tone}.png')
                bpy.ops.render.render(write_still=True)
    finally:
        bpy.ops.wm.open_mainfile(filepath=str(root / 'tools' / 'pilla-studio.blend'))
    return None

if __name__ == '__main__':
    kinds = ('cover',) if '--pilla-cover' in sys.argv else ('feature', 'chip')
    if bpy.app.background:
        renders(kinds)
    else:
        bpy.app.timers.register(lambda: renders(kinds), first_interval=.8)

