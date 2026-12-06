import bpy, sys
a = sys.argv[sys.argv.index('--')+1:]
im = bpy.data.images.load(a[0]); W,H = im.size
im.scale(int(a[2]), int(H*int(a[2])/W))
im.filepath_raw = a[1]; im.file_format='JPEG'; im.save()
print("OK", W, H)
