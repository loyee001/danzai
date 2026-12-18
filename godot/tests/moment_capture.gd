extends SceneTree
## Rendered integration test. Run with the native (not headless) renderer.
## Only input vectors are scripted. No saved progress, rewards, positions,
## timestamps, portal events or scores are injected into the live scene.

const Movie = preload("res://scripts/moment_movie.gd")
class IsolatedGame:
	extends "res://scripts/main.gd"
	func _load_save() -> void: pass
	func _save() -> void: pass
	func _moment_directory() -> String: return ""
	func _focus_lost() -> void: pass

var game: IsolatedGame
var checks := 0
var failures := 0
var out := ""


func _initialize() -> void:
	call_deferred("_run")


func check(ok: bool, message: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(message)


func frames(n: int) -> void:
	for i in n: await physics_frame


func screenshot(title: String) -> void:
	if out.is_empty(): return
	await process_frame
	await RenderingServer.frame_post_draw
	root.get_texture().get_image().save_png(out.path_join(title + ".png"))


func walk_to(x: float, z: float, speed := 1.0) -> void:
	var goal := Vector2(x, z)
	for i in 600:
		var p := game.player.position
		var diff := goal - Vector2(p.x, p.z)
		if diff.length() < 0.35 or game.completed or game.shatter != null: break
		game.virtual_move = diff.normalized() * speed
		await physics_frame
	game.virtual_move = Vector2.ZERO


func write_cut(cut, funny: bool, slowed: bool, title: String) -> void:
	if out.is_empty(): return
	var pictures: Array[PackedByteArray] = []
	for i in cut.clip.frames.size():
		pictures.append(cut.export_frame(i, funny))
	var pcm: PackedByteArray = cut.soundtrack.data if funny else PackedByteArray()
	var bytes := Movie.encode(pictures, pcm, slowed)
	var file := FileAccess.open(out.path_join(title + ".mov"), FileAccess.WRITE)
	check(file != null and not bytes.is_empty() and file.store_buffer(bytes), "Real video encodes: " + title)
	if file: file.close()


func _run() -> void:
	if DisplayServer.get_name() == "headless":
		print("No display driver. Run this test without --headless.")
		quit(2)
		return
	if not OS.get_cmdline_user_args().is_empty(): out = OS.get_cmdline_user_args()[0]
	# Explicitly render the native viewport in unattended tests, even when a
	# different window covers it and the OS would otherwise skip presentation.
	if not RenderingServer.render_loop_enabled:
		process_frame.connect(func() -> void: RenderingServer.force_draw.call_deferred(false))
	var began := Time.get_ticks_msec()
	game = IsolatedGame.new()
	root.add_child(game)
	await frames(12)
	check(game.moments.reel.frames.size() > 0, "Godot camera produced a JPEG")
	await screenshot("start")
	game.load_challenge(5)
	await frames(50)
	await walk_to(3.0, 3.0, 0.55)
	await walk_to(-4.0, 3.0, 0.55)
	await walk_to(2.0, 0.0, 0.55)
	await walk_to(16, 0)
	var reel = game.moments.reel
	check(game.shatter != null and game.falls == 1, "Walked off an actual platform")
	await frames(136)
	print("Fall capture samples ", reel.frames.size(), " cues ", reel.pending.size(), " clips ", reel.clips.size())
	check(reel.clips.size() == 1 and reel.clips[0].kind == "void", "Actual fall recorded once")
	if reel.clips.is_empty():
		quit(1)
		return
	check(reel.clips[0].frames.size() == 105, "Fall has five seconds before and two after")
	game.load_map(101)
	await frames(10)
	await walk_to(-3.4, 6.8)
	check(game.score == 1, "Collected a positive bean on DZ-101")
	await walk_to(-3.4, 3.4)
	await walk_to(-35.9, 3.4)
	await walk_to(-37.4, 6.8)
	check(game.score == 0, "Minus 100 bean visibly cleared the score")
	await walk_to(-37.4, 13.6)
	check(game.completed and game.score == 500, "Collected the real 500 bean to complete DZ-101")
	await frames(132)
	check(reel.clips.size() == 3 and reel.clips[0].kind == "comeback" and reel.clips[1].kind == "penalty", "Overlapping moments kept separate and ordered")
	check(game.hud.arena_replay.visible, "Arena access before auto-advance")
	var remaining := game.auto_next
	var earned := game.events.size()
	var saved := game.inventory.duplicate()
	var pos := game.player.position
	game.hud.arena_replay.pressed.emit()
	await frames(5)
	check(game.replay_active and game.paused, "On-demand replay pauses live play")
	if not game.replay_active:
		quit(1)
		return
	var gallery = game.gallery
	await screenshot("gallery")
	if gallery.cuts.size() == 3:
		var cut = gallery.cuts[0]
		check(cut.clip.lead == 75 and cut.clip.frames.size() == 105, "Comeback runs exactly seven seconds")
		check(cut.clip.frames[0] != cut.clip.frames[75], "The replay contains moving game footage")
		write_cut(cut, false, false, "original")
		write_cut(cut, true, false, "funny")
		write_cut(cut, true, true, "slow")
		write_cut(gallery.cuts[2], true, false, "fall")
		gallery.toggle_play()
		await frames(38)
		gallery.hold()
		var current: float = gallery.playhead
		check(current > 0.35 and current < 1, "Plays at normal speed")
		gallery.set_funny(false)
		check(gallery.playhead == current and not gallery._audio.playing, "Original has no overlay audio and preserves time")
		gallery.toggle_slow()
		gallery.toggle_play()
		await frames(60)
		gallery.hold()
		check(absf(gallery.playhead - current - 0.25) < 0.04, "Quarter-speed playback")
		gallery.seek(5.5)
		await screenshot("original")
		gallery.set_funny(true)
		gallery.select(2, false)
		gallery.seek(5.45)
		await screenshot("fall")
	check(game.events.size() == earned and game.inventory == saved and game.score == 500 and game.player.position == pos and is_equal_approx(game.auto_next, remaining), "Playback never touches score, motion, inventory, timer or rewards")
	gallery._back.pressed.emit()
	check(not game.paused and not game.replay_active, "Direct access returns to play")
	await frames(82)
	check(game.map_number == 102 and game.score == 0, "Normal auto-advance resumes")
	game.load_growth(1)
	await frames(10)
	await walk_to(0, 24, 0.55)
	await frames(136)
	check(game.completed and game.paused and game.growth_best == 2, "Native growth completion via actual gate")
	check(reel.clips.size() == 3 and reel.clips.front().kind == "win", "Latest three include the growth win")
	await screenshot("settlement")
	var button := game.hud.modal_panel.find_child("OpenReplays", true, false) as Button
	check(is_instance_valid(button), "Results entry exists")
	if button:
		button.pressed.emit()
		await frames(8)
		await screenshot("win")
		check(game.gallery.cuts[0].clip.frames.size() == 105, "Finish includes two seconds after physics pause")
		game.gallery._close()
		check(game.paused and game.hud.modal_kind == "complete", "Close returns to the same results")
	print("MOMENT_CAPTURE ", JSON.stringify({"checks":checks, "failures":failures, "seconds":(Time.get_ticks_msec() - began) / 1000.0}))
	quit(0 if failures == 0 else 1)
