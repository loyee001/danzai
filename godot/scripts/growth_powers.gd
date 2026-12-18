extends RefCounted
## Extra, free abilities used only in the growing-key campaign.

const COMMANDS: Array[String] = ["boost", "super_jump", "glide", "dash", "freeze", "antigravity", "magnet", "barrier", "space", "bounce", "shockwave"]
const Advanced = preload("res://scripts/growth_advanced_powers.gd")
var advanced = Advanced.new()
var player: CharacterBody3D
var host: Node
var freeze_remaining: float = 0.0
var magnet_active: bool = false
var boost_active: bool = false
var glide_active: bool = false
var bounce_active: bool = false
var dash_remaining: float = 0.0
var antigravity_remaining: float = 0.0
var freeze_uses: int = 1
var antigravity_uses: int = 2
var barrier_uses: int = 1
var space_uses: int = 3
var shockwave_uses: int = 3
var dash_used: bool = false
var _antigravity_ceiling: float = 0.0
var _antigravity_speed := 4.5
var _pulse: float = 0.0
var _clock: float = 0.0
var _ring: MeshInstance3D
var _effects: Array[Dictionary] = []
var _was_active: bool = false

func setup(owner_player: CharacterBody3D, owner_game: Node) -> void:
	player = owner_player
	host = owner_game
	advanced.setup(player, host, self)
	if not is_instance_valid(_ring):
		_ring = _make_ring(Color("ae83ff"), 0.68)
		_ring.name = "GrowthAbilityGlow"
		_ring.position.y = 0.13
		player.add_child(_ring)
		_ring.visible = false

func active() -> bool:
	return host != null and host.has_method("growth_allows") and bool(host.get("growth_active"))

func reset_stage() -> void:
	advanced.reset_stage()
	clear_motion()
	freeze_remaining = 0.0
	magnet_active = false
	boost_active = false
	glide_active = false
	bounce_active = false
	freeze_uses = 1
	antigravity_uses = 2
	barrier_uses = 1
	space_uses = 3
	shockwave_uses = 3
	_pulse = 0.0
	for effect in _effects:
		if is_instance_valid(effect.node): effect.node.queue_free()
	_effects.clear()
	if is_instance_valid(_ring): _ring.visible = false
	_was_active = active()

func clear_motion() -> void:
	advanced.clear_motion()
	dash_remaining = 0.0
	antigravity_remaining = 0.0
	dash_used = false

func tick(dt: float) -> void:
	if not active():
		if _was_active: reset_stage()
		return
	_was_active = true
	advanced.tick(dt)
	_clock += dt
	_pulse = maxf(0.0, _pulse - dt)
	freeze_remaining = maxf(0.0, freeze_remaining - dt)
	dash_remaining = maxf(0.0, dash_remaining - dt)
	antigravity_remaining = maxf(0.0, antigravity_remaining - dt)
	if player.is_on_floor() and dash_remaining <= 0.0: dash_used = false
	if is_instance_valid(_ring):
		_ring.visible = boost_active or glide_active or magnet_active or bounce_active or freeze_remaining > 0.0 or antigravity_remaining > 0.0 or _pulse > 0.0
		_ring.rotation.y += dt * 2.6
		var radius: float = 1.0 + sin(_clock * 7.0) * 0.08 + _pulse * 0.5
		_ring.scale = Vector3(radius, 1.0, radius)
	for effect in _effects.duplicate():
		effect.life -= dt
		if not is_instance_valid(effect.node) or effect.life <= 0:
			if is_instance_valid(effect.node): effect.node.queue_free()
			_effects.erase(effect)
		else:
			effect.node.scale += Vector3.ONE * dt * 2.8

func try_action(command: String) -> bool:
	if advanced.handles(command): return advanced.try_action(command)
	if not active() or not command in COMMANDS: return false
	if not bool(host.call("growth_allows", command)): return false
	match command:
		"boost":
			boost_active = not boost_active
			_notice("加速开启 · T 再按关闭" if boost_active else "加速已关闭")
		"super_jump":
			if not player.is_on_floor(): return _unavailable("超级跳要先落稳")
			player.velocity.y = 16.0
			player.set("jump_buffer", 0.0)
			player.set("coyote", 0.0)
			_notice("超级跳！")
		"glide":
			glide_active = not glide_active
			_notice("滑翔开启 · 下落时缓降" if glide_active else "滑翔已关闭")
		"dash":
			if dash_used or dash_remaining > 0: return _unavailable("落地后可以再次短冲")
			dash_remaining = 0.25
			dash_used = true
			_notice("短冲！")
		"freeze":
			if freeze_uses <= 0 or freeze_remaining > 0: return _unavailable("本关冻结机会已用完")
			freeze_uses -= 1
			freeze_remaining = 6.0
			_notice("机关冻结 6 秒 · 你仍能移动")
		"antigravity":
			if antigravity_uses <= 0 or antigravity_remaining > 0: return _unavailable("本关反重力机会不足")
			antigravity_uses -= 1
			antigravity_remaining = 3.0
			var feet := player.global_position.y
			var course: Dictionary = host.get("level")
			# Only the ladder's launch has extra clearance. A second K on
			# the upper deck and all other courses retain the usual 8m lift.
			var rise := clampf(float(course.get("antigravityLandingY", feet)) + 1.0 - feet, 8.0, 10.0)
			_antigravity_ceiling = feet + rise
			_antigravity_speed = rise * (4.5 / 8.0)
			_notice("反重力升空 · 3 秒后恢复")
		"magnet":
			magnet_active = not magnet_active
			_notice("磁力开启 · 只吸附近正分豆" if magnet_active else "磁力已关闭")
		"barrier":
			if barrier_uses <= 0 or bool(player.get("shield")): return _unavailable("本关护盾已使用或已装备")
			barrier_uses -= 1
			player.set("shield", true)
			_notice("护盾装备 · 挡一次伤害后消失")
		"space":
			if space_uses <= 0: return _unavailable("本关超级空间机会已用完")
			var target: Dictionary = space_target()
			if target.is_empty(): return _unavailable("面朝 18 米内安全平台，再锁定超级空间")
			var origin: Vector3 = player.global_position
			space_uses -= 1
			if host.has_method("growth_teleport"):
				host.call("growth_teleport", target.position, target.platform_id)
			else:
				player.call("teleport", target.position)
				player.set("ground_id", target.platform_id)
			_pulse_ring(origin, Color("bd91ff"))
			_pulse_ring(player.global_position, Color("bd91ff"))
			_notice("超级空间 · 锁定并抵达！剩余 %d 次" % space_uses)
		"bounce":
			bounce_active = not bounce_active
			_notice("弹力开启 · 每次落地自动弹起" if bounce_active else "弹力已关闭")
		"shockwave":
			if shockwave_uses <= 0: return _unavailable("本关震荡波机会已用完")
			var hit: int = shockwave()
			if hit == 0:
				for enemy in (host.get("records") as Dictionary).get("monsters", []):
					if bool(enemy.get("available", false)): return _unavailable("5 米内没有无遮挡敌人")
			shockwave_uses -= 1
			_pulse_ring(player.global_position, Color("90edff"))
			_notice("震荡波击退 %d 个敌人 · 剩余 %d 次" % [hit, shockwave_uses] if hit > 0 else "震荡波练习 · 敌人已经清空，剩余 %d 次" % shockwave_uses)
	_pulse = 0.7
	return true

func speed_multiplier() -> float:
	return 1.6 if active() and boost_active else 1.0

func vertical_velocity(current: float, dt: float) -> float:
	if not active(): return current - 25.0 * dt
	if advanced.hover_remaining > 0: return maxf(0.0, current - 25.0 * dt) if current > 0 else 0.0
	if advanced.slowfall_remaining > 0 and current <= 0: return maxf(-2.0, current - 4.0 * dt)
	if antigravity_remaining > 0.0:
		return minf(_antigravity_speed, maxf(0.0, _antigravity_ceiling - player.global_position.y) / maxf(dt, 0.0001))
	var gravity: float = 5.0 if glide_active and current <= 0.0 else 25.0
	var result: float = current - gravity * dt
	return maxf(result, -3.0) if glide_active and result < 0.0 else result

func space_target() -> Dictionary:
	if not active() or not player.is_inside_tree(): return {}
	var origin: Vector3 = player.global_position
	var facing: Vector3 = player.get("facing") as Vector3
	facing.y = 0
	facing = facing.normalized()
	var level: Dictionary = host.get("level") as Dictionary
	var best: Dictionary = {}
	var best_score: float = INF
	for platform in level.get("platforms", []):
		if int(platform.get("id", -1)) == int(player.get("ground_id")): continue
		if str(platform.get("type", "plain")) in ["collapse", "moving", "lava"]: continue
		if float(platform.get("w", 0)) < 1.25 or float(platform.get("d", 0)) < 1.25: continue
		var target := Vector3(float(platform.x), float(platform.y) + 0.09, float(platform.z))
		var offset: Vector3 = target - origin
		var flat := Vector3(offset.x, 0.0, offset.z)
		var distance: float = offset.length()
		if distance > 18.0 or distance < 1.2 or flat.length() < 0.1 or flat.normalized().dot(facing) < 0.45: continue
		if not _safe_feet(target): continue
		var score: float = distance * (2.0 - flat.normalized().dot(facing))
		if score < best_score:
			best_score = score
			best = {"position":target, "platform_id":int(platform.id)}
	return best

func _safe_feet(feet: Vector3) -> bool:
	var capsule := CapsuleShape3D.new()
	capsule.radius = 0.46
	capsule.height = 1.35
	var query := PhysicsShapeQueryParameters3D.new()
	query.shape = capsule
	query.transform = Transform3D(Basis.IDENTITY, feet + Vector3.UP * 0.68)
	query.collision_mask = 1
	query.exclude = [player.get_rid()]
	query.margin = 0.015
	return player.get_world_3d().direct_space_state.intersect_shape(query, 1).is_empty()

func shockwave() -> int:
	var count: int = 0
	var records: Dictionary = host.get("records") as Dictionary
	var origin: Vector3 = player.global_position + Vector3.UP * 0.7
	for enemy in records.get("monsters", []):
		if not bool(enemy.get("available", false)) or not is_instance_valid(enemy.get("node")): continue
		var target: Vector3 = enemy.node.global_position + Vector3.UP * 0.7
		if origin.distance_to(target) > 5.0: continue
		var ray := PhysicsRayQueryParameters3D.create(origin, target, 1, [player.get_rid()])
		var collision: Dictionary = player.get_world_3d().direct_space_state.intersect_ray(ray)
		if not collision.is_empty() and collision.collider != enemy.get("body"): continue
		if host.has_method("_defeat"):
			host.call("_defeat", enemy)
			count += 1
	return count

func caption() -> String:
	if not active(): return ""
	var states: PackedStringArray = []
	if boost_active: states.append("加速")
	if glide_active: states.append("滑翔")
	if bounce_active: states.append("弹力")
	if magnet_active: states.append("磁力")
	if freeze_remaining > 0: states.append("冻结 %.1f秒" % freeze_remaining)
	if antigravity_remaining > 0: states.append("反重力 %.1f秒" % antigravity_remaining)
	var extra: String = advanced.caption()
	if not extra.is_empty(): states.append(extra)
	return " · ".join(states)

func handles(command: String) -> bool:
	return command in COMMANDS or advanced.handles(command)

func _notice(message: String) -> void:
	if host != null and host.has_method("toast"): host.call("toast", message)

func _unavailable(message: String) -> bool:
	_notice(message)
	return false

func _make_ring(color: Color, radius: float) -> MeshInstance3D:
	var mesh := TorusMesh.new()
	mesh.inner_radius = radius
	mesh.outer_radius = radius + 0.1
	mesh.rings = 24
	mesh.ring_segments = 8
	var material := StandardMaterial3D.new()
	material.albedo_color = color
	material.emission_enabled = true
	material.emission = color
	material.emission_energy_multiplier = 2.2
	material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	var ring := MeshInstance3D.new()
	ring.mesh = mesh
	ring.material_override = material
	return ring

func _pulse_ring(where: Vector3, color: Color) -> void:
	var parent: Node = host.get("world") as Node
	if parent == null: parent = host
	var ring := _make_ring(color, 0.65)
	parent.add_child(ring)
	ring.global_position = where + Vector3.UP * 0.12
	_effects.append({"node":ring,"life":0.6})
