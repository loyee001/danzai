extends SceneTree
const Reel = preload("res://scripts/moment_buffer.gd")
var checks := 0
var failures := 0


func check(ok: bool, why: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(why)


func _initialize() -> void:
	var folder := "user://test-archive-%s-%s" % [OS.get_process_id(), Time.get_ticks_usec()]
	var reel := Reel.new()
	reel.setup(folder)
	var img := Image.create(96, 54, false, Image.FORMAT_RGB8)
	img.fill(Color("6e4dd4"))
	var jpg := img.save_jpg_to_buffer()
	for i in range(131):
		if i == 101: reel.mark("zero","清零","草坪")
		reel.capture(i, jpg)
	check(reel.frames.size() == 105 and reel.pending.is_empty(), "rolling window")
	check(reel.clips.size() == 1 and reel.clips[0].lead == 75 and reel.clips[0].frames.size() == 105, "5+2")
	for event in ["void", "warp", "fake", "head"]:
		reel.boundary()
		reel.mark(event,event,"开局")
		if event == "warp": reel.mark("win","win","开局")
		reel.capture(2,jpg)
		reel.capture(4,jpg)
		reel.boundary()
		check(reel.clips.front().lead == 0 and reel.clips.front().frames.size() == 30, "short scene tail")
	check(reel.clips.size() == 3 and reel.storage_ok, "limited local archive, rotated twice")
	check(reel.clips.back().title == "一跳通关", "warp and clear consolidated")
	var viewer := Reel.new()
	viewer.setup(folder)
	viewer.restore()
	check(viewer.clips.size() == 3 and viewer.clips.front().kind == "head" and viewer.clips.back().kind == "warp", "survives reopening")
	if viewer.clips.size() == 3:
		var output := Image.new()
		check(output.load_jpg_from_buffer(viewer.clips[0].frames[0]) == OK, "JPEG persisted")
	viewer.set_recording(false)
	var paused := Reel.new()
	paused.setup(folder)
	paused.mark("win","no","ignored")
	paused.capture(1,jpg)
	check(not paused.enabled and paused.pending.is_empty() and paused.frames.is_empty(), "opt-out remembered")
	paused.set_recording(true)
	var broken := FileAccess.open(paused._slot(2), FileAccess.WRITE)
	broken.store_var({"sequence":5,"frames":[]})
	broken.close()
	var clean := Reel.new()
	clean.setup(folder)
	clean.restore()
	check(clean.enabled and clean.clips.size() == 2, "ignores corrupt slot")
	for slot in Reel.KEEP: DirAccess.remove_absolute(clean._slot(slot))
	DirAccess.remove_absolute(folder)
	print("GODOT_ARCHIVE ", {"checks":checks, "failures":failures})
	quit(int(failures != 0))
