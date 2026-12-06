"""Shared numpy image helpers for Blender's bundled Python (no PIL needed)."""
import bpy, numpy as np

def load(path):
    im = bpy.data.images.load(path)
    W, H = im.size
    a = np.empty(W * H * 4, dtype=np.float32)
    im.pixels.foreach_get(a)
    a = a.reshape(H, W, 4)[::-1, :, :3]  # top-down rows, RGB
    bpy.data.images.remove(im)
    return np.ascontiguousarray(a)

def save(arr, path, fmt='PNG', quality=88, max_w=None):
    H, W = arr.shape[:2]
    rgba = np.ones((H, W, 4), dtype=np.float32)
    rgba[:, :, :3] = arr[:, :, :3]
    im = bpy.data.images.new("out", W, H, alpha=False)
    im.pixels.foreach_set(rgba[::-1].ravel())
    if max_w and W > max_w:
        im.scale(max_w, int(H * max_w / W))
    im.filepath_raw = path
    im.file_format = fmt
    vs = bpy.context.scene.view_settings  # no AgX/Filmic on saved images
    vs.view_transform, vs.look, vs.exposure, vs.gamma = 'Standard', 'None', 0.0, 1.0
    s = bpy.context.scene.render.image_settings
    s.file_format = fmt
    if fmt == 'JPEG':
        s.quality = quality
    im.save_render(path) if fmt == 'JPEG' else im.save()
    bpy.data.images.remove(im)

def downsample(arr, f):
    H, W = arr.shape[:2]
    H2, W2 = H // f, W // f
    return arr[:H2 * f, :W2 * f].reshape(H2, f, W2, f, -1).mean(axis=(1, 3))
