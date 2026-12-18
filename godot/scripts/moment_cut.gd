extends RefCounted
## Shared in-game and export compositor. Clip frames are immutable: toggling the
## fun cut never burns a sticker or soundtrack into the original recording.

const Reel = preload("res://scripts/moment_buffer.gd")
const MUSIC: AudioStreamWAV = preload("res://assets/moments/reactions.wav")
const FACES: Texture2D = preload("res://assets/moments/expressions.svg")
# Sprite cell and the matching musical hit in our original DZ-101 score.
const REACTIONS := {
	"zero": [0, 14.12], "penalty": [1, 8.05], "void": [2, 17.60],
	"high": [3, 17.60], "head": [3, 8.05], "fake": [4, 25.95],
	"warp": [5, 10.30], "win": [6, 26.95], "comeback": [7, 26.95]
}
var clip: Dictionary
var sticker: Image
var soundtrack: AudioStreamWAV
var seconds: float
var poster: int
var _left: bool


func _init(entry: Dictionary) -> void:
	clip = entry
	var cue: Array = REACTIONS[entry.kind]
	var cell: int = cue[0]
	_left = cell in [0, 3, 4]
	sticker = FACES.get_image().get_region(Rect2i((cell % 4) * 256, (cell / 4) * 256, 256, 256))
	sticker.convert(Image.FORMAT_RGBA8)
	seconds = float(clip.frames.size()) / Reel.FPS
	poster = mini(int(clip.lead) + 7, clip.frames.size() - 1)
	soundtrack = _score(float(cue[1]) - float(clip.lead) / Reel.FPS)


func _score(start: float) -> AudioStreamWAV:
	var rate := MUSIC.mix_rate
	var offset := roundi(start * rate) * 2
	var data := MUSIC.data.slice(offset, offset + roundi(seconds * rate) * 2)
	# Fade the splice at both ends even when the round began less than 5s ago.
	var ramp := int(rate * 0.06)
	for i in ramp:
		var gain := float(i) / ramp
		var tail := data.size() - 2 - i * 2
		data.encode_s16(i * 2, int(data.decode_s16(i * 2) * gain))
		data.encode_s16(tail, int(data.decode_s16(tail) * gain))
	var wave := AudioStreamWAV.new()
	wave.format = AudioStreamWAV.FORMAT_16_BITS
	wave.mix_rate = rate
	wave.stereo = false
	wave.data = data
	return wave


func _has_sticker(index: int) -> bool:
	var delta := index - int(clip.lead)
	return delta >= 0 and delta < 26


func image_at(index: int, funny: bool) -> Image:
	var image := Image.new()
	var err := image.load_jpg_from_buffer(clip.frames[index])
	if err != OK or image.get_size() != Reel.RESOLUTION: return null
	if funny and _has_sticker(index):
		var frame := index - int(clip.lead)
		var scale_in := minf(1.0, (frame + 1) / 3.0)
		var scale_out := minf(1.0, (26 - frame) / 4.0)
		var bounce := sin(frame * 0.8) * exp(-frame * 0.18)
		var side := roundi(144 * scale_in * scale_out * (1 + bounce * 0.16))
		var stamp := sticker.duplicate() as Image
		stamp.resize(side, side, Image.INTERPOLATE_BILINEAR)
		var centre := 106 if _left else Reel.RESOLUTION.x - 106
		var pos := Vector2i(centre - side / 2, Reel.RESOLUTION.y - side - 21 - roundi(9 * absf(sin(frame * 0.45))))
		image.convert(Image.FORMAT_RGBA8)
		image.blend_rect(stamp, Rect2i(0, 0, side, side), pos)
	image.convert(Image.FORMAT_RGB8)
	return image


func export_frame(index: int, funny: bool) -> PackedByteArray:
	if not funny or not _has_sticker(index): return clip.frames[index]
	var image := image_at(index, true)
	return image.save_jpg_to_buffer(0.92) if image else PackedByteArray()
