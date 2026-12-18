extends Node3D
## A short, local-space animation. The game advances it on unpaused ticks only.

const DURATION := 1.05
const SECTORS := 7
const GRAVITY := 18.0

var age := 0.0
var pieces: Array[Dictionary] = []
var ring: MeshInstance3D
var centre := Node3D.new()

func _mesh(parent: Node3D, geometry: Mesh, tint: Color) -> MeshInstance3D:
	var node := MeshInstance3D.new()
	var material := StandardMaterial3D.new()
	material.albedo_color = tint
	material.roughness = 0.52
	material.cull_mode = BaseMaterial3D.CULL_DISABLED
	node.mesh = geometry
	node.material_override = material
	parent.add_child(node)
	return node

func _point(angle: float, latitude: float) -> Vector3:
	return Vector3(0.58 * cos(latitude) * cos(angle), 0.68 * sin(latitude), 0.51 * cos(latitude) * sin(angle))

func _shell(index: int, side: float, offset: Vector3) -> ArrayMesh:
	# Both halves share a jagged seam. Local origins let each piece tumble.
	var surface := SurfaceTool.new()
	surface.begin(Mesh.PRIMITIVE_TRIANGLES)
	for i in range(4):
		var a := (index + i * 0.25) * TAU / SECTORS
		var b := a + TAU / (SECTORS * 4.0)
		var crack := 0.23 if i % 2 == 0 else -0.23
		for row in range(3):
			var corners: Array[Vector3] = []
			for j in [row, row + 1]:
				var y := float(j) / 3.0
				corners.append(_point(a, lerpf(crack, side * PI / 2, y)))
				corners.append(_point(b, lerpf(-crack, side * PI / 2, y)))
			for k in [0, 1, 2, 1, 3, 2]:
				var p: Vector3 = corners[k]
				surface.set_normal(p.normalized())
				surface.add_vertex(p - offset)
	return surface.commit()

func start(tint: Color) -> void:
	for i in range(SECTORS):
		var angle := (i + 0.5) * TAU / SECTORS
		for side: float in [-1.0, 1.0]:
			var origin := _point(angle, side * 0.49)
			var part := _mesh(self, _shell(i, side, origin), tint.lightened(0.07 * (i % 3)))
			var direction := Vector3(cos(angle + side * 0.23), 0, sin(angle + side * 0.23))
			var velocity := direction * (2.3 + 0.5 * sin(7.5 * i + side))
			velocity.y = 4.0 + side * 0.9 + 0.65 * cos(i * 5.2)
			pieces.append({"node": part, "origin": origin + Vector3.UP * 0.72, "v": velocity,
				"spin": Vector3(direction.z * 8, side * 3, -direction.x * 9)})
	var hoop := TorusMesh.new()
	hoop.inner_radius = 0.91
	hoop.outer_radius = 1.0
	ring = _mesh(self, hoop, Color("#ffef97"))
	ring.position.y = 0.065
	add_child(centre)
	var white := _mesh(centre, SphereMesh.new(), Color("#fff8eb"))
	white.scale = Vector3(2.2, 0.18, 1.55)
	white.position.y = 0.055
	var yolk := _mesh(centre, SphereMesh.new(), Color("#ffaf18"))
	yolk.scale = Vector3(0.94, 0.6, 0.93)
	yolk.position.y = 0.17
	advance(0.0)

func advance(dt: float) -> bool:
	age += dt
	var size := maxf(0.001, 1.0 - smoothstep(0.75, DURATION, age))
	centre.scale = Vector3.ONE * size * maxf(0.001, smoothstep(0, 0.18, age))
	ring.visible = age < 0.34
	ring.scale = Vector3.ONE * (0.4 + 2.0 * ease(minf(1, age / 0.34), 0.4))
	for piece in pieces:
		var part: MeshInstance3D = piece.node
		var v: Vector3 = piece.v
		var start_pos: Vector3 = piece.origin
		var flight := (v.y + sqrt(v.y * v.y + 2 * GRAVITY * (start_pos.y - 0.2))) / GRAVITY
		var t := minf(age, flight)
		var pos := start_pos + v * t - Vector3.UP * GRAVITY * 0.5 * t * t
		if age > flight:
			var bounce := minf(age - flight, 0.22)
			pos += Vector3(v.x, 0, v.z) * bounce * 0.45
			pos.y += GRAVITY * 0.5 * bounce * (0.22 - bounce)
		part.position = pos
		part.rotation = piece.spin * minf(age, flight + 0.22)
		part.scale = Vector3.ONE * size
	return age >= DURATION
