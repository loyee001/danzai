extends RefCounted
## Executable recipes for the 980 later unlocks. Objects, jobs and fields are
## bounded and game-time based; effects never run outside the growth campaign.

const Catalog = preload("res://scripts/growth_catalog.gd")
const MAX_OBJECTS: int = 40
const MAX_JOBS: int = 64
const USES_PER_STAGE: int = 3
var player: CharacterBody3D
var host: Node
var _parent_ref: WeakRef
var enemy_speed_multiplier: float = 1.0
var attack_range_bonus: float = 0.0
var magnet_radius: float = 0.0
var motion_vector: Vector3 = Vector3.ZERO
var motion_remaining: float = 0.0
var wind_velocity: Vector3 = Vector3.ZERO
var hover_remaining: float = 0.0
var slowfall_remaining: float = 0.0
var _slow_remaining: float = 0.0
var _size_remaining: float = 0.0
var _magnet_remaining: float = 0.0
var _clock: float = 0.0
var _next_object: int = 0
var _uses: Dictionary = {}
var _objects: Array[Dictionary] = []
var _jobs: Array[Dictionary] = []
var _fields: Array[Dictionary] = []
var _enemy_states: Dictionary = {}
var _safe_history: Array[Vector3] = []
var _history_clock: float = 0.0
var _collider: CollisionShape3D
var _visual: Node3D
var last_effects: Array[String] = []
var executed_deliveries: Dictionary = {}

func setup(owner_player: CharacterBody3D, owner_host: Node, owner_powers: RefCounted) -> void:
	player = owner_player
	host = owner_host
	_parent_ref = weakref(owner_powers)
	for child in player.get_children():
		if child is CollisionShape3D and _collider == null: _collider = child
	_visual = player.get_node_or_null("EggAppearance")

func active() -> bool:
	return host != null and bool(host.get("growth_active"))

func _powers() -> RefCounted:
	return _parent_ref.get_ref() as RefCounted

func handles(command: String) -> bool:
	return Catalog.unlock_level(command) > 20

func remaining(command: String) -> int:
	return maxi(0, USES_PER_STAGE - int(_uses.get(command, 0)))

func object_count() -> int: return _objects.size()
func job_count() -> int: return _jobs.size()

func reset_stage() -> void:
	clear_motion()
	_uses.clear()
	last_effects.clear()
	executed_deliveries.clear()
	_safe_history.clear()
	_history_clock = 0
	_slow_remaining = 0
	_magnet_remaining = 0
	enemy_speed_multiplier = 1
	magnet_radius = 0
	_restore_size(true)
	for record in _objects:
		_dispose(record)
	_objects.clear()
	_fields.clear()
	_jobs.clear()
	_enemy_states.clear()

func clear_motion() -> void:
	motion_vector = Vector3.ZERO
	motion_remaining = 0
	hover_remaining = 0
	slowfall_remaining = 0
	wind_velocity = Vector3.ZERO
	# A teleport/death cancels pending movement and delayed recipes, but does
	# not refund successful casts. Stage reset is the only quota reset.
	_jobs.clear()

func tick(dt: float) -> void:
	if not active() or bool(host.get("paused")): return
	_clock += dt
	motion_remaining = maxf(0, motion_remaining - dt)
	hover_remaining = maxf(0, hover_remaining - dt)
	slowfall_remaining = maxf(0, slowfall_remaining - dt)
	_slow_remaining = maxf(0, _slow_remaining - dt)
	_magnet_remaining = maxf(0, _magnet_remaining - dt)
	_size_remaining = maxf(0, _size_remaining - dt)
	enemy_speed_multiplier = 0.4 if _slow_remaining > 0 else 1.0
	magnet_radius = 8.0 if _magnet_remaining > 0 else 0.0
	wind_velocity = Vector3.ZERO
	if _size_remaining <= 0 and _visual != null and _visual.scale.distance_to(Vector3.ONE) > 0.01: _restore_size()
	_history_clock -= dt
	if _history_clock <= 0 and player.is_on_floor() and _safe_feet(player.global_position + Vector3.UP * 0.08):
		_safe_history.append(player.global_position)
		if _safe_history.size() > 8: _safe_history.pop_front()
		_history_clock = 0.6
	_tick_jobs(dt)
	_tick_objects(dt)
	_tick_fields(dt)
	for key in _enemy_states.keys():
		var state: Dictionary = _enemy_states[key]
		state.life = float(state.life) - dt
		if float(state.life) <= 0 or not is_instance_valid(state.enemy.get("node")):
			_enemy_states.erase(key)

func try_action(command: String) -> bool:
	if not active() or not handles(command) or not bool(host.call("growth_allows", command)): return false
	if remaining(command) <= 0:
		_notice("这个能力本关已施放 3 次，重试关卡可重新练习")
		return false
	var number: int = Catalog.unlock_level(command)
	var recipe: Dictionary = Catalog.spec(number)
	var origin: Vector3 = player.global_position
	var facing: Vector3 = _facing()
	var delivery: String = str(recipe.delivery)
	last_effects.clear()
	var succeeded: bool = false
	if delivery == "beacon":
		succeeded = _field("recipe", origin, 5.0, {"primary":recipe.primary,"secondary":recipe.secondary})
	else:
		succeeded = _effect(str(recipe.primary), origin, facing)
		match delivery:
			"paired": succeeded = _schedule(str(recipe.secondary), origin, facing, 0.35) or succeeded
			"delayed": succeeded = _schedule(str(recipe.secondary), origin, facing, 1.2) or succeeded
			"echo":
				succeeded = _schedule(str(recipe.primary), origin, facing, 0.75) or succeeded
				_schedule(str(recipe.secondary), origin, facing, 1.5)
			"landing", "airborne": succeeded = _schedule(str(recipe.secondary), origin, facing, 0.12, delivery) or succeeded
			"rebound":
				succeeded = _effect(str(recipe.secondary), origin, facing) or succeeded
				_schedule("return", origin, facing, 2.5)
			"orbit":
				for i in 4:
					var angle: float = float(i) * TAU / 4
					succeeded = _schedule(str(recipe.secondary), origin + Vector3(cos(angle),0,sin(angle)) * 2.0, facing, 0.45 * (i + 1)) or succeeded
			"trail":
				for i in 3: succeeded = _schedule(str(recipe.secondary), origin, facing, 0.7 * (i + 1), "trail") or succeeded
	if not succeeded: return false
	_uses[command] = int(_uses.get(command, 0)) + 1
	executed_deliveries[delivery] = true
	_pulse(origin, Color("bda2ff"), 1.0)
	_notice("%s · 剩余 %d 次" % [recipe.name, remaining(command)])
	return true

func _schedule(effect: String, origin: Vector3, facing: Vector3, delay: float, trigger: String = "time") -> bool:
	if _jobs.size() >= MAX_JOBS: return false
	_jobs.append({"effect":effect,"origin":origin,"facing":facing,"delay":delay,"trigger":trigger,"timeout":8.0,"was_air":not player.is_on_floor()})
	return true

func _tick_jobs(dt: float) -> void:
	for job in _jobs.duplicate():
		if not _jobs.has(job): continue
		job.delay = float(job.delay) - dt
		job.timeout = float(job.timeout) - dt
		if not player.is_on_floor(): job.was_air = true
		var trigger: String = str(job.trigger)
		var ready: bool = float(job.delay) <= 0
		if trigger == "landing": ready = ready and bool(job.was_air) and player.is_on_floor()
		elif trigger == "airborne": ready = ready and not player.is_on_floor()
		if float(job.timeout) <= 0:
			_jobs.erase(job)
		elif ready:
			_jobs.erase(job)
			var where: Vector3 = player.global_position if trigger in ["trail","landing","airborne"] else job.origin
			_effect(str(job.effect), where, job.facing)

func _effect(effect: String, origin: Vector3, facing: Vector3) -> bool:
	last_effects.append(effect)
	match effect:
		"air_jump":
			player.velocity.y = maxf(player.velocity.y, 12.0)
			player.set("jump_buffer", 0.0)
			player.set("coyote", 0.0)
			_pulse(player.global_position, Color("9de4ff"), 0.8)
			return true
		"forward_impulse", "sidestep":
			motion_vector = facing * 19.0 if effect == "forward_impulse" else facing.cross(Vector3.UP) * 11.0
			motion_remaining = 0.32
			_pulse(origin, Color("98e7cf"), 0.8)
			return true
		"hover": hover_remaining = 2.5; return true
		"slowfall": slowfall_remaining = 6.0; return true
		"blink":
			var target: Dictionary = _powers().call("space_target")
			if target.is_empty(): return _field("blink", origin, 2.2, {})
			_move_player(target.position, int(target.platform_id))
			return true
		"return", "rewind":
			var destination: Vector3 = origin if effect == "return" else (_safe_history[0] if not _safe_history.is_empty() else origin)
			if _safe_feet(destination + Vector3.UP * 0.1):
				_move_player(destination + Vector3.UP * 0.05, -1)
				return true
			return _field("rewind", origin, 2.3, {})
		"shield": player.set("shield", true); return _field("shield", origin, 2.5, {})
		"heal": player.set("health", mini(3, int(player.get("health")) + 1)); return _field("heal", origin, 2.6, {})
		"anchor":
			_record_anchor()
			return _field("anchor", origin, 2.0, {})
		"freeze": _powers().set("freeze_remaining", maxf(3.5, float(_powers().get("freeze_remaining")))); return true
		"slow_enemies": _slow_remaining = 6; enemy_speed_multiplier = 0.4; return _field(effect, origin, 8, {})
		"repel", "pull", "shock", "chain_lightning", "launch_enemies":
			_affect_enemies(effect, origin)
			return _field(effect, origin, 8.0, {})
		"shrink":
			_size_remaining = 7
			_apply_size(0.58)
			return true
		"giant":
			if _apply_size(1.4):
				_size_remaining = 7
				attack_range_bonus = 2.0
				return true
			return _field("giant", origin, 2.6, {})
		"bridge":
			var made: bool = false
			for i in 3: made = _solid(origin + facing * (4.0 + i * 3.0) - Vector3.UP * 0.12, Vector3(3.2,0.3,3.2), "bridge", 14) or made
			return made
		"stairs":
			var made: bool = false
			for i in 4: made = _solid(origin + facing * (2.4 + i * 1.6) + Vector3.UP * (0.6 + i * 0.7), Vector3(2.6,0.5,2.0), "stairs", 16) or made
			return made
		"wall": return _solid(origin + facing * 3.5 + Vector3.UP * 2.4, Vector3(4.0,2.4,0.5), "wall", 12)
		"bounce_pad": return _solid(origin + facing * 2.6 + Vector3.UP * 0.12, Vector3(3,0.25,3), "bounce", 15)
		"lift": return _solid(origin - Vector3.UP * 0.12, Vector3(3.4,0.3,3.4), "lift", 15)
		"wind_field": return _field(effect, origin + facing * 2.0, 4.0, {"direction":facing})
		"magnet": _magnet_remaining = 7; magnet_radius = 8; return _field(effect, origin, 8.0, {})
		"bean_convert": _convert_beans(origin); return _field(effect, origin, 8.0, {})
		"bean_seed": return _seed_beans(origin, facing)
	return false

func _facing() -> Vector3:
	var value: Vector3 = player.get("facing")
	value.y = 0
	return value.normalized() if value.length_squared() > 0.01 else Vector3.BACK

func _move_player(feet: Vector3, platform_id: int) -> void:
	var before: Vector3 = player.global_position
	if host.has_method("growth_teleport"): host.call("growth_teleport", feet, platform_id)
	else: player.call("teleport", feet); player.set("ground_id", platform_id)
	_pulse(before, Color("c79aff"), 1.0)
	_pulse(feet, Color("c79aff"), 1.0)

func _safe_feet(feet: Vector3) -> bool:
	if not player.is_inside_tree(): return false
	var capsule := CapsuleShape3D.new()
	capsule.radius = 0.46
	capsule.height = 1.35
	var query := PhysicsShapeQueryParameters3D.new()
	query.shape = capsule
	query.transform = Transform3D(Basis.IDENTITY, feet + Vector3.UP * 0.68)
	query.collision_mask = 1
	query.exclude = [player.get_rid()]
	query.margin = 0.01
	if not player.get_world_3d().direct_space_state.intersect_shape(query, 1).is_empty(): return false
	var ray := PhysicsRayQueryParameters3D.create(feet + Vector3.UP * 0.3, feet - Vector3.UP * 0.45, 1, [player.get_rid()])
	return not player.get_world_3d().direct_space_state.intersect_ray(ray).is_empty()

func _record_anchor() -> bool:
	if not player.is_on_floor(): return false
	var ground: int = int(player.get("ground_id"))
	var level: Dictionary = host.get("level")
	for platform in level.get("platforms", []):
		if int(platform.get("id", -1)) != ground: continue
		if not str(platform.get("type", "plain")) in ["plain","checkpoint"]: return false
		if absf(player.global_position.y - float(platform.y)) > 0.18: return false
		if absf(player.global_position.x - float(platform.x)) > float(platform.w) * 0.5 or absf(player.global_position.z - float(platform.z)) > float(platform.d) * 0.5: return false
		var feet := Vector3(float(platform.x), float(platform.y) + 0.05, float(platform.z))
		if not _safe_feet(feet): return false
		host.set("checkpoint", feet)
		host.set("checkpoint_id", ground)
		return true
	return false

func _apply_size(scale_value: float, force: bool = false) -> bool:
	if not force and _visual != null and scale_value > _visual.scale.x and not _size_fits(scale_value): return false
	if _visual != null: _visual.scale = Vector3.ONE * scale_value
	if _collider != null and _collider.shape is CapsuleShape3D:
		var capsule: CapsuleShape3D = _collider.shape
		capsule.radius = 0.43 * scale_value
		capsule.height = 1.3 * scale_value
		_collider.position.y = 0.65 * scale_value
	return true

func _size_fits(scale_value: float) -> bool:
	if not player.is_inside_tree(): return true
	var capsule := CapsuleShape3D.new()
	capsule.radius = 0.43 * scale_value
	capsule.height = 1.3 * scale_value
	var query := PhysicsShapeQueryParameters3D.new()
	query.shape = capsule
	query.transform = Transform3D(Basis.IDENTITY, player.global_position + Vector3.UP * (0.65 * scale_value + 0.012))
	query.collision_mask = 1
	query.exclude = [player.get_rid()]
	query.margin = 0.001
	return player.get_world_3d().direct_space_state.intersect_shape(query, 1).is_empty()

func _restore_size(force: bool = false) -> void:
	if not _apply_size(1.0, force):
		_size_remaining = 0.35
		return
	_size_remaining = 0
	attack_range_bonus = 0

func _parent() -> Node:
	var world: Node = host.get("world")
	return world if is_instance_valid(world) else host

func _make_room() -> void:
	while _objects.size() >= MAX_OBJECTS:
		var oldest: Dictionary = _objects.pop_front()
		_dispose(oldest)
	_fields = _fields.filter(func(field: Dictionary) -> bool: return is_instance_valid(field.get("node")) and not field.node.is_queued_for_deletion())

func _dispose(record: Dictionary) -> void:
	if record.has("bean"):
		var records: Dictionary = host.get("records")
		var beans: Array = records.get("beans", [])
		beans.erase(record.bean)
	if is_instance_valid(record.get("node")): record.node.queue_free()

func _material(color: Color, transparent: bool = false) -> StandardMaterial3D:
	var material := StandardMaterial3D.new()
	material.albedo_color = color
	material.emission_enabled = true
	material.emission = color
	material.emission_energy_multiplier = 0.45
	if transparent: material.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	return material

func _solid(top: Vector3, size_value: Vector3, kind: String, life: float) -> bool:
	_make_room()
	var body := StaticBody3D.new()
	body.name = "Ability_" + kind
	body.position = top - Vector3.UP * size_value.y * 0.5
	body.collision_layer = 1
	body.collision_mask = 0
	_next_object += 1
	body.set_meta("platform_id", 2000000 + _next_object)
	var collider := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = size_value
	collider.shape = shape
	body.add_child(collider)
	var visual := MeshInstance3D.new()
	var mesh := BoxMesh.new()
	mesh.size = size_value
	visual.mesh = mesh
	visual.material_override = _material(Color("b6dffb") if kind in ["bridge","wall"] else Color("d8b8f5"))
	body.add_child(visual)
	_parent().add_child(body)
	_objects.append({"node":body,"life":life,"kind":kind,"base":body.global_position,"top":top.y,"size":size_value,"age":0.0})
	return true

func _field(kind: String, origin: Vector3, radius: float, payload: Dictionary) -> bool:
	_make_room()
	var node := MeshInstance3D.new()
	var mesh := CylinderMesh.new()
	mesh.top_radius = radius
	mesh.bottom_radius = radius
	mesh.height = 0.035
	mesh.radial_segments = 32
	node.mesh = mesh
	node.material_override = _material(Color(0.55,0.75,1.0,0.17), true)
	_parent().add_child(node)
	node.global_position = origin + Vector3.UP * 0.09
	var record: Dictionary = {"node":node,"life":6.0,"kind":"field","origin":origin,"radius":radius,"effect":kind,"payload":payload,"next":0.0,"triggered":false}
	_objects.append(record)
	_fields.append(record)
	return true

func _pulse(origin: Vector3, color: Color, size_value: float) -> void:
	_make_room()
	var node := MeshInstance3D.new()
	var mesh := TorusMesh.new()
	mesh.inner_radius = size_value
	mesh.outer_radius = size_value + 0.1
	mesh.rings = 20
	mesh.ring_segments = 6
	node.mesh = mesh
	node.material_override = _material(color)
	_parent().add_child(node)
	node.global_position = origin + Vector3.UP * 0.14
	_objects.append({"node":node,"life":0.8,"kind":"pulse","age":0.0})

func _tick_objects(dt: float) -> void:
	for record in _objects.duplicate():
		if not _objects.has(record): continue
		if not is_instance_valid(record.get("node")):
			_objects.erase(record)
			_fields.erase(record)
			continue
		record.life = float(record.life) - dt
		if float(record.life) <= 0:
			_dispose(record)
			_objects.erase(record)
			_fields.erase(record)
			continue
		var kind: String = str(record.kind)
		if kind == "pulse": record.node.scale += Vector3.ONE * dt * 2.0
		elif kind == "lift":
			record.age = float(record.age) + dt
			var before_top: float = float(record.top)
			var rise: float = minf(7.0, float(record.age) * 2.2)
			record.node.global_position.y = record.base.y + rise
			record.top = float(record.base.y) + float(record.size.y) * 0.5 + rise
			var flat: Vector2 = Vector2(player.global_position.x - record.node.global_position.x, player.global_position.z - record.node.global_position.z)
			if flat.length() < 1.5 and absf(player.global_position.y - before_top) < 0.35 and player.velocity.y <= 1:
				player.global_position.y = float(record.top) + 0.03
		elif kind == "bounce":
			var flat: Vector2 = Vector2(player.global_position.x - record.node.global_position.x, player.global_position.z - record.node.global_position.z)
			if flat.length() < 1.5 and absf(player.global_position.y - float(record.top)) < 0.18 and player.velocity.y <= 0.2:
				player.velocity.y = 14
				player.set("coyote", 0.0)

func _tick_fields(dt: float) -> void:
	for field in _fields.duplicate():
		if not is_instance_valid(field.get("node")) or field.node.is_queued_for_deletion():
			_fields.erase(field)
			continue
		field.next = float(field.next) - dt
		var effect: String = str(field.effect)
		var origin: Vector3 = field.origin
		var near_player: bool = player.global_position.distance_to(origin) < float(field.radius)
		if effect == "wind_field" and near_player:
			wind_velocity += (field.payload.get("direction", Vector3.BACK) as Vector3) * 5.0 + Vector3.UP * 2.5
		if float(field.next) > 0: continue
		field.next = 0.7
		match effect:
			"recipe":
				if near_player:
					_effect(str(field.payload.primary), origin, _facing())
					_effect(str(field.payload.secondary), origin, _facing())
			"repel","pull","shock","chain_lightning","launch_enemies": _affect_enemies(effect, origin)
			"slow_enemies":
				if near_player: _slow_remaining = 1.0
			"shield":
				if near_player and not bool(field.triggered) and not bool(player.get("shield")):
					player.set("shield", true)
					field.triggered = true
			"heal":
				if near_player and int(player.get("health")) < 3 and not bool(field.triggered):
					player.set("health", mini(3, int(player.get("health")) + 1))
					field.triggered = true
			"anchor":
				if near_player: _record_anchor()
			"giant":
				if near_player and not bool(field.triggered) and _apply_size(1.4):
					_size_remaining = 7
					attack_range_bonus = 2
					field.triggered = true
			"blink":
				if near_player and not bool(field.triggered):
					var target: Dictionary = _powers().call("space_target")
					if not target.is_empty():
						field.triggered = true
						_move_player(target.position, int(target.platform_id))
			"rewind":
				if player.global_position.distance_to(origin) > 6 and not bool(field.triggered) and _safe_feet(origin + Vector3.UP * 0.1):
					field.triggered = true
					_move_player(origin + Vector3.UP * 0.1, -1)
			"bean_convert": _convert_beans(origin)

func _visible_enemy(enemy: Dictionary, origin: Vector3, radius: float) -> bool:
	if not bool(enemy.get("available", false)) or not is_instance_valid(enemy.get("node")): return false
	var target: Vector3 = enemy.node.global_position + Vector3.UP * 0.6
	var eye: Vector3 = origin + Vector3.UP * 0.7
	if eye.distance_to(target) > radius: return false
	var ray := PhysicsRayQueryParameters3D.create(eye, target, 1, [player.get_rid()])
	var hit: Dictionary = player.get_world_3d().direct_space_state.intersect_ray(ray)
	return hit.is_empty() or hit.get("collider") == enemy.get("body")

func _affect_enemies(effect: String, origin: Vector3) -> void:
	var records: Dictionary = host.get("records")
	var hit_count: int = 0
	for enemy in records.get("monsters", []):
		if not _visible_enemy(enemy, origin, 8.0): continue
		hit_count += 1
		var node: Node3D = enemy.node
		var key: int = node.get_instance_id()
		if effect in ["repel","pull","launch_enemies"]:
			var direction: Vector3 = node.global_position - origin
			direction.y = 0
			if direction.length_squared() < 0.01: direction = Vector3.BACK
			var velocity: Vector3 = direction.normalized() * (7.0 if effect == "repel" else -5.0)
			if effect == "launch_enemies": velocity = Vector3.UP * 8.0
			_enemy_states[key] = {"enemy":enemy,"life":1.0,"velocity":velocity,"ground":float(enemy.data.get("y", node.position.y)),"kind":effect}
		else:
			if host.has_method("_damage_enemy"): host.call("_damage_enemy", enemy, 4 if effect == "shock" else 3)
			elif host.has_method("_defeat"): host.call("_defeat", enemy)
			_pulse(node.global_position, Color("9de9ff"), 0.7)
			if effect == "chain_lightning" and hit_count >= 3: break

func enemy_motion(enemy: Dictionary, dt: float) -> bool:
	if not active() or not is_instance_valid(enemy.get("node")): return false
	var key: int = enemy.node.get_instance_id()
	if not _enemy_states.has(key): return false
	var state: Dictionary = _enemy_states[key]
	var before: Vector3 = enemy.node.global_position
	var desired: Vector3 = before + (state.velocity as Vector3) * dt
	if str(state.kind) == "launch_enemies":
		state.velocity = (state.velocity as Vector3) - Vector3.UP * 18.0 * dt
		desired.y = maxf(float(state.ground), desired.y)
	var ignored: Array[RID] = [player.get_rid()]
	if is_instance_valid(enemy.get("body")): ignored.append(enemy.body.get_rid())
	var ray := PhysicsRayQueryParameters3D.create(before + Vector3.UP * 0.7, desired + Vector3.UP * 0.7, 1, ignored)
	if player.get_world_3d().direct_space_state.intersect_ray(ray).is_empty(): enemy.node.global_position = desired
	return true

func _convert_beans(origin: Vector3) -> void:
	var records: Dictionary = host.get("records")
	var world: Node = host.get("world")
	if world == null or not world.has_method("_bean"): return
	for bean in (records.get("beans", []) as Array).duplicate():
		var data: Dictionary = bean.data
		var bad: bool = int(data.get("value", 1)) < 0 or str(data.get("effect", "")) in ["zero","multiply-zero"] or data.get("multiplier", 1) == 0
		if not bad or not bool(bean.get("available", false)) or bean.node.global_position.distance_to(origin) > 8: continue
		var changed: Dictionary = data.duplicate(true)
		changed.value = 5
		changed.effect = "normal"
		changed.multiplier = 1
		world.call("_bean", changed)
		bean.node.queue_free()
		(records.beans as Array).erase(bean)

func _seed_beans(origin: Vector3, facing: Vector3) -> bool:
	var world: Node = host.get("world")
	var records: Dictionary = host.get("records")
	if world == null or not world.has_method("_bean"): return false
	var side: Vector3 = facing.cross(Vector3.UP)
	for i in 4:
		_make_room()
		_next_object += 1
		var point: Vector3 = origin + facing * 2.0 + side * (float(i) - 1.5) * 0.9 + Vector3.UP * 0.7
		world.call("_bean", {"id":"ability-bean-%d" % _next_object,"x":point.x,"y":point.y,"z":point.z,"value":5,"radius":0.55})
		var bean: Dictionary = records.beans.back()
		_objects.append({"node":bean.node,"bean":bean,"life":18.0,"kind":"bean"})
	return true

func caption() -> String:
	if not active(): return ""
	var states: PackedStringArray = []
	if hover_remaining > 0: states.append("悬停")
	if slowfall_remaining > 0: states.append("羽落")
	if _slow_remaining > 0: states.append("迟缓领域")
	if _magnet_remaining > 0: states.append("正分磁吸")
	if _size_remaining > 0: states.append("迷你" if _visual != null and _visual.scale.x < 1 else "巨人")
	if not _objects.is_empty(): states.append("造物 %d/%d" % [_objects.size(),MAX_OBJECTS])
	return " · ".join(states)

func _notice(message: String) -> void:
	if host != null and host.has_method("toast"): host.call("toast", message)
