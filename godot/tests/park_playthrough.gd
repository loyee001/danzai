extends SceneTree
## Offline gameplay capture. Use --fixed-fps 30 --minimized --disable-render-loop
## --resolution 1920x1080 --script res://tests/park_playthrough.gd -- <folder>
## [space-separated take names]. --headless walks the same inputs as a smoke test.
## The directory receives one MJPEG stream and a timed game-event log per take.
const Sim = preload("res://scripts/race_sim.gd")
const ALL := ["crowd", "ice", "hook", "beans", "ladder", "workshop", "island", "duel"]
class Isolated:
	extends "res://scripts/main.gd"
	func _load_save() -> void: pass
	func _save() -> void: pass
	func _moment_directory() -> String: return ""
	func _focus_lost() -> void: pass

var g: Isolated
var target := ""
var clip := ""
var frame := 0
var frames_file: FileAccess
var movie := false
var events := []
var success := true
var seen := {}
var canvas: CanvasLayer
var heading: Label
var value: Label
var timer: Label
var _shot_start := 0
var _first := true


func _initialize() -> void:
	call_deferred("_run")


func _run() -> void:
	var args := OS.get_cmdline_user_args()
	movie = DisplayServer.get_name() != "headless"
	if args.size(): target = args[0]
	if target.is_empty():
		push_error("Specify a temporary capture directory after --")
		quit(2)
		return
	if DirAccess.make_dir_recursive_absolute(target) != OK:
		quit(2)
		return
	if movie:
		root.msaa_3d = Viewport.MSAA_4X
	var takes: Array = Array(args.slice(1)) if args.size() > 1 else ALL
	for take in takes:
		g = Isolated.new()
		g.growth_best = 15 # Level selection in a disposable, offline playback profile.
		root.add_child(g)
		clip = take
		events.clear()
		seen.clear()
		frame = 0
		_first = true
		_shot_start = Time.get_ticks_msec()
		if movie:
			_make_hud()
			frames_file = FileAccess.open(target.path_join(clip + ".mjpg"), FileAccess.WRITE)
			if not frames_file:
				push_error("Cannot open video stream")
				quit(2)
				return
		match clip:
			"ice": await ice()
			"hook": await hook()
			"beans": await beans()
			"workshop": await workshop()
			"ladder": await ladder()
			"island": await island()
			"crowd": await race(500, 118)
			"duel": await race(2, 87)
			_:
				success = false
				push_error("Unknown take " + clip)
		if frames_file:
			frames_file.close()
			frames_file = null
		var log_file := FileAccess.open(target.path_join(clip + ".json"), FileAccess.WRITE)
		log_file.store_string(JSON.stringify({"name":clip, "frames":frame, "events":events}, "  "))
		log_file.close()
		print("PARK_TAKE ", clip, " frames=", frame, " seconds=", snappedf(frame / 30.0, 0.01), " render_ms=", Time.get_ticks_msec() - _shot_start)
		if movie: canvas.queue_free()
		g.queue_free()
		await process_frame
		await process_frame
	print("PARK_FINISHED success=", success)
	quit(0 if success else 1)


func _make_hud() -> void:
	canvas = CanvasLayer.new()
	canvas.layer = 8
	root.add_child(canvas)
	var card := PanelContainer.new()
	card.theme = g.hud.root_ui.theme
	card.position = Vector2(26, 24)
	var shape := StyleBoxFlat.new()
	shape.bg_color = Color("2a204de8")
	shape.set_corner_radius_all(18)
	shape.set_content_margin_all(12)
	shape.content_margin_right = 22
	shape.content_margin_left = 16
	card.add_theme_stylebox_override("panel", shape)
	canvas.add_child(card)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 14)
	card.add_child(row)
	var icon := TextureRect.new()
	icon.texture = preload("res://assets/icon.svg")
	icon.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	icon.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	icon.custom_minimum_size = Vector2(49,49)
	row.add_child(icon)
	var box := VBoxContainer.new()
	box.add_theme_constant_override("separation", 0)
	row.add_child(box)
	heading = Label.new()
	value = Label.new()
	timer = Label.new()
	box.add_child(heading)
	box.add_child(value)
	heading.add_theme_color_override("font_color", Color("ffeb87"))
	heading.add_theme_font_size_override("font_size", 22)
	value.add_theme_color_override("font_color", Color("fffef9"))
	value.add_theme_font_size_override("font_size", 17)
	canvas.add_child(timer)
	timer.add_theme_font_override("font", g.hud.font)
	timer.add_theme_color_override("font_color", Color("fffcf3"))
	timer.add_theme_color_override("font_outline_color", Color("35284e"))
	timer.add_theme_constant_override("outline_size", 8)
	timer.add_theme_font_size_override("font_size", 22)
	timer.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	timer.size = Vector2(290, 46)


func _show_hud() -> void:
	canvas.visible = not g.replay_active and not g.race
	g.hud.root_ui.visible = false
	if g.race:
		g.race.ui.pad.hide()
		g.race.ui.actions.hide()
		g.race.ui.options.hide()
		g.race.ui.status.hide()
		return
	if g.replay_active: return
	timer.position = Vector2(root.get_visible_rect().size.x - 319, 33)
	timer.text = "%02d:%02d" % [int(g.elapsed) / 60, int(g.elapsed) % 60]
	if g.mode == "arena":
		heading.text = "吃豆岛   DZ-%03d" % g.map_number
		value.text = "%d / %d 分" % [g.score, int(g.level.requiredScore)]
	elif g.mode == "island":
		heading.text = "蛋仔岛屿"
		var h := floori(maxf(0, g.player.position.y))
		var terrain := str(g.get_surface(g.player.ground_id).get("type", ""))
		var surface: String = {"boost":"加速带", "ice":"冰面滑行"}.get(terrain, "")
		value.text = "%d / 500 米   %s" % [h, "空气墙" if h == 500 else surface]
	else:
		heading.text = "闯关  %02d   %s" % [g.challenge_number, g.level.challenge.name]
		if g.growth_active: heading.text = "按键叠叠乐   %d   %s" % [g.growth_level, g.growth_spec().name]
		if g.is_custom: heading.text = "工坊试玩   " + g.level.name
		var goal := str(g.level.challenge.distanceMm).to_int()
		value.text = "%s / %s    跌落 %d" % [g.Data.distance_text(mini(goal, g.traveled_mm)), g.Data.distance_text(goal), g.falls]
	if g.completed: value.text += "    已通关"
	elif g.shatter: value.text = g.hud.notice.text
	elif g.player.grapple_active: value.text = "钩爪   已锁定"
	elif g.island.flying: pass
	elif g.player.jetpack_remaining > 0: value.text = "喷气背包   %.1f 秒" % g.player.jetpack_remaining


func cue(name: String, amount := 0) -> void:
	events.append({"f":frame,"kind":name,"n":amount})


func watch(key: String, current: int, sound: String) -> void:
	if seen.has(key) and seen[key] < current: cue(sound, current)
	seen[key] = current


func record() -> void:
	if g.race:
		var r: Sim.Runner = g.race.sim.runners[0]
		watch("falls", r.falls, "fall")
		watch("bumps", r.bumps, "push")
		watch("impact", int(r.impact > 0), "bump")
		watch("sprint", int(r.boost > 0), "zip")
		watch("win", r.place, "finish")
		watch("check", r.check, "flag")
		watch("start", 3 - ceili(g.race.countdown), "tick")
	elif not g.replay_active:
		if seen.has("score") and seen.score != g.score: cue("bean" if g.score > seen.score else "oops", g.score)
		seen.score = g.score
		for key in g.inventory: watch(key, g.inventory[key], "item")
		watch("shatter", g.falls, "crack")
		watch("pass", int(g.completed), "finish")
		watch("flag", g.checkpoint_id, "flag")
		watch("high", int(g.island.reached), "summit")
	if movie:
		_show_hud()
		RenderingServer.force_draw(false)
		if _first:
			RenderingServer.force_draw(false)
			_first = false
		var jpg := root.get_texture().get_image().save_jpg_to_buffer(0.957)
		if not frames_file.store_buffer(jpg):
			push_error("Cannot save recorded frame " + str(frame))
			quit(3)
			return
	frame += 1


func step(n := 1) -> void:
	for i in n:
		await process_frame
		record()


func start(costume: int = 0) -> void:
	for i in costume: g.cycle_avatar()
	# Resolve the native floor, camera orientation and the initial UI layout.
	for i in 6: await process_frame
	if movie:
		g.sun.shadow_enabled = true
		g.sun.directional_shadow_max_distance = 70
		g.sun.shadow_opacity = 0.42
		g.sun.shadow_normal_bias = 1.2
		if not g.race:
			# Keep ice and the checkpoint tiles distinct in the recording.
			g.sun.light_energy = 0.29
			g.environment.environment.ambient_light_energy = 0.51
	cue("begin")


func action(command: String, sound: String) -> void:
	g.action(command)
	cue(sound)


func walk(x: float, z: float, speed := 1.0, stop := 0.41, max_frames := 180) -> void:
	var goal := Vector2(x,z)
	var previous := Vector2.ZERO
	for i in max_frames:
		var p := g.player.position
		var diff := goal - Vector2(p.x,p.z)
		if diff.length() < stop or (i > 2 and previous.dot(diff) < 0) or g.completed or g.shatter: break
		if i % 3 == 0 or diff.length() < 1.2: g.virtual_move = diff.normalized() * speed
		previous = diff
		await step()
	g.virtual_move = Vector2.ZERO


func advance(z: float, x: float, speed := 1.0, limit := 110) -> void:
	for i in limit:
		var p := g.player.position
		if p.z >= z or g.completed or g.shatter: break
		if i % 4 == 0:
			var side := clampf((x - p.x) * 0.54, -0.64, 0.64)
			if absf(side) < 0.08: side = 0
			g.virtual_move = Vector2(side, 1).normalized() * speed
		await step()


func test(ok: bool, goal: String) -> void:
	print(clip, " ", goal, " ", ok, " t=", frame, " pos=", g.player.position, " score=", g.score, " falls=", g.falls)
	if not ok:
		success = false
		push_error(clip + " failed: " + goal)


func ice() -> void:
	g.load_challenge(5)
	await start(1)
	await step(15)
	await advance(3.5, 1.3)
	# Misjudge the first gap, try to turn back, and take the jump on retry.
	g.virtual_move = Vector2(0.18, 0.93)
	await step(12)
	g.virtual_move = Vector2(-0.5, -0.8)
	for i in 40:
		if g.shatter != null: break
		await step()
	g.virtual_move = Vector2.ZERO
	await step(45)
	test(g.falls == 1, "missed the first gap")
	await advance(3.85, 2.1)
	action("jump","jump")
	await advance(11.85, 1.4)
	action("jump","jump")
	await advance(19.84, -0.8)
	action("jump","jump")
	await advance(28.4, -2.7)
	g.virtual_move = Vector2.ZERO
	await step(9)
	await advance(30.0, -2.62)
	action("roll","roll")
	await advance(42.0, -2.57)
	await advance(46.5, -2.58, 0.85, 25)
	g.virtual_move = Vector2.ZERO
	await step(27)
	test(g.completed and g.falls == 1, "retry through portal")


func hook() -> void:
	g.load_challenge(3)
	await start(6)
	await step(12)
	await walk(1.9,0.18,0.77)
	await step(6)
	await walk(2.55,2.25,0.84)
	await step(3)
	await advance(4.0,1.85,0.73,17)
	g.virtual_move = Vector2.ZERO
	await step(11)
	g.virtual_move = Vector2(0,0.72)
	await step(3)
	action("grapple","hook")
	g.virtual_move = Vector2.ZERO
	await step(40)
	test(g.player.position.z > 16, "caught grapple")
	await advance(24.0,0.0,0.8,44)
	g.virtual_move = Vector2.ZERO
	await step(24)
	test(g.completed, "hook finish")


func beans() -> void:
	g.load_map(101)
	await start(7)
	await step(14)
	await walk(-3.4,6.8)
	await step(6)
	test(g.score == 1, "first bean")
	await walk(-3.4,3.4,0.89)
	await walk(-9.2,3.42)
	action("roll","roll")
	await walk(-35.9,3.4)
	await step(7)
	await walk(-37.4,6.8,0.85)
	await step(17)
	test(g.score == 0, "negative bean")
	await walk(-37.4,13.6)
	await step(66)
	test(g.completed and g.score == 500, "500 point recovery")
	if movie and g.hud.arena_replay.visible:
		g.open_gallery()
		if g.gallery.cuts.size() >= 2:
			g.gallery.select(0,false)
			g.gallery.seek(3.26)
			g.gallery.toggle_play()
			cue("replay")
			await step(105)
			g.gallery.hold()
			test(g.gallery.playhead > 6.3, "highlight replay")
		g._close_gallery()


func ladder() -> void:
	g.load_growth(15)
	await start(2)
	await step(14)
	await advance(3.9,0.34,0.83)
	g.virtual_move = Vector2.ZERO
	await step(9)
	var key := InputEventKey.new()
	key.keycode = KEY_K
	key.physical_keycode = KEY_K
	key.pressed = true
	Input.parse_input_event(key)
	cue("lift")
	await step(3)
	key = key.duplicate()
	key.pressed = false
	Input.parse_input_event(key)
	await advance(16.0,-0.45)
	g.virtual_move = Vector2.ZERO
	await step(45)
	test(g.player.ground_id == 1, "land on 9 metre checkpoint")
	await advance(22.12,0.75)
	action("jump","jump")
	await advance(37.8,0.12)
	await advance(42.1,-0.8)
	action("jump","jump")
	await advance(56.0,0.05)
	g.virtual_move = Vector2.ZERO
	await step(27)
	test(g.completed, "ability finish")


func workshop() -> void:
	var data: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://tests/park_workshop.json"))
	var payload := {"type":"map", "result":{"map":{"id":"cloud-demo", "data":data}}}
	g._on_membership_event([JSON.stringify(payload)])
	g.set_weather()
	g.set_weather()
	await start(5)
	await step(12)
	var aims := [2.5, 5.0, 3.0, -0.5, -3.0, -1.0]
	for i in aims.size():
		await advance(2.17 + i * 8, aims[i])
		action("jump","jump")
		await advance(6.85 + i * 8, aims[i])
		if i == 1:
			g.virtual_move = Vector2.ZERO
			await step(10)
	await advance(49.0,-1.08)
	g.virtual_move = Vector2.ZERO
	await step(27)
	test(g.completed and g.is_custom, "validated workshop finish")


func island() -> void:
	g.load_island(117)
	await start(4)
	await step(17)
	await advance(6.4, 0.1, 0.88)
	cue("zip")
	await advance(25.8,0.0)
	g.virtual_move = Vector2(-0.66,0.37)
	await step(27)
	g.virtual_move = Vector2(-1,0.1)
	await step(18)
	g.virtual_move = Vector2.ZERO
	await step(16)
	test(g.inventory.jetpack > 0 and g.inventory.grapple > 0, "island supplies")
	action("jetpack", "jet")
	g.virtual_move = Vector2(0.43,-0.83)
	await step(49)
	g.island.axis = 1
	cue("lift")
	await step(36)
	g.virtual_move = Vector2(0.12,-0.97)
	await step(43)
	g.virtual_move = Vector2.ZERO
	await step(18)
	g.island.axis = 0
	await step(24)
	g.virtual_move = Vector2(0.56,-0.6)
	g.island.axis = 1
	await step(74)
	g.virtual_move = Vector2(0.13,0.5)
	await step(70)
	g.virtual_move = Vector2(-0.1,-0.18)
	for i in 330:
		if g.island.reached: break
		await step()
	g.island.axis = 0
	g.virtual_move = Vector2.ZERO
	await step(21)
	g.virtual_move = Vector2(0,-0.61)
	await step(15)
	g.virtual_move = Vector2.ZERO
	await step(34)
	test(g.island.reached and g.player.position.y >= 499.99, "500 metre summit")


func race(total: int, seed_value: int) -> void:
	var big := total > 2
	for i in (0 if big else 3): g.cycle_avatar()
	g.open_race()
	var room := g.race
	room.fixed_seed = seed_value
	room.start_solo(total)
	await start()
	var r := room.sim.runners[0]
	while room.countdown > 0: await step()
	var t := 0
	var end := 1650 if big else 1230
	var last_push := -40
	var last_jump := -40
	var last_roll := -95
	var old_falls := 0
	while t < end and room.state == "playing":
		t += 1
		var z := r.pos.z
		if r.falls != old_falls:
			old_falls = r.falls
			print(clip, " fall ", old_falls, " at ", t, " restored to ", z)
		var tx := 0.0
		if z < 12: tx = 1.0 if big else -0.9
		elif z < 33: tx = 4.0 if big else -4.2
		elif z < 44: tx = 2.1 if big else -2.5
		elif z < 60: tx = 0.0
		elif z < 87: tx = 3.5
		elif z < 113: tx = 4.75
		elif z < 125: tx = 1.3
		elif z < 135: tx = -1.2
		elif z < 173: tx = -3.65
		elif z < 195: tx = 1.25
		else: tx = 0.3
		if t % 4 == 1:
			tx += 0.57 * sin(t * 0.056)
			var lateral := clampf((tx - r.pos.x) * 0.54, -0.77, 0.77)
			if absf(lateral) < 0.16: lateral = 0
			room.move = Vector2(lateral, 1).normalized() if t > (10 if big else 6) else Vector2.ZERO
		if (big and t in [13, 74, 166, 310, 405, 598, 785]) or (not big and t == 15):
			room.act(Sim.SHOVE)
			last_push = t
		elif big and t - last_push > 38 and r.impact > 0.01 and r.impact < 0.14:
			room.act(Sim.SHOVE)
			last_push = t
		if t - last_jump > 23 and r.ground and ((z > 45.0 and z < 48.5) or (z > 75.35 and z < 77.92) or (z > 125.7 and z < 127.9) or (z > 152.42 and z < 154.9) or (z > 186.5 and z < 188.9)):
			room.act(Sim.JUMP)
			cue("jump")
			last_jump = t
		if t - last_roll > 97 and r.ground and ((z > 11 and z < 14) or (z > 84 and z < 91) or (z > 199 and z < 205)):
			room.act(Sim.ROLL)
			last_roll = t
			cue("roll")
		await step()
	room.move = Vector2.ZERO
	test(r.place > 0, "finished in place %d with %d shoves, %d falls, z %.2f" % [r.place,r.bumps,r.falls,r.pos.z])
	await step(27)
