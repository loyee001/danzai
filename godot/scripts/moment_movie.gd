extends RefCounted
## Single-chunk QuickTime writer for a short clip. Uses the existing JPEGs plus
## optional mono PCM. Works offline, even without FFmpeg or browser encoders.
## Each track has its own timebase; changing speed changes both tracks equally.

const Reel = preload("res://scripts/moment_buffer.gd")
const RATE := 24000
const ONE := 65536


static func _words(values: Array, width := 4) -> PackedByteArray:
	var out := StreamPeerBuffer.new()
	out.big_endian = true
	for value: int in values:
		if width == 4: out.put_u32(value)
		else: out.put_u16(value)
	return out.data_array


static func _box(kind: String, payload: PackedByteArray) -> PackedByteArray:
	return _words([8 + payload.size()]) + kind.to_ascii_buffer() + payload


static func _matrix() -> PackedByteArray:
	return _words([ONE, 0, 0, 0, ONE, 0, 0, 0, 1 << 30])


static func _description(video: bool, audio_rate: int) -> PackedByteArray:
	var sample := _words([0, 1, 0, 0])
	if video:
		sample.append_array(_words([0, 512]))
		sample.append_array(_words([Reel.RESOLUTION.x, Reel.RESOLUTION.y], 2))
		sample.append_array(_words([72 * ONE, 72 * ONE, 0]))
		sample.append_array(_words([1], 2))
		var name := " JPEG".to_ascii_buffer()
		name[0] = 4
		name.resize(32)
		sample.append_array(name)
		sample.append_array(_words([24, 65535], 2))
	else:
		sample.append_array(_words([1, 16, 0, 0], 2))
		sample.append_array(_words([audio_rate * ONE]))
	return _box("stsd", _words([0, 1]) + _box("jpeg" if video else "sowt", sample))


static func _track(video: bool, offset: int, sizes: Array[int], duration: int, factor: int) -> PackedByteArray:
	var audio_rate := RATE / factor
	var ticks := (RATE / Reel.FPS) * factor if video else 1
	var count := sizes.size() if video else duration / factor
	var hdr := _words([7, 0, 0, 1 if video else 2, 0, duration, 0, 0])
	hdr += _words([0, 0, 0 if video else 256, 0], 2) + _matrix()
	hdr += _words([Reel.RESOLUTION.x * ONE, Reel.RESOLUTION.y * ONE] if video else [0, 0])
	var media := _box("mdhd", _words([0, 0, 0, RATE if video else audio_rate, count * ticks, 0]))
	var handler := "vide" if video else "soun"
	media += _box("hdlr", _words([0, 0]) + handler.to_ascii_buffer() + _words([0, 0, 0]) + PackedByteArray([0]))
	var info := _box("vmhd", _words([1, 0, 0])) if video else _box("smhd", _words([0, 0]))
	info += _box("dinf", _box("dref", _words([0, 1]) + _box("url ", _words([1]))))
	var table := _description(video, audio_rate)
	table += _box("stts", _words([0, 1, count, ticks]))
	table += _box("stsc", _words([0, 1, 1, count, 1]))
	var lengths := _words([0, 0 if video else 2, count])
	if video: lengths.append_array(_words(sizes))
	table += _box("stsz", lengths) + _box("stco", _words([0, 1, offset]))
	info += _box("stbl", table)
	return _box("trak", _box("tkhd", hdr) + _box("mdia", media + _box("minf", info)))


static func encode(images: Array[PackedByteArray], pcm: PackedByteArray, slow: bool) -> PackedByteArray:
	var factor := 4 if slow else 1
	if images.is_empty() or images.size() > Reel.CAPACITY: return PackedByteArray()
	var duration := images.size() * (RATE / Reel.FPS) * factor
	if not pcm.is_empty() and pcm.size() != duration / factor * 2: return PackedByteArray()
	var sizes: Array[int] = []
	var data_size := 0
	for picture in images:
		if picture.is_empty(): return PackedByteArray()
		data_size += picture.size()
		sizes.append(picture.size())
	var movie := _box("ftyp", "qt  ".to_ascii_buffer() + _words([0]) + "qt  ".to_ascii_buffer())
	movie += _words([data_size + pcm.size() + 8]) + "mdat".to_ascii_buffer()
	var start := movie.size()
	for picture in images: movie.append_array(picture)
	movie.append_array(pcm)
	var header := _words([0, 0, 0, RATE, duration, ONE, 1 << 24, 0, 0]) + _matrix()
	header += _words([0, 0, 0, 0, 0, 0, 3])
	var meta := _box("mvhd", header) + _track(true, start, sizes, duration, factor)
	if not pcm.is_empty(): meta += _track(false, start + data_size, [], duration, factor)
	movie.append_array(_box("moov", meta))
	return movie
