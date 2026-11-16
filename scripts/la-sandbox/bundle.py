"""Tiny binary container: magic, JSON header, typed-array payloads; gzip-compressed on disk."""
import json, gzip, struct, numpy as np
def write_bundle(path, meta, arrays, level=9, split=()):
    """arrays: dict name -> numpy array (little endian). meta: JSON-able dict.
    Names in `split` (16-bit arrays) are stored as two byte planes (all low bytes, then all high bytes)."""
    head = dict(meta); head['arrays'] = {}
    blobs = []; off = 0
    for name, a in arrays.items():
        a = np.ascontiguousarray(a)
        ent = {'off': off, 'len': int(a.size), 'type': a.dtype.name}
        if name in split and a.dtype.itemsize == 2:
            u = a.view(np.uint8).reshape(-1, 2); b = u[:, 0].tobytes() + u[:, 1].tobytes(); ent['split'] = 1
        else:
            b = a.tobytes()
        pad = (-len(b)) % 8
        head['arrays'][name] = ent
        blobs.append(b + b'\0'*pad); off += len(b) + pad
    hj = json.dumps(head, separators=(',', ':'), ensure_ascii=False).encode('utf8')
    hj += b' ' * ((-(len(hj) + 8)) % 8)
    raw = b'LAS1' + struct.pack('<I', len(hj)) + hj + b''.join(blobs)
    with open(path, 'wb') as f:
        f.write(gzip.compress(raw, compresslevel=level, mtime=0))
    return len(raw)
