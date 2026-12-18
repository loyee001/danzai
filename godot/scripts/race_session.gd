extends Node3D
## The original world stays paused and intact behind the race. Race results
## can be replayed, but never unlock stages or alter the adventure inventory.
const Sim = preload("res://scripts/race_sim.gd")
const Track = preload("res://scripts/race_track.gd")
const Crowd = preload("res://scripts/race_crowd.gd")
const UI = preload("res://scripts/race_hud.gd")
const Link = preload("res://scripts/race_link.gd")
var game: Node
var sim := Sim.new()
var link := Link.new()
var track := Track.new()
var cam := Camera3D.new()
var crowd: Crowd
var ui := UI.new()
var self_id := 0
var total := 500
var state := "menu"
var countdown := 3.0
var running := false
var online := false
var paused := false
var actions := 0
var move := Vector2.ZERO
var fixed_seed := 0
var _elapsed := 0.0
var _accumulator := 0.0
var _net_clock := 0.0
var _finish_time := 0.0
var _pack_age := 0.0
var _last_place := 0
var _falls := 0
var _shoves := 0
var _remote_ages := {}
var _clamped_follow := Vector3.ZERO
var _last_message_age := 0.0
var _closing := false


func setup(owner_game: Node, capacity: int = 0) -> void:
	game = owner_game
	add_child(track)
	track.build(game.hud.font)
	add_child(cam)
	cam.fov = 60
	cam.far = 1100
	cam.current = true
	add_child(ui)
	ui.setup(self, game.hud.root_ui.theme)
	if capacity >= 2: start_solo(capacity)
	else: show_menu()


func _url(suffix: String) -> void:
	if OS.has_feature("web"): JavaScriptBridge.eval("history.replaceState(null,'','#race" + suffix + "')")


func _lobby_view() -> void:
	running = false
	paused = false
	move = Vector2.ZERO
	actions = 0
	if crowd: crowd.hide()
	cam.position = Vector3(-9.4, 8.9, 84)
	cam.look_at(Vector3(3, 0, 107))
	_url("")


func show_menu(error: String = "") -> void:
	if game.replay_active: game._close_gallery()
	link.close()
	game.moments.new_round()
	online = false
	state = "menu"
	_lobby_view()
	ui.menu(total, error)


func start_solo(number: int) -> void:
	link.close()
	online = false
	_begin(number, 0, [0])
	_url("=%d" % total)


func _begin(number: int, id: int, humans: Array) -> void:
	if game.replay_active: game._close_gallery()
	total = clampi(number, 2, Sim.MAX_RUNNERS)
	self_id = id
	game.moments.new_round()
	game.moments.stage = "双人对决" if total == 2 else "%d 人大赛" % total
	if crowd:
		remove_child(crowd)
		crowd.queue_free()
	crowd = Crowd.new()
	add_child(crowd)
	sim.setup(total, humans, fixed_seed)
	crowd.setup(total, self_id, game.avatar)
	countdown = 3.0
	actions = 0
	_last_place = 0
	_net_clock = 0
	_finish_time = 0
	_accumulator = 0
	_shoves = 0
	_falls = 0
	_pack_age = 0
	_last_message_age = 0
	_remote_ages.clear()
	move = Vector2.ZERO
	_clamped_follow = sim.runners[id].pos
	paused = false
	running = true
	state = "playing"
	ui.clear_move()
	ui.playing()
	_present(0, 1.0)


func create_room(capacity: int) -> void:
	total = clampi(capacity, 2, Sim.MAX_RUNNERS)
	_connect({"type":"create","total":total})


func join_room(code: String) -> void:
	var number := code.strip_edges()
	if number.length() != 6 or not number.is_valid_int():
		ui.problem.text = "房间码应为 6 位数字"
		ui.problem.show()
		return
	_connect({"type":"join","code":number})


func _connect(data: Dictionary) -> void:
	ui.connecting()
	state = "connecting"
	online = true
	if not link.open(data): show_menu("无法连接房间，请检查游戏服务器")


func begin_room() -> void:
	if online and self_id == 0: link.send({"type":"start"})


func _poll(dt: float) -> void:
	_last_message_age += dt
	for packet in link.receive(dt):
		if packet is PackedByteArray:
			if running and self_id != 0 and Link.apply_frame(sim, packet):
				countdown = packet.decode_u16(8) * 0.001
				_pack_age = 0
				_last_message_age = 0
			continue
		match packet.get("type", ""):
			"roster":
				var humans: Array = []
				for id in packet.players: humans.append(int(id))
				total = int(packet.total)
				self_id = int(packet.id)
				if not packet.started:
					if game.replay_active: game._close_gallery()
					game.moments.new_round()
					state = "room"
					_lobby_view()
					ui.room(str(packet.code), total, humans.size(), self_id == 0)
				elif not running: _begin(total, self_id, humans)
				else: sim.roster(humans)
			"input":
				if self_id == 0 and running:
					var id := int(packet.id)
					sim.drive(id, Vector2(packet.x, packet.z), int(packet.bits))
					_remote_ages[id] = 0.0
			"error", "closed":
				print("Race room ", packet.type, ": ", packet.reason)
				show_menu(str(packet.reason))
				return
	if running and self_id != 0 and _last_message_age > 10: show_menu("房主连接中断，请重新加入比赛。")


func retry() -> void:
	if online:
		if self_id == 0: link.send({"type":"again"})
	else: start_solo(total)


func replay() -> void:
	if online and state != "finished": return
	ui.hide()
	game.open_gallery()


func toggle_pause() -> void:
	if not running or state == "finished" or game.replay_active: return
	paused = not paused
	actions = 0
	move = Vector2.ZERO
	ui.clear_move()
	if paused: ui.pause_menu(online)
	else: ui.playing()


func lose_focus() -> void:
	ui.clear_move()
	actions = 0
	move = Vector2.ZERO
	if running and state == "playing" and not paused and not online: toggle_pause()


func exit_race() -> void:
	if _closing: return
	_closing = true
	running = false
	link.close()
	game.close_race()


func _exit_tree() -> void:
	link.close()


func act(bits: int) -> void:
	if not paused and running and state == "playing" and countdown <= 0.18: actions |= bits


func _unhandled_key_input(event: InputEvent) -> void:
	if not event is InputEventKey or not event.pressed or event.echo or game.replay_active or _closing: return
	if event.physical_keycode == KEY_ESCAPE:
		if state in ["menu", "finished"]: exit_race()
		elif not running: show_menu()
		else: toggle_pause()
	elif state == "playing" and not paused:
		match event.physical_keycode:
			KEY_SPACE: act(Sim.JUMP)
			KEY_SHIFT: act(Sim.ROLL)
			KEY_F, KEY_E: act(Sim.SHOVE)
			_: return
	else: return
	get_viewport().set_input_as_handled()


func _held(a: Key, b: Key) -> int:
	return int(Input.is_physical_key_pressed(a) or Input.is_physical_key_pressed(b))


func _direction() -> Vector2:
	if paused or state == "finished": return Vector2.ZERO
	var input := Vector2(_held(KEY_A, KEY_LEFT) - _held(KEY_D, KEY_RIGHT), _held(KEY_W, KEY_UP) - _held(KEY_S, KEY_DOWN))
	return (input + ui.mobile_direction + move).limit_length(1.0)


func _process(dt: float) -> void:
	if _closing: return
	_elapsed += dt
	if online: _poll(dt)
	if not running:
		track.animate(_elapsed * 0.7)
		return
	if paused and not online: return
	if state == "finished" and not online and (_finish_time > 2.25 or game.replay_active): return
	_net_clock += dt
	var mix := 1.0
	if self_id == 0:
		_accumulator = minf(0.21, _accumulator + dt)
		var dir := _direction()
		for id in _remote_ages:
			_remote_ages[id] += dt
			if _remote_ages[id] > 0.5: sim.drive(id, Vector2.ZERO)
		while _accumulator >= Sim.STEP:
			_accumulator -= Sim.STEP
			if countdown > 0:
				countdown = maxf(0, countdown - Sim.STEP)
				if countdown < 0.0001: countdown = 0
			else:
				sim.drive(0, dir, actions)
				actions = 0
				sim.step()
		mix = _accumulator / Sim.STEP
		if online and sim.human_ids.size() > 1 and _net_clock >= 1.0 / 15:
			link.broadcast(sim, countdown)
			_net_clock = 0
	else:
		_pack_age += dt
		mix = clampf(_pack_age * 15, 0, 1)
		if _net_clock >= 0.05 or actions != 0:
			var dir := _direction()
			link.send({"type":"input", "x":dir.x, "z":dir.y, "bits":actions})
			actions = 0
			_net_clock = 0
	if not game.replay_active: _present(dt, mix)


func _present(dt: float, weight: float) -> void:
	var r := sim.runners[self_id]
	var place := sim.rank_of(self_id)
	var parade := countdown > 1.5
	track.animate(sim.clock)
	crowd.draw(sim, weight, dt, parade)
	var at := crowd.follow
	if r.falls > _falls:
		_falls = r.falls
		_clamped_follow = at
		ui.flash("落水啦！从检查点继续")
		game.moments.mark("void", "被挤下了赛道")
	elif r.bumps > _shoves:
		_shoves = r.bumps
		ui.flash("击退对手  × %d" % r.bumps)
	elif r.impact > 0.23: ui.flash("哎呀，被撞飞了！")
	if r.place and _last_place == 0:
		_last_place = r.place
		paused = false
		ui.playing()
		ui.flash("抵达终点  ·  第 %d 名" % place)
		game.moments.mark("win", "冠军冲线" if place == 1 else "冲过终点 · 第 %d 名" % place)
	if r.place:
		_finish_time += dt
		if _finish_time >= 1.35 and state != "finished":
			state = "finished"
			ui.result(r, total, online, self_id == 0)
	_clamped_follow.x = lerpf(_clamped_follow.x, at.x, 1 - exp(-dt * 9))
	_clamped_follow.y = lerpf(_clamped_follow.y, maxf(-1, at.y) * 0.55, 1 - exp(-dt * 7))
	_clamped_follow.z = at.z
	var target := _clamped_follow + Vector3(0, 1.15, 3.45)
	var offset := Vector3(0, 5.2, -8.2)
	if countdown > 0.3:
		var pan := smoothstep(0.33, 2.82, countdown)
		var radius := lerpf(8.2, 23.0 if total > 20 else 7.4, pan)
		var theta := lerpf(0, 2.98, pan)
		offset = Vector3(sin(theta) * radius, lerpf(5.2, 13.0 if total > 20 else 3.1, pan), -cos(theta) * radius)
		target = _clamped_follow + Vector3(0, 1.15, lerpf(3.45, -9.0 if total > 20 else 0.0, pan))
	elif r.place:
		var pan := smoothstep(0.0, 1.8, _finish_time)
		offset = offset.lerp(Vector3(-3.4, 2.4, -4.8), pan)
		target = _clamped_follow + Vector3(0, 1.15, lerpf(3.45, 0.1, pan))
	cam.position = _clamped_follow + offset
	cam.look_at(target)
	ui.refresh(sim, self_id, countdown, place, dt)
	if not paused and _finish_time < 2.25:
		game.moments.sample_camera(cam, dt, "%s    第 %d 名" % [game.moments.stage, place])
