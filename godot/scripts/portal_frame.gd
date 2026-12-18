extends StaticBody3D
## One arch defines both the visible frame and the solid rim. The centre is
## open down to the floor. A thin swept volume handles fast movement through it.

const RADIUS := 1.35
const TUBE := 0.16
const SPRING_Y := 1.6
const ARC_SEGMENTS := 14
const OPENING := RADIUS - TUBE
const TRIGGER_WIDTH := OPENING - 0.36
const MAX_FEET := SPRING_Y + OPENING - 1.20

var _depth := 0.3
var _barrier: StaticBody3D
var _blocked := false
var _warned := false
var departing := false


func setup(data: Dictionary, material: Material, can_lock: bool) -> void:
	name = "PortalFrame"
	collision_layer = 1
	collision_mask = 0
	# The first course ends one metre from spawn, 18cm before its portal.
	_depth = clampf(float(data.get("radius", 1.0)), 0.12, 0.3)
	var path: Array[Vector3] = [Vector3(-RADIUS, TUBE, 0)]
	for i in range(ARC_SEGMENTS + 1):
		var angle := PI * i / ARC_SEGMENTS
		path.append(Vector3(-cos(angle) * RADIUS, SPRING_Y + sin(angle) * RADIUS, 0))
	path.append(Vector3(RADIUS, TUBE, 0))
	for i in range(1, path.size()):
		var line := path[i] - path[i - 1]
		var shape := CapsuleShape3D.new()
		shape.radius = TUBE
		shape.height = line.length() + TUBE * 2
		var collision := CollisionShape3D.new()
		collision.shape = shape
		collision.position = (path[i] + path[i - 1]) / 2
		collision.quaternion = Quaternion(Vector3.UP, line.normalized())
		add_child(collision)
	# A continuous, smooth tube follows the very same centreline.
	var tube := SurfaceTool.new()
	tube.begin(Mesh.PRIMITIVE_TRIANGLES)
	const SIDES := 12
	for i in path.size():
		var tangent := (path[mini(i + 1, path.size() - 1)] - path[maxi(0, i - 1)]).normalized()
		var radial := tangent.cross(Vector3.BACK)
		for j in SIDES:
			var angle := TAU * j / SIDES
			var normal := radial * cos(angle) + Vector3.BACK * sin(angle)
			tube.set_normal(normal)
			tube.add_vertex(path[i] + TUBE * normal)
			if i == 0: continue
			var a := (i - 1) * SIDES + j
			var b := (i - 1) * SIDES + (j + 1) % SIDES
			for index in [a, b, a + SIDES, b, b + SIDES, a + SIDES]:
				tube.add_index(index)
	var arch := MeshInstance3D.new()
	arch.mesh = tube.commit()
	arch.material_override = material
	add_child(arch)
	if can_lock: _build_barrier()


func _build_barrier() -> void:
	_barrier = StaticBody3D.new()
	_barrier.name = "LessonLock"
	_barrier.collision_layer = 0
	_barrier.collision_mask = 0
	_barrier.visible = false
	add_child(_barrier)
	var box := BoxShape3D.new()
	box.size = Vector3(OPENING * 2, 2.65, 0.14)
	var collider := CollisionShape3D.new()
	collider.position.y = box.size.y / 2.0
	collider.shape = box
	_barrier.add_child(collider)
	var material := StandardMaterial3D.new()
	material.albedo_color = Color("#ff935f")
	material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	for y in [0.58, 1.20, 1.82]:
		var stripe := MeshInstance3D.new()
		var mesh := BoxMesh.new()
		mesh.size = Vector3(OPENING * 2, 0.105, 0.10)
		stripe.mesh = mesh
		stripe.material_override = material
		stripe.position.y = y
		_barrier.add_child(stripe)


func set_blocked(value: bool) -> void:
	if _barrier == null or value == _blocked: return
	_blocked = value
	_warned = false
	_barrier.visible = value
	_barrier.collision_layer = 1 if value else 0


func _opening(depth: float) -> AABB:
	return AABB(Vector3(-TRIGGER_WIDTH, -0.16, -depth), Vector3(TRIGGER_WIDTH * 2, MAX_FEET + 0.16, depth * 2))


func should_warn(feet: Vector3) -> bool:
	var nearby := _opening(0.82).has_point(to_local(feet))
	var notify := nearby and not _warned
	_warned = nearby
	return notify


func crossed(previous: Vector3, feet: Vector3) -> bool:
	var start := to_local(previous)
	var end := to_local(feet)
	if departing:
		# Suppress only the destination until the egg has cleared its threshold.
		departing = _opening(0.65).has_point(end)
		return false
	if _blocked: return false
	var area := _opening(_depth)
	return area.has_point(end) or area.intersects_segment(start, end) != null
