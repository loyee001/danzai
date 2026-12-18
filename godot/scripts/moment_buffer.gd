extends RefCounted
## A fixed-rate strip of JPEGs. Gameplay events and camera frames are deliberately
## separate: replay never simulates a command, re-runs a pickup or restores a save.

const FPS := 15
const BEFORE := FPS * 5
const AFTER := FPS * 2
const CAPACITY := BEFORE + AFTER
const KEEP := 3
const RESOLUTION := Vector2i(768, 432)
const KINDS := ["zero", "penalty", "void", "high", "head", "fake", "warp", "win", "comeback"]

var frames: Array[PackedByteArray] = []
var pending: Array[Dictionary] = []
var clips: Array[Dictionary] = []
var _last_tick := -1
var _directory := ""
var _archive_sequence := 0
var _restored := false
var storage_ok := true
var enabled := true


func setup(directory: String) -> void:
	_directory = directory
	if directory.is_empty(): return
	storage_ok = DirAccess.make_dir_recursive_absolute(directory) == OK
	enabled = not FileAccess.file_exists(directory.path_join("off"))


func set_recording(value: bool) -> void:
	if enabled == value: return
	if not value: boundary()
	enabled = value
	if _directory.is_empty(): return
	var path := _directory.path_join("off")
	if enabled:
		if FileAccess.file_exists(path): storage_ok = DirAccess.remove_absolute(path) == OK
	else:
		var out := FileAccess.open(path, FileAccess.WRITE)
		storage_ok = out != null
		if out: out.store_8(1)


func mark(kind: String, title: String, stage: String) -> void:
	if not enabled or kind not in KINDS: return
	# A shortcut followed immediately by entering its gate is a single moment.
	if not pending.is_empty():
		var previous := pending.back() as Dictionary
		if previous.kind == "warp" and kind == "win":
			previous.title = "一跳通关"
			return
		if previous.kind == kind and int(previous.tick) == _last_tick + 1: return
	pending.append({"kind": kind, "title": title, "stage": stage, "tick": _last_tick + 1})
	if pending.size() > KEEP: pending.pop_front()


func capture(tick: int, jpeg: PackedByteArray) -> void:
	if not enabled or jpeg.is_empty() or tick <= _last_tick: return
	# Hold the preceding picture over a missed frame instead of changing the
	# clip's speed. The JPEG storage is shared, including overlapping moments.
	for cue in pending:
		if int(cue.tick) > _last_tick: cue.tick = tick
	if _last_tick < 0: _last_tick = tick - 1
	for i in range(maxi(_last_tick + 1, tick - CAPACITY + 1), tick + 1):
		if i < tick and not frames.is_empty(): frames.append(frames.back())
		else: frames.append(jpeg)
		if frames.size() > CAPACITY: frames.pop_front()
		_last_tick = i
		while not pending.is_empty() and i >= int(pending.front().tick) + AFTER - 1:
			_finish(pending.pop_front())


func boundary() -> void:
	finish_pending()
	frames.clear()
	_last_tick = -1


func finish_pending() -> void:
	# On a manual map switch or immediate viewing, end on the last frame from
	# that round. Never append a menu or another level just to fill the tail.
	for cue in pending:
		_finish(cue)
	pending.clear()


func _finish(cue: Dictionary) -> void:
	if frames.is_empty(): return
	var marker := mini(int(cue.tick), _last_tick)
	var first_tick := _last_tick - frames.size() + 1
	var start := maxi(first_tick, marker - BEFORE)
	var strip := frames.slice(start - first_tick)
	var lead := marker - start
	while strip.size() < lead + AFTER: strip.append(strip.back())
	var clip := {"kind": cue.kind, "title": cue.title, "stage": cue.stage, "lead": lead, "frames": strip}
	restore()
	clips.push_front(clip)
	if clips.size() > KEEP: clips.pop_back()
	_save_clip(clip)


func restore() -> void:
	if _restored or _directory.is_empty(): return
	_restored = true
	# Defer all JPEG file reads until a first highlight or the gallery opens.
	for slot in KEEP:
		var path := _slot(slot)
		if not FileAccess.file_exists(path): continue
		var file := FileAccess.open(path, FileAccess.READ)
		if not file or file.get_length() > 32000000: continue
		var entry: Variant = file.get_var(false)
		if not _valid(entry): continue
		_archive_sequence = maxi(_archive_sequence, int(entry.sequence))
		clips.append(entry)
	clips.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return a.sequence > b.sequence)


func _slot(index: int) -> String:
	return _directory.path_join("clip-%d.bin" % index)


func _save_clip(clip: Dictionary) -> void:
	if _directory.is_empty(): return
	_archive_sequence += 1
	clip.sequence = _archive_sequence
	var target := _slot(_archive_sequence % KEEP)
	var temp := target + ".part"
	var file := FileAccess.open(temp, FileAccess.WRITE)
	storage_ok = file != null
	if not file: return
	file.store_var(clip, false)
	file.flush()
	storage_ok = file.get_error() == OK
	file.close()
	if storage_ok: storage_ok = DirAccess.rename_absolute(temp, target) == OK


static func _valid(item: Variant) -> bool:
	if not item is Dictionary or not item.get("sequence") is int or item.sequence < 1: return false
	if not item.get("title") is String or not item.get("stage") is String or item.get("kind") not in KINDS: return false
	if not item.get("lead") is int or item.lead < 0 or item.lead > BEFORE: return false
	if not item.get("frames") is Array or item.frames.size() != item.lead + AFTER: return false
	for jpg: Variant in item.frames:
		if not jpg is PackedByteArray or jpg.size() < 4 or jpg[0] != 255 or jpg[1] != 216: return false
	return true
