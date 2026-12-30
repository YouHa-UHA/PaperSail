"""Attach the project icon and product version using Windows resource APIs."""
import ctypes as C
from ctypes import wintypes as W
import struct


def _text(value):
    return (value + '\0').encode('utf-16le')


def _pad(data):
    return data + bytes(-len(data) % 4)


def _record(name, value=b'', children=(), text=True):
    data = _pad(bytes(6) + _text(name)) + value
    for child in children:
        data = _pad(data) + child
    n = len(value) // 2 if text else len(value)
    return struct.pack('<HHH', len(data), n, int(text)) + data[6:]


def _version(version):
    major, minor, patch = map(int, version.split('.'))
    high, low = major << 16 | minor, patch << 16
    fixed = struct.pack('<13I', 0xFEEF04BD, 0x10000, high, low, high, low,
                        0x3F, 0, 0x40004, 1, 0, 0, 0)
    props = {'CompanyName': 'PaperSail contributors', 'FileDescription': '纸帆 3',
             'FileVersion': version + '.0', 'InternalName': 'PaperSailPublic',
             'OriginalFilename': 'PaperSail.exe', 'ProductName': '纸帆 3',
             'ProductVersion': version, 'LegalCopyright': 'Copyright 2026 YouHa-UHA and PaperSail contributors'}
    strings = _record('040904B0', children=[_record(k, _text(v)) for k, v in props.items()])
    languages = _record('Translation', struct.pack('<HH', 1033, 1200), text=False)
    return _record('VS_VERSION_INFO', fixed, [
        _record('StringFileInfo', children=[strings]),
        _record('VarFileInfo', children=[languages])], False)


def brand(executable, icon, version):
    kernel = C.WinDLL('kernel32', use_last_error=True)
    begin, update, finish = (kernel.BeginUpdateResourceW, kernel.UpdateResourceW, kernel.EndUpdateResourceW)
    begin.argtypes = [W.LPCWSTR, W.BOOL]
    begin.restype = W.HANDLE
    update.argtypes = [W.HANDLE, C.c_void_p, C.c_void_p, W.WORD, C.c_void_p, W.DWORD]
    finish.argtypes = [W.HANDLE, W.BOOL]
    data = icon.read_bytes()
    zero, kind, count = struct.unpack_from('<HHH', data)
    if zero or kind != 1 or not 1 <= count <= 64:
        raise ValueError('Expected project ICO')
    handle = begin(str(executable), False)
    if not handle:
        raise C.WinError(C.get_last_error())

    def write(resource, number, blob):
        if not update(handle, resource, number, 1033, blob, len(blob)):
            raise C.WinError(C.get_last_error())

    try:
        group = bytearray(data[:6])
        for i in range(count):
            entry = data[6+16*i:22+16*i]
            size, start = struct.unpack_from('<II', entry, 8)
            if start + size > len(data) or not size:
                raise ValueError('Truncated ICO')
            write(3, i+1, data[start:start+size])
            group.extend(entry[:12] + struct.pack('<H', i+1))
        write(14, 1, bytes(group))
        write(16, 1, _version(version))
    except BaseException:
        finish(handle, True)
        raise
    if not finish(handle, False):
        raise C.WinError(C.get_last_error())
