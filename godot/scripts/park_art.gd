extends RefCounted
## Static scenery is batched by shape. Hundreds of clouds, leaves and flags
## cost a handful of draw calls, independent of the number of racers.
var groups: Dictionary = {}


func add(kind: String, at: Vector3, size: Vector3, tint: Color, angles := Vector3.ZERO) -> void:
	if not groups.has(kind): groups[kind] = []
	groups[kind].append([Transform3D(Basis.from_euler(angles) * Basis.from_scale(size), at), tint])


func cloud(at: Vector3, scale: float) -> void:
	for i in 5:
		var shifted := Vector3(i - 2, sin(i * 0.83) * 0.5, cos(i * 2.2) * 0.35)
		add("ball", at + shifted * scale, Vector3(1.5, 0.85 + 0.32 * sin(i), 1.25) * scale, Color("#fff9f3"))


func balloon(at: Vector3, size: float, tint: Color) -> void:
	add("ball", at, Vector3(1, 1.18, 1) * size, tint)
	add("ball", at, Vector3(1.015, 0.41, 1.015) * size, Color("#fff1c4"))
	add("box", at + Vector3.DOWN * size * 1.57, Vector3(0.59, 0.4, 0.59) * size, Color("#ad7654"))
	for side in [-1.0, 1.0]:
		add("box", at + Vector3(side * 0.24, -1.23, 0) * size, Vector3(0.04, 0.65, 0.04) * size, Color("#69445a"))


func palm(at: Vector3, s: float) -> void:
	add("pole", at + Vector3.UP * 2.2 * s, Vector3(0.28, 4.4, 0.28) * s, Color("#bd8b60"))
	for i in 7:
		var a := TAU * i / 7
		var pos := Vector3(sin(a) * 1.3, 4.45 + 0.2 * sin(i * 3), cos(a) * 1.3)
		add("ball", at + pos * s, Vector3(0.79, 0.29, 2.0) * s, Color("#48bc83") if i % 2 else Color("#81d56e"), Vector3(0.18, a, 0))
	for i in 3:
		add("ball", at + Vector3(cos(i * 2.1) * 0.42, 4.1, sin(i * 2.1) * 0.42) * s, Vector3.ONE * 0.36 * s, Color("#ffd661"))


func bake(parent: Node3D) -> void:
	for kind: String in groups:
		var mesh: Mesh
		match kind:
			"box": mesh = BoxMesh.new()
			"ball":
				var ball := SphereMesh.new()
				ball.radius = 1
				ball.height = 2
				ball.radial_segments = 12
				ball.rings = 7
				mesh = ball
			"pole", "disk":
				var pillar := CylinderMesh.new()
				pillar.top_radius = 1
				pillar.bottom_radius = 1
				pillar.height = 1
				pillar.radial_segments = 72 if kind == "disk" else 12
				mesh = pillar
			"ring":
				var ring := TorusMesh.new()
				ring.inner_radius = 0.965
				ring.outer_radius = 1.035
				ring.rings = 36
				ring.ring_segments = 6
				mesh = ring
		var batch := MultiMesh.new()
		batch.transform_format = MultiMesh.TRANSFORM_3D
		batch.use_colors = true
		batch.mesh = mesh
		batch.instance_count = groups[kind].size()
		for i in batch.instance_count:
			batch.set_instance_transform(i, groups[kind][i][0])
			batch.set_instance_color(i, groups[kind][i][1])
		var material := StandardMaterial3D.new()
		material.vertex_color_use_as_albedo = true
		material.roughness = 0.88
		var node := MultiMeshInstance3D.new()
		node.multimesh = batch
		node.material_override = material
		node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		parent.add_child(node)
	groups.clear()
