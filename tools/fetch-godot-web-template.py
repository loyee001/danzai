#!/usr/bin/env python3
"""Extract only the official single-threaded Web template with HTTP ranges."""
import io
import pathlib
import struct
import urllib.request
import zipfile
import zlib

ROOT = pathlib.Path(__file__).resolve().parents[1]
TARGET = ROOT / '.tools/godot-downloads/web_nothreads_release.zip'
URL = 'https://godot-releases.nbg1.your-objectstorage.com/4.5.1-stable/Godot_v4.5.1-stable_export_templates.tpz'


def part(start, end):
    request = urllib.request.Request(URL, headers={'Range': f'bytes={start}-{end}'})
    with urllib.request.urlopen(request, timeout=90) as response:
        if response.status != 206:
            raise RuntimeError('Server did not honor the HTTP range; refusing the full archive download')
        return response.read()


def main():
    if TARGET.exists():
        with zipfile.ZipFile(TARGET) as existing:
            if existing.testzip() is None:
                print(f'Already verified: {TARGET}')
                return
    with urllib.request.urlopen(urllib.request.Request(URL, method='HEAD'), timeout=30) as response:
        total = int(response.headers['Content-Length'])
    base = max(0, total - 131072)
    tail = part(base, total - 1)
    end = tail.rfind(b'PK\x05\x06')
    if end < 0:
        raise RuntimeError('Missing ZIP directory')
    footer = struct.unpack_from('<4s4H2IH', tail, end)
    directory_size, directory_offset = footer[5:7]
    directory = tail[directory_offset-base:directory_offset-base+directory_size] if directory_offset >= base else part(directory_offset, directory_offset+directory_size-1)
    cursor = 0
    while directory[cursor:cursor+4] == b'PK\x01\x02':
        row = struct.unpack_from('<4s6H3I5H2I', directory, cursor)
        name_length, extra_length, comment_length = row[10:13]
        name = directory[cursor+46:cursor+46+name_length].decode()
        if name == 'templates/web_nothreads_release.zip':
            size, offset = row[8], row[16]
            header = part(offset, offset+29)
            local = struct.unpack('<4s5H3I2H', header)
            start = offset + 30 + local[-2] + local[-1]
            packed = part(start, start+size-1)
            content = zlib.decompress(packed, -15) if row[4] == 8 else packed
            if len(content) != row[9] or (zlib.crc32(content) & 0xffffffff) != row[7]:
                raise RuntimeError('Official ZIP member failed size/CRC verification')
            with zipfile.ZipFile(io.BytesIO(content)) as check:
                if check.testzip() is not None:
                    raise RuntimeError('Export template failed internal ZIP CRC verification')
            TARGET.parent.mkdir(parents=True, exist_ok=True)
            TARGET.write_bytes(content)
            print(f'Verified official Godot 4.5.1 Web template: {TARGET}')
            return
        cursor += 46 + name_length + extra_length + comment_length
    raise RuntimeError('Single-threaded Web template not found')


if __name__ == '__main__':
    main()
