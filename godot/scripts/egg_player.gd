class_name EggPlayer
extends CharacterBody3D
## Native Godot character controller. Position is the egg's feet, not its centre.

const WALK_SPEED: float = 7.5
const JUMP_SPEED: float = 10.5
const GRAVITY: float = 25.0
const CRATE_HEIGHT: float = 1.25
const BODY_RADIUS: float = 0.43
const AVATAR_COLORS: Array[String] = ["#ffe19a", "#ffd1dc", "#b5e6ff", "#b7e881", "#ffda61", "#c0ece2", "#f5c99e", "#fff0bf"]
const ACCENT_COLORS: Array[String] = ["#c4a1f3", "#f18fba", "#5a92d1", "#45ab71", "#66523d", "#65b8b0", "#5a7cac", "#ee6d78"]

var host: Node
var facing: Vector3 = Vector3(0.0, 0.0, 1.0)
var ground_id: int = -1
var health: int = 3
var shield: bool = false
var avatar_index: int = 0
var invulnerable: float = 0.0
var roll_remaining: float = 0.0
var roll_cooldown: float = 0.0
var dive_remaining: float = 0.0
var dive_cooldown: float = 0.0
var jetpack_remaining: float = 0.0
var grapple_active: bool = false
var fish_swing: float = 0.0
var jump_buffer: float = 0.0
var coyote: float = 0.0

var _jetpack_ceiling: float = 0.0
var _last_floor_y: float = 0.0
var _grapple_position: Vector3 = Vector3.ZERO
var _grapple_platform: int = -1
var _grapple_remaining: float = 0.0
var _air_dived: bool = false
var _pending_jump_ground: int = -1
var _visual: Node3D
var _costume: Node3D
var _egg: MeshInstance3D
var _left_foot: Node3D
var _right_foot: Node3D
var _left_hand: Node3D
var _right_hand: Node3D
var _shield_mesh: MeshInstance3D
var _jet_flame: MeshInstance3D
var _fish_mesh: MeshInstance3D
var _rope: MeshInstance3D
var _animation_time: float = 0.0
var _ready_once: bool = false


func setup(owner_game: Node) -> void:
	host = owner_game
	_ensure_nodes()


func _ready() -> void:
	_ensure_nodes()


func _ensure_nodes() -> void:
	if _ready_once:
		return
	_ready_once = true
	name = "EggPlayer"
	collision_layer = 2
	collision_mask = 1
	floor_snap_length = 0.2
	floor_max_angle = deg_to_rad(48.0)
	safe_margin = 0.005
	var shape: CapsuleShape3D = CapsuleShape3D.new()
	shape.radius = BODY_RADIUS
	shape.height = 1.3
	var collider: CollisionShape3D = CollisionShape3D.new()
	collider.shape = shape
	collider.position.y = 0.65
	add_child(collider)
	_visual = Node3D.new()
	_visual.name = "EggAppearance"
	add_child(_visual)
	_egg = _ellipsoid(_visual, Vector3(0, 0.72, 0), Vector3(0.58, 0.68, 0.51), Color(AVATAR_COLORS[0]))
	# Eyes, glints, cheeks and a small smile all face the travel direction (+Z).
	for side: float in [-1.0, 1.0]:
		_ellipsoid(_visual, Vector3(side * 0.18, 0.84, 0.455), Vector3(0.06, 0.1, 0.04), Color("#343647"))
		_ellipsoid(_visual, Vector3(side * 0.18 - 0.015, 0.875, 0.485), Vector3(0.018, 0.025, 0.012), Color.WHITE)
		_ellipsoid(_visual, Vector3(side * 0.31, 0.66, 0.415), Vector3(0.09, 0.045, 0.025), Color("#ffa6a8"))
	_ellipsoid(_visual, Vector3(0, 0.65, 0.495), Vector3(0.045, 0.022, 0.018), Color("#765858"))
	_left_foot = _ellipsoid(_visual, Vector3(-0.23, 0.08, 0.04), Vector3(0.19, 0.1, 0.26), Color("#b69bdc"))
	_right_foot = _ellipsoid(_visual, Vector3(0.23, 0.08, 0.04), Vector3(0.19, 0.1, 0.26), Color("#b69bdc"))
	_left_hand = _ellipsoid(_visual, Vector3(-0.58, 0.58, 0.02), Vector3(0.14, 0.23, 0.15), Color("#fff1c2"))
	_right_hand = _ellipsoid(_visual, Vector3(0.58, 0.58, 0.02), Vector3(0.14, 0.23, 0.15), Color("#fff1c2"))
	_costume = Node3D.new()
	_visual.add_child(_costume)
	_shield_mesh = _ellipsoid(self, Vector3(0, 0.72, 0), Vector3(0.9, 0.98, 0.85), Color(0.3, 0.8, 1.0, 0.22))
	var shield_material: StandardMaterial3D = _shield_mesh.material_override as StandardMaterial3D
	shield_material.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	shield_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	shield_material.cull_mode = BaseMaterial3D.CULL_DISABLED
	_shield_mesh.visible = false
	_jet_flame = _ellipsoid(_visual, Vector3(0, 0.2, -0.44), Vector3(0.15, 0.38, 0.15), Color("#67e5ff"))
	_jet_flame.visible = false
	_fish_mesh = _ellipsoid(_right_hand, Vector3(0, 0.12, 0.35), Vector3(0.12, 0.11, 0.5), Color("#81c8d7"))
	_fish_mesh.visible = false
	_rope = MeshInstance3D.new()
	_rope.name = "LockedGrappleLine"
	var rope_mesh: CylinderMesh = CylinderMesh.new()
	rope_mesh.top_radius = 0.025
	rope_mesh.bottom_radius = 0.025
	rope_mesh.height = 1.0
	rope_mesh.radial_segments = 5
	_rope.mesh = rope_mesh
	_rope.material_override = _material(Color("#ffe49a"))
	_rope.visible = false
	add_child(_rope)
	set_avatar(avatar_index)


func _unhandled_key_input(event: InputEvent) -> void:
	if not event is InputEventKey:
		return
	var key_event: InputEventKey = event as InputEventKey
	if not key_event.pressed or key_event.echo or _is_paused():
		return
	var command: String = ""
	match key_event.physical_keycode:
		KEY_SPACE: command = "jump"
		KEY_SHIFT: command = "roll"
		KEY_E: command = "dive"
		KEY_Z: command = "jetpack"
		KEY_X: command = "crate"
		KEY_C: command = "grapple"
		KEY_G: command = "fish"
	if not command.is_empty():
		action(command)
		get_viewport().set_input_as_handled()


func action(command: String) -> bool:
	if _is_paused() or health <= 0:
		return false
	match command:
		"jump":
			jump_buffer = 0.13
			_pending_jump_ground = ground_id if is_on_floor() else -1
			return true
		"roll":
			if roll_cooldown > 0.0 or grapple_active:
				return false
			roll_remaining = 0.85
			roll_cooldown = 2.8
			return true
		"dive":
			if dive_cooldown > 0.0 or grapple_active or (_air_dived and not is_on_floor()):
				return false
			dive_remaining = 0.3
			dive_cooldown = 1.35
			if not is_on_floor():
				_air_dived = true
				velocity.y = maxf(velocity.y, 2.6)
			return true
		"jetpack", "crate", "grapple", "fish":
			return _use_gadget(command)
	return false


func _use_gadget(kind: String) -> bool:
	if host == null:
		return false
	if kind == "grapple" and grapple_active:
		_cancel_flight()
		return true
	var inventory: Dictionary = host.get("inventory") as Dictionary
	if int(inventory.get(kind, 0)) <= 0:
		_notice("先走近地图上的道具拾取")
		return false
	match kind:
		"jetpack":
			if jetpack_remaining > 0.0 or grapple_active:
				return false
			if not bool(host.call("consume_item", kind)):
				return false
			jetpack_remaining = 5.0
			_jetpack_ceiling = _last_floor_y + 12.0
			roll_remaining = 0.0
			dive_remaining = 0.0
		"crate":
			var airborne: bool = not is_on_floor() or jetpack_remaining > 0.0 or grapple_active
			var bottom: Vector3 = global_position + facing * 2.3
			if airborne:
				bottom = global_position - Vector3.UP * CRATE_HEIGHT
			if not bool(host.call("add_crate", bottom)):
				_notice("这里放不下垫脚箱，换一个落脚位置")
				return false
			if not bool(host.call("consume_item", kind)):
				return false
			if airborne:
				_cancel_flight()
				global_position.y = bottom.y + CRATE_HEIGHT + 0.025
				_last_floor_y = bottom.y + CRATE_HEIGHT
				velocity = Vector3.ZERO
				coyote = 0.12
				jump_buffer = 0.0
		"grapple":
			var target: Dictionary = host.call("grapple_target", global_position, facing, 30.0) as Dictionary
			if target.is_empty() or not target.has("position"):
				_notice("面朝 30 米内的抓点，再使用钩爪")
				return false
			if not bool(host.call("consume_item", kind)):
				return false
			_grapple_position = target["position"] as Vector3
			_grapple_platform = int(target.get("platform_id", -1))
			_grapple_remaining = 3.0
			grapple_active = true
			jetpack_remaining = 0.0
			roll_remaining = 0.0
			dive_remaining = 0.0
			jump_buffer = 0.0
			coyote = 0.0
		"fish":
			if not bool(host.call("fish_attack", global_position, facing)):
				return false
			if not bool(host.call("consume_item", kind)):
				return false
			fish_swing = 0.42
	return true


func _physics_process(delta: float) -> void:
	if _is_paused():
		return
	roll_cooldown = maxf(0.0, roll_cooldown - delta)
	dive_cooldown = maxf(0.0, dive_cooldown - delta)
	roll_remaining = maxf(0.0, roll_remaining - delta)
	dive_remaining = maxf(0.0, dive_remaining - delta)
	jetpack_remaining = maxf(0.0, jetpack_remaining - delta)
	fish_swing = maxf(0.0, fish_swing - delta)
	invulnerable = maxf(0.0, invulnerable - delta)
	jump_buffer = maxf(0.0, jump_buffer - delta)
	var before: Vector3 = global_position
	var previous_ground: int = ground_id
	if is_on_floor():
		coyote = 0.11
		_air_dived = false
		_last_floor_y = global_position.y
	else:
		coyote = maxf(0.0, coyote - delta)
	var movement: Vector2 = _movement()
	if movement.length_squared() > 0.001:
		facing = Vector3(movement.x, 0.0, movement.y).normalized()
	var surface: Dictionary = {}
	if host != null and ground_id >= 0:
		surface = host.call("get_surface", ground_id) as Dictionary
	var surface_type: String = str(surface.get("type", "plain"))
	var speed: float = WALK_SPEED
	if str(host.get("mode")) == "arena" and is_on_floor() and surface_type in ["plain", "checkpoint"]:
		if int(host.get("weather")) == 1: speed *= 0.92
		elif int(host.get("weather")) == 2: speed *= 0.82
	if roll_remaining > 0.0 or dive_remaining > 0.0:
		speed = 14.0
	var desired: Vector3 = Vector3(movement.x, 0.0, movement.y) * speed
	if str(host.get("mode")) == "arena" and int(host.get("weather")) == 4 and is_on_floor() and surface_type == "plain":
		desired.x += sin(float(host.get("scene_time")) * 0.6) * 1.8
	if roll_remaining > 0.0 or dive_remaining > 0.0:
		desired = facing * speed
	var acceleration: float = 60.0 if is_on_floor() else 30.0
	if surface_type == "ice":
		acceleration = 5.0
	if surface_type == "conveyor" and is_on_floor():
		if str(surface.get("axis", "z")) == "x":
			desired.x += float(surface.get("dir", 1)) * 3.4
		else:
			desired.z += float(surface.get("dir", 1)) * 3.4
	if surface_type == "wind":
		desired.x += float(surface.get("dir", 1)) * 2.9
	if surface_type == "boost" and movement.length_squared() > 0.001:
		desired += facing * 5.0
	velocity.x = move_toward(velocity.x, desired.x, acceleration * delta)
	velocity.z = move_toward(velocity.z, desired.z, acceleration * delta)
	var notifying_jump: bool = false
	var jump_ground: int = -1
	if grapple_active:
		_grapple_remaining -= delta
		var gap: Vector3 = _grapple_position - global_position
		if gap.length() < 0.12 or _grapple_remaining <= 0.0:
			if gap.length() < 0.12:
				global_position = _grapple_position + Vector3.UP * 0.025
				ground_id = _grapple_platform
			_cancel_flight()
			velocity = Vector3.ZERO
		else:
			velocity = gap.normalized() * minf(18.0, gap.length() / maxf(delta, 0.001))
	else:
		velocity.y -= GRAVITY * delta
		if jetpack_remaining > 0.0:
			velocity.y = 6.5 if global_position.y < _jetpack_ceiling else minf(velocity.y, 0.0)
		if jump_buffer > 0.0 and coyote > 0.0:
			velocity.y = JUMP_SPEED
			jump_buffer = 0.0
			coyote = 0.0
			notifying_jump = is_on_floor() and _pending_jump_ground == previous_ground and previous_ground >= 0
			jump_ground = previous_ground
			_pending_jump_ground = -1
		if surface_type == "bounce" and is_on_floor() and velocity.y <= 0.0:
			velocity.y = 14.8
			coyote = 0.0
	move_and_slide()
	_update_ground()
	if notifying_jump and velocity.y > 0.0 and global_position.y > before.y + 0.005 and host != null:
		host.call("on_jump_started", jump_ground)
	_update_visuals(delta)


func _update_ground() -> void:
	ground_id = -1
	if not is_on_floor():
		return
	for index: int in range(get_slide_collision_count()):
		var contact: KinematicCollision3D = get_slide_collision(index)
		if contact.get_normal().y < 0.65:
			continue
		var body: Object = contact.get_collider()
		if body != null and body.has_meta("platform_id"):
			ground_id = int(body.get_meta("platform_id"))
			return


func _movement() -> Vector2:
	var result: Vector2 = Vector2.ZERO
	if Input.is_physical_key_pressed(KEY_D) or Input.is_physical_key_pressed(KEY_RIGHT):
		result.x += 1.0
	if Input.is_physical_key_pressed(KEY_A) or Input.is_physical_key_pressed(KEY_LEFT):
		result.x -= 1.0
	if Input.is_physical_key_pressed(KEY_W) or Input.is_physical_key_pressed(KEY_UP):
		result.y += 1.0
	if Input.is_physical_key_pressed(KEY_S) or Input.is_physical_key_pressed(KEY_DOWN):
		result.y -= 1.0
	if host != null:
		if host.has_method("screen_move"):
			result = host.call("screen_move", result) as Vector2
		var virtual: Variant = host.get("virtual_move")
		if virtual is Vector2:
			result += virtual as Vector2
	return result.limit_length(1.0)


func _is_paused() -> bool:
	return host == null or bool(host.get("paused"))


func _notice(message: String) -> void:
	if host != null:
		host.call("toast", message)


func _cancel_flight() -> void:
	jetpack_remaining = 0.0
	grapple_active = false
	_grapple_remaining = 0.0
	roll_remaining = 0.0
	dive_remaining = 0.0
	_rope.visible = false


func teleport(feet: Vector3) -> void:
	_ensure_nodes()
	global_position = feet + Vector3.UP * 0.025
	_last_floor_y = feet.y
	velocity = Vector3.ZERO
	_cancel_flight()
	roll_cooldown = 0.0
	dive_cooldown = 0.0
	ground_id = -1
	jump_buffer = 0.0
	_pending_jump_ground = -1
	coyote = 0.0
	_air_dived = false
	fish_swing = 0.0
	invulnerable = 1.0
	reset_physics_interpolation()


func _update_visuals(delta: float) -> void:
	_animation_time += delta
	var horizontal_speed: float = Vector2(velocity.x, velocity.z).length()
	var walking: float = clampf(horizontal_speed / WALK_SPEED, 0.0, 1.0)
	_visual.rotation.y = lerp_angle(_visual.rotation.y, atan2(facing.x, facing.z), 12.0 * delta)
	_visual.position.y = sin(_animation_time * 15.0) * 0.035 * walking if is_on_floor() else 0.0
	_visual.rotation.x = _visual.rotation.x + delta * 17.0 if roll_remaining > 0.0 else lerp_angle(_visual.rotation.x, 0.7 if dive_remaining > 0.0 else 0.0, 12.0 * delta)
	_left_foot.rotation.x = sin(_animation_time * 15.0) * walking * 0.5
	_right_foot.rotation.x = -_left_foot.rotation.x
	_left_hand.rotation.x = -_left_foot.rotation.x * 0.5
	_right_hand.rotation.x = sin(fish_swing * 35.0) * 1.4 if fish_swing > 0.0 else _left_foot.rotation.x * 0.5
	_shield_mesh.visible = shield
	_shield_mesh.rotation.y += delta * 0.6
	_jet_flame.visible = jetpack_remaining > 0.0
	_jet_flame.scale.y = 0.8 + sin(_animation_time * 37.0) * 0.22
	_fish_mesh.visible = fish_swing > 0.0
	_rope.visible = grapple_active
	if grapple_active:
		var hand: Vector3 = global_position + Vector3.UP * 0.8
		var end: Vector3 = _grapple_position + Vector3.UP * 0.3
		var rope_delta: Vector3 = end - hand
		_rope.global_position = (hand + end) * 0.5
		_rope.scale = Vector3(1.0, rope_delta.length(), 1.0)
		if rope_delta.length_squared() > 0.0001:
			var axis: Vector3 = rope_delta.normalized()
			var side: Vector3 = Vector3.RIGHT if absf(axis.dot(Vector3.UP)) > 0.95 else axis.cross(Vector3.UP).normalized()
			_rope.global_basis = Basis(side, axis, side.cross(axis).normalized()).scaled(Vector3(1.0, rope_delta.length(), 1.0))
	_visual.visible = invulnerable <= 0.0 or fmod(_animation_time, 0.16) < 0.12


func set_avatar(index: int) -> void:
	avatar_index = posmod(index, AVATAR_COLORS.size())
	if not _ready_once:
		return
	var color: Color = Color(AVATAR_COLORS[avatar_index])
	var accent: Color = Color(ACCENT_COLORS[avatar_index])
	_egg.material_override = _material(color)
	(_left_foot as MeshInstance3D).material_override = _material(accent)
	(_right_foot as MeshInstance3D).material_override = _material(accent)
	for child: Node in _costume.get_children():
		child.free()
	match avatar_index:
		0:
			for i: int in range(3):
				_ellipsoid(_costume, Vector3(float(i - 1) * 0.14, 1.34 + (0.1 if i == 1 else 0.0), 0), Vector3(0.13, 0.15, 0.15), accent)
		1:
			for side: float in [-1.0, 1.0]:
				var ear: MeshInstance3D = _ellipsoid(_costume, Vector3(side * 0.23, 1.55, 0), Vector3(0.13, 0.45, 0.12), color)
				ear.rotation.z = side * -0.15
				_ellipsoid(_costume, Vector3(side * 0.23, 1.57, 0.1), Vector3(0.065, 0.3, 0.035), accent)
		2:
			_torus(_costume, Vector3(0, 0.62, 0), 0.55, 0.66, accent)
			_ellipsoid(_costume, Vector3(0, 1.4, 0), Vector3(0.1, 0.11, 0.1), accent)
			_box(_costume, Vector3(0, 0.7, -0.52), Vector3(0.5, 0.55, 0.2), accent)
		3:
			for i: int in range(4):
				_ellipsoid(_costume, Vector3(0, 1.3 - float(i) * 0.21, -0.18 - float(i) * 0.12), Vector3(0.1, 0.16, 0.12), accent)
			_ellipsoid(_costume, Vector3(0, 0.35, -0.6), Vector3(0.14, 0.16, 0.4), accent)
		4:
			for side: float in [-1.0, 1.0]:
				_ellipsoid(_costume, Vector3(side * 0.52, 0.9, -0.25), Vector3(0.27, 0.1, 0.34), Color("#f3fcff"))
				_ellipsoid(_costume, Vector3(side * 0.22, 1.4, 0), Vector3(0.04, 0.18, 0.04), accent)
				_ellipsoid(_costume, Vector3(side * 0.22, 1.55, 0), Vector3(0.08, 0.08, 0.08), accent)
		5:
			for side: float in [-1.0, 1.0]:
				var ear_mesh: PrismMesh = PrismMesh.new()
				ear_mesh.size = Vector3(0.32, 0.32, 0.22)
				var ear_node: MeshInstance3D = MeshInstance3D.new()
				ear_node.mesh = ear_mesh
				ear_node.material_override = _material(accent)
				ear_node.position = Vector3(side * 0.32, 1.27, 0.0)
				_costume.add_child(ear_node)
		6:
			_box(_costume, Vector3(0, 1.3, 0), Vector3(0.85, 0.17, 0.6), accent)
			_box(_costume, Vector3(0, 1.45, 0), Vector3(0.62, 0.25, 0.4), accent)
			_ellipsoid(_costume, Vector3(-0.18, 0.84, 0.49), Vector3(0.1, 0.12, 0.03), accent)
		7:
			_box(_costume, Vector3(0, 1.3, 0), Vector3(0.75, 0.17, 0.62), accent)
			for i: int in range(3):
				_ellipsoid(_costume, Vector3(float(i - 1) * 0.2, 1.5, 0), Vector3(0.25, 0.22, 0.25), Color.WHITE)


func _material(color: Color) -> StandardMaterial3D:
	var material: StandardMaterial3D = StandardMaterial3D.new()
	material.albedo_color = color
	material.roughness = 0.62
	return material


func _ellipsoid(parent: Node3D, where: Vector3, radii: Vector3, color: Color) -> MeshInstance3D:
	var sphere: SphereMesh = SphereMesh.new()
	sphere.radius = 1.0
	sphere.height = 2.0
	sphere.radial_segments = 16
	sphere.rings = 10
	var node: MeshInstance3D = MeshInstance3D.new()
	node.mesh = sphere
	node.material_override = _material(color)
	node.position = where
	node.scale = radii
	parent.add_child(node)
	return node


func _box(parent: Node3D, where: Vector3, size: Vector3, color: Color) -> MeshInstance3D:
	var mesh: BoxMesh = BoxMesh.new()
	mesh.size = size
	var node: MeshInstance3D = MeshInstance3D.new()
	node.mesh = mesh
	node.material_override = _material(color)
	node.position = where
	parent.add_child(node)
	return node


func _torus(parent: Node3D, where: Vector3, inner: float, outer: float, color: Color) -> MeshInstance3D:
	var mesh: TorusMesh = TorusMesh.new()
	mesh.inner_radius = inner
	mesh.outer_radius = outer
	mesh.rings = 16
	mesh.ring_segments = 8
	var node: MeshInstance3D = MeshInstance3D.new()
	node.mesh = mesh
	node.material_override = _material(color)
	node.position = where
	parent.add_child(node)
	return node
