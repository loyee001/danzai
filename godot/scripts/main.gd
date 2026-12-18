extends Node3D

const Data = preload("res://scripts/course_data.gd")
const Player = preload("res://scripts/egg_player.gd")
const ShellBurst = preload("res://scripts/shell_burst.gd")
const World = preload("res://scripts/world_builder.gd")
const Hud = preload("res://scripts/hud.gd")
const RewardVideo = preload("res://scripts/reward_video.gd")
const MomentRecorder = preload("res://scripts/moment_recorder.gd")
const MomentGallery = preload("res://scripts/moment_gallery.gd")
const Membership = preload("res://scripts/member_state.gd")
const Growth = preload("res://scripts/growth_courses.gd")
const Island = preload("res://scripts/party_island.gd")
const Race = preload("res://scripts/race_session.gd")
var race: Race
var _return_stage := ""
var _return_hash := ""
var _return_sun := 1.2
var _return_pause := false
var island := Island.new()
var _island_bag: Dictionary = {}
var _island_rewards: Array = []
var membership = Membership.new()
var _member_bridge: Variant = null
var _member_callback: Variant = null
var _member_pause_before: bool = false
var preferred_avatar: int = 0
var is_custom: bool = false
var custom_id: String = ""
var growth_active: bool = false
var growth_level: int = 1
var growth_best: int = 1
var growth_used_commands: Dictionary = {}
var growth_selected: String = ""
var growth_slots: Array[String] = ["", "", "", "", "", "", "", ""]
var _growth_known: Array[String] = []
var _growth_return_inventory: Dictionary = {}
var _growth_return_rewards: Array = []
var catalog: Dictionary = {}
var level: Dictionary = {}
var records: Dictionary = {}
var inventory: Dictionary = {"jetpack": 0, "crate": 0, "grapple": 0, "fish": 0}
var player: CharacterBody3D
var world: Node3D
var camera: Camera3D
var hud: CanvasLayer
var environment: WorldEnvironment
var sun := DirectionalLight3D.new()
var virtual_move: Vector2 = Vector2.ZERO
var paused: bool = false
var virtual_fire: bool = false
var mode: String = "challenge"
var map_number: int = 1
var challenge_number: int = 1
var completed_mm: int = 0
var traveled_mm: int = 0
var elapsed: float = 0
var scene_time: float = 0
var score: int = 0
var falls: int = 0
var reset_cooldown: float = 0
var checkpoint: Vector3 = Vector3.ZERO
var checkpoint_id: int = 0
var weapon: int = 0
var avatar: int = 0
var weather: int = 0
var overview: bool = false
var transitioning: bool = false
var shatter: ShellBurst
var completed: bool = false
var completed_levels: Dictionary = {}
var collapse: Dictionary = {}
var crates: Array = []
var projectiles: Array = []
var fire_timer: float = 0
var reset_latch: bool = false
var hit_lock: float = 0
var reward_video: RewardVideo
var moments := MomentRecorder.new()
var gallery: MomentGallery
var replay_active: bool:
	get: return is_instance_valid(gallery)
var _replay_was_paused := false
var _last_zero := -100.0
var ad_active: bool:
	get: return is_instance_valid(reward_video)
var auto_next: float = 0
var trick_used: bool = false
var skipped_mm: int = 0
var events: Array = []
var sky_particles: CPUParticles3D

func _ready() -> void:
	catalog = Data.read_json("res://data/catalog.json")
	_load_save()
	preferred_avatar = avatar
	if not membership.avatar_allowed(avatar): avatar = 0
	world = World.new()
	world.label_font = load("res://assets/fonts/NotoSansSC.ttf")
	add_child(world)
	player = Player.new()
	add_child(player)
	player.setup(self)
	player.shell_impact.connect(_begin_shatter)
	player.set_avatar(avatar)
	camera = Camera3D.new()
	camera.fov = 56
	camera.far = 1800
	add_child(camera)
	camera.current = true
	_setup_sky()
	_apply_weather()
	hud = Hud.new()
	add_child(hud)
	hud.setup(self)
	add_child(moments)
	moments.setup(hud.font, _moment_directory())
	var start: int = 1
	var growth_start: int = 0
	var island_start := false
	var race_start := -1
	if OS.has_feature("web"):
		var hash_text: String = str(JavaScriptBridge.eval("window.location.hash"))
		if "map=" in hash_text and not "challenge=" in hash_text:
			mode = "arena"
		for part in hash_text.trim_prefix("#").split("&"):
			if part in ["island", "mode=island"]: island_start = true
			if part == "race": race_start = 0
			elif part.begins_with("race="): race_start = clampi(part.trim_prefix("race=").to_int(), 2, 500)
			if part.begins_with("growth="):
				growth_start = clampi(part.trim_prefix("growth=").to_int(), 1, Growth.COUNT)
			if part.begins_with("custom="):
				custom_id = part.trim_prefix("custom=")
			if part.begins_with("challenge="):
				start = clampi(part.trim_prefix("challenge=").to_int(), 1, 1000)
			if part == "mode=arena":
				mode = "arena"
			if part.begins_with("map=DZ-"):
				map_number = clampi(part.trim_prefix("map=DZ-").to_int(), 1, 1000)
	if island_start:
		load_island()
	elif growth_start > 0:
		load_growth(growth_start)
	elif mode == "arena":
		load_map(map_number)
	else:
		load_challenge(start)
	get_window().focus_exited.connect(_focus_lost)
	if race_start >= 0: open_race(race_start)
	_setup_membership()
	if OS.has_feature("web"):
		# Reveal the canvas as soon as the first scene has actually been drawn.
		await RenderingServer.frame_post_draw
		JavaScriptBridge.eval("document.dispatchEvent(new Event('egg:first-frame'))")

func _focus_lost() -> void:
	island.axis = 0
	if race: race.lose_focus()
	if ad_active: reward_video.cancel()
	if replay_active:
		gallery.hold()
		_replay_was_paused = true
	paused = true
	virtual_move = Vector2.ZERO
	virtual_fire = false

func _setup_sky() -> void:
	environment = WorldEnvironment.new()
	var env := Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color("c5e8fa")
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color("e6f1ff")
	env.ambient_light_energy = 0.7
	environment.environment = env
	add_child(environment)
	sun.rotation_degrees = Vector3(-48, -30, 0)
	sun.light_color = Color("fff3dc")
	sun.light_energy = 1.2
	add_child(sun)
	sky_particles = CPUParticles3D.new()
	sky_particles.amount = 180
	sky_particles.lifetime = 3
	sky_particles.emission_shape = CPUParticles3D.EMISSION_SHAPE_BOX
	sky_particles.emission_box_extents = Vector3(18, 1, 18)
	sky_particles.direction = Vector3(0, -1, 0)
	sky_particles.gravity = Vector3(0, -2, 0)
	sky_particles.initial_velocity_min = 5
	sky_particles.initial_velocity_max = 9
	var snow := SphereMesh.new()
	snow.radius = 0.045
	snow.height = 0.09
	sky_particles.mesh = snow
	sky_particles.emitting = false
	add_child(sky_particles)

func _install(data: Dictionary, preserve: bool = false) -> void:
	if ad_active: reward_video.cancel()
	if data.is_empty():
		toast("关卡数据未找到，请先运行数据导出")
		return
	if replay_active: _close_gallery()
	if not preserve:
		moments.new_round()
		_last_zero = -100.0
	moments.stage = "第 %d 关" % challenge_number
	if growth_active: moments.stage = "按键叠叠乐 · 第 %d 关" % growth_level
	elif is_custom: moments.stage = "工坊试玩"
	elif mode == "arena": moments.stage = "DZ-%03d" % map_number
	elif mode == "island": moments.stage = "蛋仔岛屿"
	_clear_shatter()
	var saved_health: int = player.health
	var saved_shield: bool = player.shield
	level = data
	sun.light_energy = 0.64 if mode == "island" else 1.2
	records = world.build(level)
	if mode == "island": island.decorate(world, level)
	if growth_active:
		for enemy in records.get("monsters", []):
			if is_instance_valid(enemy.get("body")): enemy.body.collision_layer = 1
	collapse.clear()
	crates.clear()
	for shot in projectiles:
		if is_instance_valid(shot.node):
			shot.node.queue_free()
	projectiles.clear()
	scene_time = 0
	checkpoint = Data.point(level.spawn)
	checkpoint_id = int(level.get("spawnPlatform", 0))
	# teleport() already adds clearance. Do not stack another spawn offset
	# that makes the egg miss its first grounded input on a fast start.
	player.teleport(checkpoint)
	player.ground_id = checkpoint_id
	if player.growth_powers != null: player.growth_powers.reset_stage()
	player.health = saved_health if preserve else 3
	player.shield = saved_shield if preserve else false
	if not preserve:
		inventory = {"jetpack": 0, "crate": 0, "grapple": 0, "fish": 0}
		elapsed = 0
		falls = 0
		score = 0
		reset_cooldown = 0
		trick_used = false
		skipped_mm = 0
		completed = false
		auto_next = 0
		traveled_mm = completed_mm
	paused = false
	transitioning = false
	camera.position = player.position + Vector3(0, 6.2, -10.2)

func open_race(capacity: int = 0) -> void:
	if race or ad_active or replay_active or transitioning: return
	_return_stage = moments.stage
	_return_pause = paused
	_return_sun = sun.light_energy
	if OS.has_feature("web"): _return_hash = str(JavaScriptBridge.eval("location.hash"))
	paused = true
	virtual_move = Vector2.ZERO
	virtual_fire = false
	island.axis = 0
	hud._directions.clear()
	hud.root_ui.hide()
	world.hide()
	player.hide()
	sky_particles.hide()
	sun.light_energy = 0.66
	race = Race.new()
	add_child(race)
	race.setup(self, capacity)

func close_race() -> void:
	if not race: return
	if replay_active: _close_gallery()
	moments.new_round()
	moments.stage = _return_stage
	race.hide()
	race.ui.hide()
	race.set_process(false)
	race.set_process_unhandled_key_input(false)
	race.queue_free()
	race = null
	paused = _return_pause
	world.show()
	player.show()
	sky_particles.show()
	camera.current = true
	sun.light_energy = _return_sun
	hud.root_ui.show()
	hud.refresh(self)
	if OS.has_feature("web"): JavaScriptBridge.eval("history.replaceState(null,''," + JSON.stringify(_return_hash) + ")")

func load_island(variation: int = 0) -> void:
	if mode != "island":
		_island_rewards = _leave_growth()
		_island_rewards.append_array(_pending_rewards())
		_island_bag = inventory.duplicate()
	is_custom = false
	mode = "island"
	completed_mm = 0
	overview = false
	virtual_move = Vector2.ZERO
	virtual_fire = false
	_install(island.course(variation))
	if OS.has_feature("web"):
		JavaScriptBridge.eval("history.replaceState(null,'','#island')")

func _leave_island() -> Array:
	if mode != "island": return []
	island.reset()
	inventory = _island_bag.duplicate()
	_island_bag.clear()
	var returning := _island_rewards.duplicate(true)
	_island_rewards.clear()
	return returning

func load_challenge(number: int, distance_mm: int = 0, preserve: bool = false) -> void:
	var returning_rewards: Array = _leave_growth()
	returning_rewards.append_array(_leave_island())
	is_custom = false
	var existing_bag: Dictionary = inventory.duplicate()
	var carrying: bool = not level.is_empty()
	var pending: Array = _pending_rewards()
	pending.append_array(returning_rewards)
	mode = "challenge"
	challenge_number = clampi(number, 1, 1000)
	completed_mm = distance_mm
	_install(Data.challenge(challenge_number, completed_mm), preserve)
	if carrying: inventory = existing_bag
	_restore_rewards(pending)
	if OS.has_feature("web"):
		JavaScriptBridge.eval("history.replaceState(null,'','#challenge=%d&map=DZ-%03d')" % [challenge_number, map_number])

func load_map(number: int) -> void:
	var returning_rewards: Array = _leave_growth()
	returning_rewards.append_array(_leave_island())
	is_custom = false
	var existing_bag: Dictionary = inventory.duplicate()
	var carrying: bool = not level.is_empty()
	var pending: Array = _pending_rewards()
	pending.append_array(returning_rewards)
	mode = "arena"
	map_number = clampi(number, 1, 1000)
	completed_mm = 0
	_install(Data.read_json("res://data/maps/%04d.json.gz" % map_number))
	if carrying: inventory = existing_bag
	_restore_rewards(pending)
	if OS.has_feature("web"):
		JavaScriptBridge.eval("history.replaceState(null,'','#mode=arena&map=DZ-%03d')" % map_number)

func load_growth(number: int) -> void:
	var carry_bag: Dictionary = inventory.duplicate() if growth_active else {}
	if not growth_active:
		var returning_rewards := _leave_island()
		_growth_return_inventory = inventory.duplicate()
		_growth_return_rewards = _pending_rewards()
		_growth_return_rewards.append_array(returning_rewards)
	growth_active = true
	is_custom = false
	growth_level = clampi(number, 1, mini(Growth.COUNT, growth_best))
	_growth_known = Growth.unlocked(growth_level)
	growth_used_commands.clear()
	mode = "challenge"
	challenge_number = growth_level
	completed_mm = 0
	weapon = 0
	overview = false
	virtual_move = Vector2.ZERO
	virtual_fire = false
	_install(Growth.course(growth_level))
	for kind in carry_bag:
		inventory[kind] = int(carry_bag[kind])
	var info: Dictionary = growth_spec()
	_normalize_growth_slots()
	if growth_level >= 21:
		growth_selected = str(info.command)
		growth_slots[0] = growth_selected
	if growth_level > 20:
		toast("第 %d 关 · 新能力：%s" % [growth_level, info.name])
	else:
		toast("第 1 关只有移动 · 走进金色终点门" if growth_level == 1 else "新增 %s · %s：%s" % [info.key, info.name, info.description])
	if OS.has_feature("web"):
		JavaScriptBridge.eval("history.replaceState(null,'','#growth=%d')" % growth_level)

func _leave_growth() -> Array:
	if not growth_active: return []
	growth_active = false
	inventory = _growth_return_inventory.duplicate()
	var returning: Array = _growth_return_rewards.duplicate(true)
	_growth_return_inventory.clear()
	_growth_return_rewards.clear()
	growth_used_commands.clear()
	return returning

func growth_spec() -> Dictionary:
	return Growth.spec(growth_level)

func growth_known() -> Array[String]:
	return _growth_known

func growth_allows(command: String) -> bool:
	if not growth_active: return true
	var unlocked_at: int = Growth.unlock_level(command)
	return unlocked_at > 0 and unlocked_at <= growth_level

func _normalize_growth_slots() -> void:
	while growth_slots.size() < 8: growth_slots.append("")
	growth_slots.resize(8)
	for i in 8:
		var unlock: int = Growth.unlock_level(growth_slots[i])
		if unlock < 2 or unlock > growth_best: growth_slots[i] = ""
	var selected_at: int = Growth.unlock_level(growth_selected)
	if selected_at < 2 or selected_at > growth_level: growth_selected = ""

func growth_select(command: String) -> bool:
	if not growth_active or Growth.unlock_level(command) < 2 or not growth_allows(command): return false
	growth_selected = command
	_save()
	return true

func growth_bind_slot(slot: int, command: String) -> bool:
	if not growth_active or growth_level < 21 or slot < 0 or slot >= 8 or Growth.unlock_level(command) < 2 or not growth_allows(command): return false
	growth_slots[slot] = command
	_save()
	return true

func growth_quick_spec(slot: int) -> Dictionary:
	if slot < 0 or slot >= growth_slots.size(): return {}
	var unlock: int = Growth.unlock_level(growth_slots[slot])
	return Growth.spec(unlock) if unlock >= 2 and unlock <= growth_level else {}

func _growth_cast(command: String) -> bool:
	if not growth_active or growth_level < 21 or paused or transitioning or completed or not growth_allows(command): return false
	if command == "attack":
		attack()
		return true
	return player.action(command)

func growth_cast_selected() -> bool:
	return _growth_cast(growth_selected)

func growth_cast_slot(slot: int) -> bool:
	if slot < 0 or slot >= growth_slots.size(): return false
	return _growth_cast(growth_slots[slot])

func growth_note_action(command: String) -> void:
	if growth_active and growth_allows(command): growth_used_commands[command] = true

func growth_skill_status() -> String:
	return player.growth_powers.caption() if growth_active and player.growth_powers != null else ""

func growth_teleport(feet: Vector3, platform_id: int) -> void:
	for body in crates:
		if is_instance_valid(body): body.queue_free()
	crates.clear()
	for shot in projectiles:
		if is_instance_valid(shot.node): shot.node.queue_free()
	projectiles.clear()
	player.teleport(feet)
	player.ground_id = platform_id

func _physics_process(dt: float) -> void:
	if level.is_empty() or paused or race:
		return
	if shatter != null:
		if shatter.advance(dt):
			respawn()
			camera.position = player.position + Vector3(0, 6.2, -10.2)
		return
	if transitioning:
		return
	elapsed += dt
	var frozen: bool = growth_active and player.growth_powers != null and player.growth_powers.freeze_remaining > 0
	if not frozen: scene_time += dt
	reset_cooldown = maxf(0, reset_cooldown - dt)
	hit_lock = maxf(0, hit_lock - dt)
	fire_timer -= dt
	var holding: bool = virtual_fire or Input.is_physical_key_pressed(KEY_F) or (not growth_active and Input.is_physical_key_pressed(KEY_J))
	if holding and fire_timer <= 0:
		attack()
	var reset_keys: bool = Input.is_physical_key_pressed(KEY_R) and Input.is_physical_key_pressed(KEY_U) and Input.is_physical_key_pressed(KEY_O)
	if reset_keys and not reset_latch:
		reset_player()
	reset_latch = reset_keys
	if not frozen: world.animate(scene_time, dt)
	_tick_collapse()
	_tick_pickups()
	if not frozen: _tick_monsters(dt)
	_tick_projectiles(dt)
	_tick_hazards()
	_tick_portals()
	if player.position.y < -8:
		_begin_shatter("void")
		if shatter != null: return
	if mode == "challenge":
		traveled_mm = maxi(traveled_mm, completed_mm + _segment_progress_mm())
	if auto_next > 0:
		auto_next -= dt
		if auto_next <= 0:
			load_map(map_number + 1)

func _process(dt: float) -> void:
	if not is_instance_valid(player) or level.is_empty() or replay_active or race:
		return
	if not membership.avatar_allowed(avatar):
		avatar = 0
		player.set_avatar(0)
	var look: Vector3 = player.position + Vector3(0, 1.6, 3)
	var desired: Vector3 = player.position + Vector3(0, 6.2, -10.2)
	if shatter != null:
		look = shatter.position + Vector3(0, 1.18, 0)
		desired = shatter.position + Vector3(0, 3.7, -6.1)
	elif mode == "island" and (overview or player.position.y > 1):
		var blend := smoothstep(1, 35, player.position.y)
		look = player.position + Vector3(0, lerpf(1.6, 0.8, blend), lerpf(3.0, 1.8, blend))
		desired = player.position + Vector3(0, lerpf(6.2, 11.5, blend), -10.2)
		if overview:
			look = Vector3(0, minf(0.5 * player.position.y, 30), 0)
			desired = Vector3(0, maxf(124, player.position.y + 72), -70)
		# During rapid ascent keep the camera at the same relative height.
		if not overview: camera.position.y = desired.y
	elif overview:
		var bounds: Dictionary = level.get("bounds", {})
		var span: float = maxf(float(bounds.get("maxZ", 60)) - float(bounds.get("minZ", -15)), 40)
		look = Vector3(0, 0, float(bounds.get("maxZ", 60)) * 0.48)
		desired = look + Vector3(0, span * 0.72, -span * 0.5)
	camera.position = camera.position.lerp(desired, 1 - exp(-dt * 8))
	camera.look_at(look)
	sky_particles.position = player.position + Vector3(0, 12, 0)
	sky_particles.speed_scale = 0 if paused else 1
	hud.refresh(self)
	moments.sample(self, dt)

func _unhandled_key_input(event: InputEvent) -> void:
	if race or replay_active or not event is InputEventKey or not event.pressed or event.echo:
		return
	match event.physical_keycode:
		KEY_ESCAPE: paused = not paused
		KEY_M:
			if not growth_active: overview = not overview
		KEY_Q:
			if growth_active: growth_cast_selected()
			elif mode != "island": weapon = (weapon + 1) % 3
		KEY_TAB:
			if growth_active and growth_level >= 21:
				hud._open_growth_skills()
				get_viewport().set_input_as_handled()
		KEY_V:
			if not growth_active: cycle_avatar()
		KEY_1:
			if growth_active: growth_cast_slot(0)
			else: weapon = 0
		KEY_2:
			if growth_active: growth_cast_slot(1)
			else: weapon = 1
		KEY_3:
			if growth_active: growth_cast_slot(2)
			else: weapon = 2
		KEY_4, KEY_5, KEY_6, KEY_7, KEY_8:
			if growth_active: growth_cast_slot(int(event.physical_keycode) - KEY_1)
		KEY_F, KEY_J:
			if not paused and (not growth_active or event.physical_keycode == KEY_F): attack()

func get_surface(id: int) -> Dictionary:
	return records.get("platforms", {}).get(id, {}).get("data", {})

func screen_move(direction: Vector2) -> Vector2:
	# Godot's camera-right is -X when looking towards the course's +Z.
	# Keep navigation/simulation inputs in world space; convert user input here.
	var right: Vector3 = camera.global_basis.x
	var forward: Vector3 = -camera.global_basis.z
	right.y = 0
	forward.y = 0
	var movement: Vector3 = right.normalized() * direction.x + forward.normalized() * direction.y
	return Vector2(movement.x, movement.z).limit_length(1.0)

func action(name: String) -> void:
	if name == "reset": reset_player()
	elif name == "attack": attack()
	elif not paused: player.action(name)

func consume_item(kind: String) -> bool:
	if int(inventory.get(kind, 0)) <= 0:
		toast("先走近拾取" + {"jetpack": "喷气背包", "crate": "垫脚箱", "grapple": "钩爪", "fish": "咸鱼"}.get(kind, "道具"))
		return false
	inventory[kind] -= 1
	return true

func add_crate(bottom: Vector3) -> bool:
	if crates.size() >= 9:
		return false
	var body := StaticBody3D.new()
	body.position = bottom + Vector3.UP * 0.625
	body.set_meta("platform_id", 800000 + crates.size())
	var shape := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = Vector3(2, 1.25, 2)
	shape.shape = box
	body.add_child(shape)
	var mesh := MeshInstance3D.new()
	var cube := BoxMesh.new()
	cube.size = box.size
	mesh.mesh = cube
	var material := StandardMaterial3D.new()
	material.albedo_color = Color("d5aa73")
	mesh.material_override = material
	body.add_child(mesh)
	world.add_child(body)
	crates.append(body)
	return true

func grapple_target(origin: Vector3, direction: Vector3, reach: float) -> Dictionary:
	var selected: Dictionary = {}
	var best: float = INF
	for anchor in level.get("grappleAnchors", []):
		var pos: Vector3 = Data.point(anchor)
		var diff: Vector3 = pos - origin
		var dist: float = diff.length()
		if dist > reach or dist < 1 or diff.normalized().dot(direction) < 0.25:
			continue
		var cost: float = dist * (2 - diff.normalized().dot(direction))
		if cost < best:
			best = cost
			selected = {"position": pos + Vector3.UP * 0.03, "platform_id": int(anchor.get("platformId", -1))}
	return selected

func fish_attack(origin: Vector3, direction: Vector3) -> bool:
	for enemy in records.get("monsters", []):
		if enemy.available and enemy.node.position.distance_to(origin) < 4.2 and (enemy.node.position - origin).normalized().dot(direction) > -0.2:
			_defeat(enemy)
	toast("咸鱼打击！")
	return true

func _tick_pickups() -> void:
	for bean in records.get("beans", []):
		if not bean.available and float(bean.refresh_at) <= scene_time and int(bean.data.get("value", 1)) > 0:
			bean.available = true
			bean.node.visible = true
		var bean_radius: float = maxf(0.9, float(bean.data.get("radius", 0.7)))
		var bean_height: float = maxf(1.8, float(bean.data.get("radius", 0.7)) + 0.75)
		if growth_active and player.growth_powers != null and player.growth_powers.magnet_active and int(bean.data.get("value", 1)) > 0 and not bean.data.get("effect", "") in ["zero", "multiply-zero"] and bean.data.get("multiplier", 1) != 0:
			bean_radius = maxf(bean_radius, 5.0)
			bean_height = maxf(bean_height, 4.0)
		if growth_active and player.growth_powers.advanced != null and int(bean.data.get("value", 1)) > 0 and not bean.data.get("effect", "") in ["zero", "multiply-zero"] and bean.data.get("multiplier", 1) != 0:
			var attraction: float = float(player.growth_powers.advanced.magnet_radius)
			bean_radius = maxf(bean_radius, attraction)
			if attraction > 0: bean_height = maxf(bean_height, 4.0)
		if not bean.available or not _near(bean.data, bean_radius, bean_height): continue
		var value: int = int(bean.data.get("value", 1))
		var previous_score := score
		if bean.data.get("effect", "") in ["zero", "multiply-zero"] or bean.data.get("multiplier", 1) == 0:
			score = 0
			_last_zero = elapsed
			moments.mark("zero", "%d 分清零" % previous_score if previous_score > 0 else "撞上乘零豆")
			for positive in records.beans:
				if int(positive.data.get("value", 1)) > 0:
					positive.available = true
					positive.node.visible = true
			toast("×0 豆！积分归零")
		else:
			score = maxi(0, score + value)
			if value < 0 and previous_score > 0 and score == 0:
				_last_zero = elapsed
				moments.mark("penalty", "倒扣到零分")
		bean.available = false
		bean.node.visible = false
		bean.refresh_at = scene_time + 30
		if mode == "arena" and not completed and score >= int(level.get("requiredScore", 1)):
			finish_level()
	for item in records.get("gadgets", []):
		var kind: String = str(item.data.get("gadget", "crate"))
		if mode == "island" and not item.available and scene_time >= float(item.refresh_at):
			item.data.amount = 1
			item.available = true
			item.node.visible = true
		if not growth_allows(kind): continue
		if item.available and _near(item.data, 1.0, 1.4) and int(inventory.get(kind, 0)) < 9:
			var added: int = mini(9 - int(inventory.get(kind, 0)), int(item.data.get("amount", 1)))
			inventory[kind] = int(inventory.get(kind, 0)) + added
			item.data.amount = int(item.data.get("amount", 1)) - added
			item.available = int(item.data.amount) > 0
			item.node.visible = item.available
			if mode == "island": item.refresh_at = scene_time + Island.REFILL
			toast("发现" + str(catalog.gadgets[kind].name))
	for shield in records.get("shields", []):
		if not shield.available and scene_time >= float(shield.refresh_at):
			shield.available = true
			shield.node.visible = true
		if shield.available and not player.shield and _near(shield.data, 1.0, 1.4):
			player.shield = true
			shield.available = false
			shield.node.visible = false
			shield.refresh_at = scene_time + 100
			toast("获得一次性护盾")

func _near(data: Dictionary, radius: float, vertical: float = 2) -> bool:
	var p: Vector3 = Data.point(data)
	return Vector2(player.position.x - p.x, player.position.z - p.z).length() <= radius and absf(player.position.y - p.y) < vertical

func _tick_collapse() -> void:
	var id: int = player.ground_id
	var surface: Dictionary = get_surface(id)
	# A final walking deck may share a top face with a checkpoint. Godot can
	# legitimately report either collider; checkpoint semantics use its footprint.
	if player.is_on_floor() and not surface.get("checkpoint", false):
		for candidate in level.get("platforms", []):
			if not candidate.get("checkpoint", false): continue
			if absf(player.position.y - float(candidate.y)) < 0.12 and absf(player.position.x - float(candidate.x)) < float(candidate.w)/2 and absf(player.position.z - float(candidate.z)) < float(candidate.d)/2:
				id = int(candidate.id)
				surface = candidate
				break
	if surface.get("checkpoint", false) and id != checkpoint_id:
		checkpoint = Data.point(surface)
		checkpoint_id = id
		world.mark_checkpoint(id)
		toast("检查点已记录")
	if surface.get("type", "") == "collapse" and not collapse.has(id):
		collapse[id] = scene_time
	for key in collapse.keys():
		var age: float = scene_time - float(collapse[key])
		world.set_platform_enabled(key, age < 5 or age >= 9)
		world.set_platform_warning(key, age >= 3 and age < 5)
		if age >= 9: collapse.erase(key)

func reset_player() -> bool:
	if paused or reset_cooldown > 0 or transitioning: return false
	var fake: Dictionary = level.get("tricks", {}).get("fakeCheckpoint", {})
	if mode == "challenge" and completed_mm == 0 and not fake.is_empty() and int(fake.platformId) == checkpoint_id:
		checkpoint = Data.point(level.spawn)
		checkpoint_id = int(level.get("spawnPlatform", 0))
		toast("这个存档点是假的！复位回起点")
		moments.mark("fake", "假存档回起点")
	respawn()
	reset_cooldown = 10
	return true

func _begin_shatter(reason: String) -> void:
	if transitioning or completed or shatter != null: return
	moments.mark(reason, {"void": "一脚踩空", "high": "高空摔碎", "head": "倒栽葱"}.get(reason, "蛋壳摔碎"))
	transitioning = true
	falls += 1
	player.shattered = true
	player.visible = false
	virtual_fire = false
	shatter = ShellBurst.new()
	add_child(shatter)
	shatter.position = player.position
	var message := "从高处摔碎了"
	if reason == "head":
		message = "头先着地，蛋壳碎了"
	elif reason == "void":
		message = "掉出地图，蛋壳摔碎了"
		# The out-of-bounds trigger is below the decorative water or lava.
		shatter.position.y = -7.85
		for zone in level.get("lavaZones", []):
			var centre := Data.point(zone)
			if absf(centre.x - player.position.x) <= float(zone.get("w", 300)) / 2 and absf(centre.z - player.position.z) <= float(zone.get("d", 600)) / 2:
				shatter.position.y = centre.y
				break
	shatter.start(Color(Player.AVATAR_COLORS[player.avatar_index]))
	hud.toast(message + "！即将回到存档点", true)

func _clear_shatter() -> void:
	if shatter == null: return
	shatter.queue_free()
	shatter = null
	if hud.notice_below: hud.notice_until = 0
	transitioning = false

func respawn() -> void:
	if mode == "island": island.reset()
	_clear_shatter()
	player.teleport(checkpoint + Vector3.UP * 0.04)
	player.ground_id = checkpoint_id
	player.health = 3
	player.shield = false
	hit_lock = 1
	for body in crates: body.queue_free()
	crates.clear()
	for key in collapse:
		world.set_platform_enabled(key, true)
		world.set_platform_warning(key, false)
	collapse.clear()
	# Replenish only required supplies at the saved tool stage.
	for segment in level.get("routeSegments", []):
		if int(segment.from) != checkpoint_id or not segment.has("requiredGadget"): continue
		var kind: String = str(segment.requiredGadget)
		var missing: int = maxi(0, int(segment.get("requiredAmount", 1)) - int(inventory.get(kind, 0)))
		for item in records.gadgets:
			if item.data.id in segment.get("pickupIds", []) and item.available:
				missing = maxi(0, missing - int(item.data.get("amount", 0)))
		for item in records.gadgets:
			if missing <= 0: break
			if item.data.id in segment.get("pickupIds", []):
				var current: int = int(item.data.get("amount", 0)) if item.available else 0
				var restored: int = mini(missing, maxi(0, int(item.data.get("baseAmount", 1)) - current))
				item.data.amount = current + restored
				item.available = int(item.data.amount) > 0
				item.node.visible = item.available
				missing -= restored

func on_jump_started(ground: int) -> void:
	var trick: Dictionary = level.get("tricks", {}).get("jumpToFinish", {})
	if growth_active or is_custom or mode != "challenge" or challenge_number >= 990 or completed_mm > 0 or trick_used or trick.is_empty() or int(trick.platformId) != ground: return
	trick_used = true
	transitioning = true
	call_deferred("_jump_finish")

func _jump_finish() -> void:
	var target: int = str(level.challenge.distanceMm).to_int()
	skipped_mm = maxi(0, target - 1000 - traveled_mm)
	load_challenge(challenge_number, target - 1000, true)
	var gate: Dictionary = level.finishPortal
	player.teleport(Data.point(gate) - Vector3(0, -0.03, float(gate.get("radius", 1)) + 2))
	moments.mark("warp", "一跳到终点")
	toast("哎？一下跳到终点了！再走进终点门")

func _segment_progress_mm() -> int:
	var route: Array = level.get("routeWaypoints", [])
	var progress: float = 0
	for i in range(1, route.size()):
		var a: Vector3 = Data.point(route[i - 1])
		var b: Vector3 = Data.point(route[i])
		var direction: Vector3 = b - a
		var t: float = clampf((player.position - a).dot(direction) / maxf(0.001, direction.length_squared()), 0, 1)
		if player.position.distance_to(a.lerp(b, t)) < 6:
			progress = maxf(progress, lerpf(float(route[i-1].get("distance", 0)), float(route[i].get("distance", 0)), t))
	return mini(str(level.chunk.lengthMm).to_int(), int(round(progress * 1000)))

func _tick_portals() -> void:
	if transitioning: return
	for door in records.get("portals", []):
		var frame: Node = door.node
		if door.kind == "finish":
			if completed: continue
			var reason := _growth_gate_reason()
			frame.set_blocked(not reason.is_empty())
			if not reason.is_empty():
				if frame.should_warn(player.global_position): toast(reason)
				continue
		if not frame.crossed(player.motion_start, player.global_position): continue
		match str(door.kind):
			"finish":
				if mode == "challenge":
					transitioning = true
					call_deferred("_finish_segment")
			"exit":
				transitioning = true
				call_deferred("load_map", map_number)
			"challenge":
				transitioning = true
				var number: int = int(door.data.get("number", 1))
				call_deferred("load_challenge", number)
			"teleport":
				for other in records.portals:
					if other.kind == "teleport" and int(other.data.get("id", -1)) == int(door.data.get("target", -2)):
						var side := -1.0 if player.velocity.z < 0.0 else 1.0
						var landing := Data.point(other.data)
						var platform := get_surface(int(other.data.get("platformId", -1)))
						var offset := 1.1
						if not platform.is_empty():
							var edge := float(platform.z) + side * float(platform.d) * 0.5
							offset = clampf((edge - landing.z) * side - Player.BODY_RADIUS - 0.05, 0.0, offset)
						player.teleport(landing + Vector3(0, 0.04, side * offset))
						other.node.departing = offset <= 0.65
						break
		return

func _finish_segment() -> void:
	if is_custom or growth_active:
		finish_level()
		transitioning = false
		return
	var target: int = str(level.challenge.distanceMm).to_int()
	var next: int = completed_mm + str(level.chunk.lengthMm).to_int()
	if next < target:
		load_challenge(challenge_number, next, true)
	else:
		finish_level()
		transitioning = false

func _growth_gate_reason() -> String:
	if not growth_active: return ""
	var info: Dictionary = growth_spec()
	if growth_level > 1 and not growth_used_commands.get(str(info.command), false):
		return "先施放本关新能力 %s，再走进终点门" % info.name if growth_level > 20 else "先试用本关新键 %s · %s，再走进终点门" % [info.key, info.name]
	var goal := int(level.get("growthGoal", {}).get("minScore", 0))
	if score < goal: return "还需要收集到 %d 分 · 当前 %d 分" % [goal, score]
	return ""

func finish_level() -> void:
	if completed: return
	if growth_active:
		var reason := _growth_gate_reason()
		if not reason.is_empty():
			toast(reason)
			transitioning = false
			return
		completed = true
		moments.mark("win", "新能力通关" if growth_level > 1 else "迈出第一步")
		growth_best = maxi(growth_best, mini(Growth.COUNT, growth_level + 1))
		_save()
		events.append({"type":"growth_completed", "number":growth_level})
		paused = true
		toast("已解锁 %s · %s" % [Growth.spec(growth_level + 1).key, Growth.spec(growth_level + 1).name] if growth_level < Growth.COUNT else "1000 关完成 · 全部 999 种新能力已解锁")
		return
	completed = true
	if mode == "arena" and elapsed - _last_zero <= 5.0:
		moments.mark("comeback", "%d 分翻盘" % score)
	else:
		moments.mark("win", "%d 分过关" % score if mode == "arena" else "冲过终点")
	if is_custom:
		events.append({"type":"custom_completed", "id":custom_id})
		paused = true
		toast("工坊试玩完成 · 不计正式成绩与奖励")
		return
	if not is_custom:
		completed_levels[("C" if mode == "challenge" else "DZ") + str(challenge_number if mode == "challenge" else map_number)] = true
	_save()
	events.append({"type": "completed", "mode": mode, "number": challenge_number if mode == "challenge" else map_number})
	if not is_custom:
		_member_request("event", {"mode": mode, "level": challenge_number if mode == "challenge" else map_number, "elapsed": elapsed, "falls": falls, "score": score})
	# Rewards remain physical pickups. No tool is granted directly into the bag.
	var offset: int = 0
	for kind in catalog.rewardItems:
		var data: Dictionary = {"id": "reward-" + str(kind), "x": player.position.x + (-2.0 if offset % 2 == 0 else 2.0), "y": player.position.y, "z": player.position.z - 1.2 - (offset / 2) * 1.6, "gadget": kind, "amount": catalog.rewardItems[kind], "reward": true}
		var item: Dictionary = world.add_gadget(data)
		records.gadgets.append(item)
		offset += 1
	toast("通关！走近领取奖励道具")
	if mode == "arena" and map_number < 1000: auto_next = 3
	if mode == "challenge": paused = true

func _pending_rewards() -> Array:
	var pending: Array = []
	for item in records.get("gadgets", []):
		if item.available and item.data.get("reward", false): pending.append(item.data.duplicate(true))
	return pending

func _restore_rewards(pending: Array) -> void:
	for i in pending.size():
		var data: Dictionary = pending[i]
		data.x = checkpoint.x + (-2.0 if i % 2 == 0 else 2.0)
		data.y = checkpoint.y
		data.z = checkpoint.z - 1.2 - (i / 2) * 1.0
		records.gadgets.append(world.add_gadget(data))

func attack() -> void:
	if paused or transitioning: return
	if not growth_allows("attack"): return
	growth_note_action("attack")
	fire_timer = 0.3
	if weapon == 1:
		var node := MeshInstance3D.new()
		var sphere := SphereMesh.new()
		sphere.radius = 0.18
		sphere.height = 0.36
		node.mesh = sphere
		var material := StandardMaterial3D.new()
		material.albedo_color = Color("78d8ff")
		material.emission_enabled = true
		material.emission = Color("72baff")
		node.material_override = material
		node.position = player.position + Vector3.UP * 0.8 + player.facing * 0.9
		world.add_child(node)
		projectiles.append({"node": node, "velocity": player.facing * 22, "life": 1.6})
	else:
		var attack_bonus: float = float(player.growth_powers.advanced.attack_range_bonus) if growth_active and player.growth_powers.advanced != null else 0.0
		for enemy in records.get("monsters", []):
			if enemy.available and enemy.node.position.distance_to(player.position) < (3.0 if weapon == 0 else 3.7) + attack_bonus and (enemy.node.position - player.position).normalized().dot(player.facing) > -0.1:
				if growth_active:
					var ray := PhysicsRayQueryParameters3D.create(player.global_position + Vector3.UP * 0.7, enemy.node.global_position + Vector3.UP * 0.7, 1, [player.get_rid()])
					var wall: Dictionary = get_world_3d().direct_space_state.intersect_ray(ray)
					if not wall.is_empty() and wall.get("collider") != enemy.get("body"): continue
				_damage_enemy(enemy, 2 if weapon == 0 else 3)

func _tick_projectiles(dt: float) -> void:
	for shot in projectiles.duplicate():
		shot.node.position += shot.velocity * dt
		shot.life -= dt
		for enemy in records.get("monsters", []):
			if enemy.available and shot.node.position.distance_to(enemy.node.position + Vector3.UP * 0.7) < 1:
				_damage_enemy(enemy, 1)
				shot.life = 0
				break
		if shot.life <= 0:
			shot.node.queue_free()
			projectiles.erase(shot)

func _damage_enemy(enemy: Dictionary, damage: int) -> void:
	enemy.hp -= damage
	if enemy.get("label") is Label3D:
		enemy.label.text = str(enemy.data.get("enemyName", "敌人")) + " · 剩余 %d 发" % maxi(0, enemy.hp)
	if enemy.hp <= 0: _defeat(enemy)

func _defeat(enemy: Dictionary) -> void:
	enemy.available = false
	if growth_active and float(enemy.data.get("trainingRespawnSeconds", 0)) > 0:
		enemy["training_respawn_at"] = elapsed + maxf(5.0, float(enemy.data.trainingRespawnSeconds))
	enemy.node.visible = false
	if is_instance_valid(enemy.get("body")): enemy.body.collision_layer = 0
	toast("击退" + str(enemy.data.get("enemyName", "敌人")))

func _tick_monsters(dt: float) -> void:
	for enemy in records.get("monsters", []):
		if not enemy.available:
			if growth_active and enemy.has("training_respawn_at") and elapsed >= float(enemy.training_respawn_at):
				enemy.available = true
				enemy.hp = int(enemy.max_hp)
				enemy.node.position = enemy.get("base", Data.point(enemy.data))
				enemy.node.visible = true
				if is_instance_valid(enemy.get("body")): enemy.body.collision_layer = 1
				if enemy.get("label") is Label3D: enemy.label.text = str(enemy.data.get("enemyName", "练习怪")) + " · 剩余 %d 发" % int(enemy.max_hp)
				enemy.erase("training_respawn_at")
			else: continue
		var controlled: bool = growth_active and player.growth_powers.advanced != null and player.growth_powers.advanced.enemy_motion(enemy, dt)
		var speed_scale: float = float(player.growth_powers.advanced.enemy_speed_multiplier) if growth_active and player.growth_powers.advanced != null else 1.0
		var patrol: Array = enemy.data.get("patrol", [])
		var index: int = int(enemy.get("patrol_index", 0))
		if not controlled and not patrol.is_empty():
			var goal: Vector3 = Data.point(patrol[index % patrol.size()])
			goal.y = enemy.node.position.y
			enemy.node.position = enemy.node.position.move_toward(goal, dt * float(enemy.data.get("speed", 2)) * speed_scale)
			if enemy.node.position.distance_to(goal) < 0.15: enemy.patrol_index = index + 1
		if enemy.node.position.distance_to(player.position) < 1.5 and player.position.y < enemy.node.position.y + 1.6:
			_hit_player()

func _tick_hazards() -> void:
	for rec in records.get("hazards", []):
		var data: Dictionary = rec.data
		var pos: Vector3 = rec.node.position
		var offset: Vector3 = player.position - pos
		var kind: String = str(data.get("type", ""))
		if absf(offset.y) > 1.5: continue
		if kind == "gate":
			if rec.get("closed", false) and absf(offset.x) < float(data.get("w", 4))/2 and absf(offset.z) < 0.65: _hit_player()
		elif kind in ["sweeper", "pendulum", "bumper", "pusher"]:
			var local: Vector3 = rec.node.to_local(player.global_position)
			if absf(local.x) < float(data.get("w", 3))/2 + 0.4 and absf(local.z) < 0.6: _hit_player()

func _hit_player() -> void:
	if hit_lock > 0: return
	hit_lock = 1.1
	if player.shield:
		player.shield = false
		toast("护盾抵挡了一次伤害")
		return
	player.health -= 1
	if player.health <= 0:
		falls += 1
		respawn()
	else:
		player.velocity += Vector3(-player.facing.x * 5, 5, -player.facing.z * 5)

func set_weather() -> void:
	weather = (weather + 1) % 5
	_apply_weather()
	_save()

func _apply_weather() -> void:
	sky_particles.emitting = weather in [1, 2]
	sky_particles.color = Color("aed8ef") if weather == 1 else Color.WHITE
	environment.environment.background_color = Color("b9cad7") if weather in [1, 3] else Color("c5e8fa")

func _moment_directory() -> String:
	return "" if DisplayServer.get_name() == "headless" else "user://moments-v1"

func open_gallery() -> void:
	if ad_active or replay_active: return
	_replay_was_paused = paused
	paused = true
	virtual_move = Vector2.ZERO
	virtual_fire = false
	moments.reel.finish_pending()
	moments.reel.restore()
	gallery = MomentGallery.new()
	gallery.theme = hud.root_ui.theme
	gallery.closed.connect(_close_gallery, CONNECT_ONE_SHOT)
	hud.show_overlay(gallery)
	gallery.setup(moments)

func _close_gallery() -> void:
	if not replay_active: return
	gallery.hold()
	gallery.hide()
	gallery.queue_free()
	gallery = null
	paused = _replay_was_paused
	if race:
		race.ui.show()
		return
	hud.root_ui.show()
	hud.refresh(self)

func start_ad() -> void:
	if paused or transitioning or growth_active or ad_active: return
	paused = true
	virtual_move = Vector2.ZERO
	virtual_fire = false
	reward_video = RewardVideo.new()
	reward_video.theme = hud.root_ui.theme
	hud.show_overlay(reward_video)
	reward_video.closed.connect(_end_ad, CONNECT_ONE_SHOT)
	if not reward_video.start():
		_end_ad(false)
		toast("视频暂时无法播放，请稍后重试")

func _end_ad(watched: bool) -> void:
	if not ad_active: return
	reward_video.hide()
	reward_video.queue_free()
	reward_video = null
	hud.root_ui.show()
	paused = false
	if not watched:
		toast("观看已取消，未补充道具")
		return
	for item in records.get("gadgets", []):
		if item.data.get("reward", false): continue
		item.data.amount = int(item.data.get("baseAmount", 1))
		item.available = true
		item.node.visible = true
	toast("补给已在原位置刷新，请走近拾取")

func toast(message: String) -> void:
	if is_instance_valid(hud): hud.toast(message)

func _load_save() -> void:
	if not FileAccess.file_exists("user://progress.json"): return
	var saved: Dictionary = Data.read_json("user://progress.json")
	completed_levels = saved.get("completed", {})
	avatar = int(saved.get("avatar", 0))
	weather = int(saved.get("weather", 0))
	growth_best = clampi(int(saved.get("growthBest", 1)), 1, Growth.COUNT)
	_restore_growth_preferences(saved)

func _restore_growth_preferences(saved: Dictionary) -> void:
	var pending_lesson: String = str(growth_spec().command) if growth_active and growth_level > 20 else ""
	var keep_new_ability: bool = not pending_lesson.is_empty() and not growth_used_commands.has(pending_lesson)
	var slots: Variant = saved.get("growthSlots", [])
	if slots is Array:
		for i in mini(8, slots.size()):
			if slots[i] is String:
				var unlock: int = Growth.unlock_level(slots[i])
				growth_slots[i] = str(slots[i]) if unlock >= 2 and unlock <= growth_best else ""
	var selected: String = str(saved.get("growthSelected", growth_selected))
	var selected_at: int = Growth.unlock_level(selected)
	if selected_at >= 2 and selected_at <= growth_best:
		growth_selected = selected if not growth_active or growth_allows(selected) else ""
	if keep_new_ability:
		growth_selected = pending_lesson
		growth_slots[0] = pending_lesson

func _save() -> void:
	_save_local()
	_member_request("save", {"completed": completed_levels, "avatar": avatar, "weather": weather, "growthBest": growth_best, "growthSelected": growth_selected, "growthSlots": growth_slots})

func _save_local() -> void:
	var file := FileAccess.open("user://progress.json", FileAccess.WRITE)
	if file: file.store_string(JSON.stringify({"completed": completed_levels, "avatar": avatar, "weather": weather, "growthBest": growth_best, "growthSelected": growth_selected, "growthSlots": growth_slots}))

func _setup_membership() -> void:
	if not OS.has_feature("web"): return
	_member_bridge = JavaScriptBridge.get_interface("EggMembership")
	if _member_bridge == null: return
	_member_callback = JavaScriptBridge.create_callback(_on_membership_event)
	_member_bridge.listen(_member_callback)
	if not custom_id.is_empty():
		_member_request("map", {"id": custom_id})

func _member_request(kind: String, payload: Dictionary) -> void:
	if _member_bridge != null:
		_member_bridge.request(kind, JSON.stringify(payload), _member_callback)

func _on_membership_event(arguments: Array) -> void:
	if arguments.is_empty(): return
	var parsed: Variant = JSON.parse_string(str(arguments[0]))
	if not parsed is Dictionary: return
	var payload: Dictionary = parsed
	match str(payload.get("type", "")):
		"status":
			membership.update_status(payload)
			if membership.avatar_allowed(preferred_avatar):
				avatar = preferred_avatar
			elif not membership.avatar_allowed(avatar):
				avatar = 0
			player.set_avatar(avatar)
		"closed":
			paused = _member_pause_before
		"cloud":
			var save: Dictionary = payload.get("save", {})
			growth_best = maxi(growth_best, clampi(int(save.get("growthBest", 1)), 1, Growth.COUNT))
			for key in save.get("completed", {}):
				if save.completed[key] == true: completed_levels[str(key)] = true
			if payload.get("initial", false):
				_restore_growth_preferences(save)
				var cloud_avatar: int = int(save.get("avatar", avatar))
				if membership.avatar_allowed(cloud_avatar):
					avatar = cloud_avatar
					preferred_avatar = avatar
					player.set_avatar(avatar)
				weather = clampi(int(save.get("weather", weather)), 0, 4)
				_apply_weather()
				_save()
			else:
				_save_local()
		"map":
			var map_data: Dictionary = payload.get("result", {}).get("map", {})
			var scene: Dictionary = map_data.get("data", map_data.get("scene", {}))
			if scene.is_empty():
				toast("工坊地图无法读取")
				return
			_leave_growth()
			_leave_island()
			mode = "challenge"
			challenge_number = 0
			completed_mm = 0
			is_custom = true
			_install(scene)
			custom_id = str(map_data.get("id", custom_id))
			if OS.has_feature("web"):
				JavaScriptBridge.eval("history.replaceState(null,'','#custom='+encodeURIComponent(" + JSON.stringify(custom_id) + "))")
			toast("工坊试玩 · 不计入正式关卡成绩")
		"error":
			toast(str(payload.get("message", "会员服务暂不可用")))

func open_member_center() -> void:
	if _member_bridge == null:
		toast("会员中心请使用网页版本打开")
		return
	_member_pause_before = paused
	paused = true
	virtual_move = Vector2.ZERO
	virtual_fire = false
	_member_bridge.open(JSON.stringify({"mode": mode, "level": challenge_number if mode == "challenge" else map_number, "elapsed": elapsed, "falls": falls, "score": score, "inventory": inventory}))

func cycle_avatar() -> void:
	var available: Array[int] = membership.avatars()
	var index: int = available.find(avatar)
	avatar = available[(index + 1) % available.size()]
	preferred_avatar = avatar
	player.set_avatar(avatar)
	_save()

func avatar_name() -> String:
	return Membership.NAMES[clampi(avatar, 0, Membership.NAMES.size() - 1)]

func retry_custom() -> void:
	if is_custom:
		var scene: Dictionary = level.duplicate(true)
		_install(scene)
		is_custom = true
