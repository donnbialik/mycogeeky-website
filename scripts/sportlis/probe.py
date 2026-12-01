"""List the GRIB messages in one SPoRT-LIS file: index, byte offset, length, names and levels."""
import sys, eccodes
f = open(sys.argv[1], 'rb'); i = 0; off = 0
while True:
    gid = eccodes.codes_grib_new_from_file(f)
    if gid is None: break
    i += 1
    g = lambda k: eccodes.codes_get(gid, k) if eccodes.codes_is_defined(gid, k) else ''
    n = eccodes.codes_get_message_size(gid)
    print(i, off, n, g('edition'), g('shortName'), g('name'), g('typeOfLevel'), g('level'), g('topLevel'), g('bottomLevel'), g('units'), g('stepType'), g('Ni'), g('Nj'), sep=' | ')
    off += n; eccodes.codes_release(gid)
