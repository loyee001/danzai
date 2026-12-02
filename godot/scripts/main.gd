extends Node3D

const Data = preload("res://scripts/course_data.gd")
const Player = preload("res://scripts/egg_player.gd")
const World = preload("res://scripts/world_builder.gd")
const Hud = preload("res://scripts/hud.gd")
var catalog: Dictionary = {}
var level: Dictionary = {}
var records: Dictionary = {}
var inventory: Dictionary = {"jetpack": 0, "crate": 0, "grapple": 0, "fish": 0}
var player: CharacterBody3D
var world: Node3D
var camera: Camera3D
var hud: CanvasLayer
var environment: WorldEnvironment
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
var completed: bool = false
var completed_levels: Dictionary = {}
var collapse: Dictionary = {}
var crates: Array = []
var projectiles: Array = []
var fire_timer: float = 0
var reset_latch: bool = false
var portal_lock: float = 0
var hit_lock: float = 0
var ad_remaining: float = 0
var auto_next: float = 0
var trick_used: bool = false
var skipped_mm: int = 0
var events: Array = []
var sky_particles: CPUParticles3D

func _ready() -> void:
	catalog = Data.read_json("res://data/catalog.json")
	_load_save()
	world = World.new()
	world.label_font = load("res://assets/fonts/NotoSansSC.ttf")
	add_child(world)
	player = Player.new()
	add_child(player)
	player.setup(self)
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
	var start: int = 1
	if OS.has_feature("web"):
		var hash_text: String = str(JavaScriptBridge.eval("window.location.hash"))
		if "map=" in hash_text and not "challenge=" in hash_text:
			mode = "arena"
		for part in hash_text.trim_prefix("#").split("&"):
			if part.begins_with("challenge="):
				start = clampi(part.trim_prefix("challenge=").to_int(), 1, 1000)
			if part == "mode=arena":
				mode = "arena"
			if part.begins_with("map=DZ-"):
				map_number = clampi(part.trim_prefix("map=DZ-").to_int(), 1, 1000)
	if mode == "arena":
		load_map(map_number)
	else:
		load_challenge(start)
	get_window().focus_exited.connect(_focus_lost)

func _focus_lost() -> void:
	paused = true
	virtual_move = Vector2.ZERO
	virtual_fire = false
	if ad_remaining > 0:
		ad_remaining = 0
		toast("观看已取消，未补充道具")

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
	var sun := DirectionalLight3D.new()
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
	if data.is_empty():
		toast("关卡数据未找到，请先运行数据导出")
		return
	var saved_health: int = player.health
	var saved_shield: bool = player.shield
	level = data
	records = world.build(level)
	collapse.clear()
	crates.clear()
	for shot in projectiles:
		if is_instance_valid(shot.node):
			shot.node.queue_free()
	projectiles.clear()
	scene_time = 0
	checkpoint = Data.point(level.spawn)
	checkpoint_id = int(level.get("spawnPlatform", 0))
	player.teleport(checkpoint + Vector3.UP * 0.03)
	player.ground_id = checkpoint_id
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
	portal_lock = 0.6
	camera.position = player.position + Vector3(0, 6.2, -10.2)

func load_challenge(number: int, distance_mm: int = 0, preserve: bool = false) -> void:
	var existing_bag: Dictionary = inventory.duplicate()
	var carrying: bool = not level.is_empty()
	var pending: Array = _pending_rewards()
	mode = "challenge"
	challenge_number = clampi(number, 1, 1000)
	completed_mm = distance_mm
	_install(Data.challenge(challenge_number, completed_mm), preserve)
	if carrying: inventory = existing_bag
	_restore_rewards(pending)
	if OS.has_feature("web"):
		JavaScriptBridge.eval("history.replaceState(null,'','#challenge=%d&map=DZ-%03d')" % [challenge_number, map_number])

func load_map(number: int) -> void:
	var existing_bag: Dictionary = inventory.duplicate()
	var carrying: bool = not level.is_empty()
	var pending: Array = _pending_rewards()
	mode = "arena"
	map_number = clampi(number, 1, 1000)
	completed_mm = 0
	_install(Data.read_json("res://data/maps/%04d.json.gz" % map_number))
	if carrying: inventory = existing_bag
	_restore_rewards(pending)
	if OS.has_feature("web"):
		JavaScriptBridge.eval("history.replaceState(null,'','#mode=arena&map=DZ-%03d')" % map_number)

func _physics_process(dt: float) -> void:
	if level.is_empty() or paused or transitioning:
		return
	elapsed += dt
	scene_time += dt
	reset_cooldown = maxf(0, reset_cooldown - dt)
	portal_lock = maxf(0, portal_lock - dt)
	hit_lock = maxf(0, hit_lock - dt)
	fire_timer -= dt
	var holding: bool = virtual_fire or Input.is_physical_key_pressed(KEY_F) or Input.is_physical_key_pressed(KEY_J)
	if holding and fire_timer <= 0:
		attack()
	var reset_keys: bool = Input.is_physical_key_pressed(KEY_R) and Input.is_physical_key_pressed(KEY_U) and Input.is_physical_key_pressed(KEY_O)
	if reset_keys and not reset_latch:
		reset_player()
	reset_latch = reset_keys
	world.animate(scene_time, dt)
	_tick_collapse()
	_tick_pickups()
	_tick_monsters(dt)
	_tick_projectiles(dt)
	_tick_hazards()
	_tick_portals()
	if player.position.y < -8:
		falls += 1
		respawn()
	if mode == "challenge":
		traveled_mm = maxi(traveled_mm, completed_mm + _segment_progress_mm())
	if auto_next > 0:
		auto_next -= dt
		if auto_next <= 0:
			load_map(map_number + 1)
	if ad_remaining > 0:
		ad_remaining -= dt
		if ad_remaining <= 0:
			for item in records.get("gadgets", []):
				if item.data.get("reward", false): continue
				item.data.amount = int(item.data.get("baseAmount", 1))
				item.available = true
				item.node.visible = true
			toast("补给已在原位置刷新，请走近拾取")

func _process(dt: float) -> void:
	if not is_instance_valid(player) or level.is_empty():
		return
	var look: Vector3 = player.position + Vector3(0, 1.6, 3)
	var desired: Vector3 = player.position + Vector3(0, 6.2, -10.2)
	if overview:
		var bounds: Dictionary = level.get("bounds", {})
		var span: float = maxf(float(bounds.get("maxZ", 60)) - float(bounds.get("minZ", -15)), 40)
		look = Vector3(0, 0, float(bounds.get("maxZ", 60)) * 0.48)
		desired = look + Vector3(0, span * 0.72, -span * 0.5)
	camera.position = camera.position.lerp(desired, 1 - exp(-dt * 8))
	camera.look_at(look)
	sky_particles.position = player.position + Vector3(0, 12, 0)
	sky_particles.speed_scale = 0 if paused else 1
	hud.refresh(self)

func _unhandled_key_input(event: InputEvent) -> void:
	if not event is InputEventKey or not event.pressed or event.echo:
		return
	match event.physical_keycode:
		KEY_ESCAPE: paused = not paused
		KEY_M: overview = not overview
		KEY_Q: weapon = (weapon + 1) % 3
		KEY_1: weapon = 0
		KEY_2: weapon = 1
		KEY_3: weapon = 2
		KEY_F, KEY_J:
			if not paused: attack()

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
		if not bean.available or not _near(bean.data, maxf(0.9, float(bean.data.get("radius", 0.7))), maxf(1.8, float(bean.data.get("radius", 0.7)) + 0.75)): continue
		var value: int = int(bean.data.get("value", 1))
		if bean.data.get("effect", "") in ["zero", "multiply-zero"] or bean.data.get("multiplier", 1) == 0:
			score = 0
			for positive in records.beans:
				if int(positive.data.get("value", 1)) > 0:
					positive.available = true
					positive.node.visible = true
			toast("×0 豆！积分归零")
		else:
			score = maxi(0, score + value)
		bean.available = false
		bean.node.visible = false
		bean.refresh_at = scene_time + 30
		if mode == "arena" and not completed and score >= int(level.get("requiredScore", 1)):
			finish_level()
	for item in records.get("gadgets", []):
		var kind: String = str(item.data.get("gadget", "crate"))
		if item.available and _near(item.data, 1.0, 1.4) and int(inventory.get(kind, 0)) < 9:
			var added: int = mini(9 - int(inventory.get(kind, 0)), int(item.data.get("amount", 1)))
			inventory[kind] = int(inventory.get(kind, 0)) + added
			item.data.amount = int(item.data.get("amount", 1)) - added
			item.available = int(item.data.amount) > 0
			item.node.visible = item.available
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
	respawn()
	reset_cooldown = 10
	return true

func respawn() -> void:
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
	if mode != "challenge" or challenge_number >= 990 or completed_mm > 0 or trick_used or trick.is_empty() or int(trick.platformId) != ground: return
	trick_used = true
	transitioning = true
	call_deferred("_jump_finish")

func _jump_finish() -> void:
	var target: int = str(level.challenge.distanceMm).to_int()
	skipped_mm = maxi(0, target - 1000 - traveled_mm)
	load_challenge(challenge_number, target - 1000, true)
	var gate: Dictionary = level.finishPortal
	player.teleport(Data.point(gate) - Vector3(0, -0.03, float(gate.get("radius", 1)) + 2))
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
	if portal_lock > 0 or transitioning: return
	for door in records.get("portals", []):
		if not _near(door.data, float(door.data.get("radius", 1.4)), 2): continue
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
						player.teleport(Data.point(other.data) + Vector3(0, 0.1, 2))
						portal_lock = 1
		return

func _finish_segment() -> void:
	var target: int = str(level.challenge.distanceMm).to_int()
	var next: int = completed_mm + str(level.chunk.lengthMm).to_int()
	if next < target:
		load_challenge(challenge_number, next, true)
	else:
		finish_level()
		transitioning = false

func finish_level() -> void:
	if completed: return
	completed = true
	completed_levels[("C" if mode == "challenge" else "DZ") + str(challenge_number if mode == "challenge" else map_number)] = true
	_save()
	events.append({"type": "completed", "mode": mode, "number": challenge_number if mode == "challenge" else map_number})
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
		for enemy in records.get("monsters", []):
			if enemy.available and enemy.node.position.distance_to(player.position) < (3.0 if weapon == 0 else 3.7) and (enemy.node.position - player.position).normalized().dot(player.facing) > -0.1:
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
	enemy.node.visible = false
	if is_instance_valid(enemy.get("body")): enemy.body.collision_layer = 0
	toast("击退" + str(enemy.data.get("enemyName", "敌人")))

func _tick_monsters(dt: float) -> void:
	for enemy in records.get("monsters", []):
		if not enemy.available: continue
		var patrol: Array = enemy.data.get("patrol", [])
		var index: int = int(enemy.get("patrol_index", 0))
		if not patrol.is_empty():
			var goal: Vector3 = Data.point(patrol[index % patrol.size()])
			goal.y = enemy.node.position.y
			enemy.node.position = enemy.node.position.move_toward(goal, dt * float(enemy.data.get("speed", 2)))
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

func start_ad() -> void:
	if paused or ad_remaining > 0: return
	ad_remaining = 6
	toast("本地模拟补给广告 · 保持页面可见，观看 6 秒")

func toast(message: String) -> void:
	if is_instance_valid(hud): hud.toast(message)

func _load_save() -> void:
	if not FileAccess.file_exists("user://progress.json"): return
	var saved: Dictionary = Data.read_json("user://progress.json")
	completed_levels = saved.get("completed", {})
	avatar = int(saved.get("avatar", 0))
	weather = int(saved.get("weather", 0))

func _save() -> void:
	var file := FileAccess.open("user://progress.json", FileAccess.WRITE)
	if file: file.store_string(JSON.stringify({"completed": completed_levels, "avatar": avatar, "weather": weather}))
