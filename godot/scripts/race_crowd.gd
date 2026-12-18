extends Node3D
## Assemble the little runners once. Their outfits, limbs and gait are drawn
## in one instanced mesh. The local runner keeps the player's own costume.
const Sim = preload("res://scripts/race_sim.gd")
const Egg = preload("res://scripts/egg_player.gd")
const COLORWAYS := ["ff8587","4bc6de","fea054","98ce65","9e84f9","f489c5","f9c649","3cb9ac","749bec","f4a099","86dcaa","ff70aa"]
const OFF := Transform3D(Basis.IDENTITY, Vector3(0, -100, 0))
var local := 0
var hero: Egg
var marker := Node3D.new()
var shells: MultiMesh
var shadows: MultiMesh
var waves: MultiMesh
var follow := Vector3.ZERO
var model := SurfaceTool.new()
var cursor := 0


func piece(where: Vector3, size: Vector3, tint: Color, part := 0.0, smooth := false) -> void:
	var egg := SphereMesh.new()
	egg.radial_segments = 12 if smooth else 6
	egg.rings = 7 if smooth else 2
	egg.radius = 1
	egg.height = 2
	var arrays := egg.get_mesh_arrays()
	var points: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var normals: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
	for i in points.size():
		model.set_color(tint)
		model.set_normal((normals[i] / size).normalized())
		model.set_uv(Vector2(part, 0))
		model.add_vertex(where + points[i] * size)
	for index in arrays[Mesh.ARRAY_INDEX]: model.add_index(cursor + index)
	cursor += points.size()


func runners_mesh() -> Mesh:
	model.begin(Mesh.PRIMITIVE_TRIANGLES)
	cursor = 0
	piece(Vector3(0, 0.71, 0), Vector3(0.55, 0.64, 0.49), Color.WHITE, 1, true)
	piece(Vector3(0, 0.78, 0.35), Vector3(0.43, 0.39, 0.15), Color("fff3ce"), 0, true)
	piece(Vector3(0, 1.13, -0.02), Vector3(0.48, 0.24, 0.47), Color.WHITE, 2)
	piece(Vector3(0, 1.36, -0.07), Vector3.ONE * 0.128, Color("fff8c9"))
	for s in [-1, 1]:
		piece(Vector3(0.16 * s, 0.81, 0.49), Vector3(0.045, 0.083, 0.043), Color("332745"), 5)
		piece(Vector3(0.54 * s, 0.62, 0), Vector3(0.143, 0.175, 0.14), Color("fff1d7"), 3)
		piece(Vector3(0.22 * s, 0.135, 0.08), Vector3(0.18, 0.136, 0.22), Color("573d77"), 4)
	var mesh := model.commit()
	var shader := Shader.new()
	shader.code = """
shader_type spatial;
render_mode diffuse_lambert_wrap, specular_schlick_ggx;
void vertex() {
	vec3 tint = INSTANCE_CUSTOM.rgb;
	float stride = sin(TIME * 15.0 + float(INSTANCE_ID) * 1.94);
	float leg = stride * sign(VERTEX.x) * INSTANCE_CUSTOM.a;
	COLOR.rgb = vec3(1.0, 0.92, 0.8);
	if (UV.x == 5.0) COLOR.rgb = vec3(0.14, 0.12, 0.23);
	if (UV.x == 1.0) COLOR.rgb = tint;
	if (UV.x == 2.0) COLOR.rgb = tint.brg * 0.82;
	if (UV.x == 3.0) VERTEX.z -= leg * 0.19;
	if (UV.x == 4.0) {
		COLOR.rgb = vec3(0.33, 0.24, 0.47);
		VERTEX.z += leg * 0.21;
		VERTEX.y += max(0.0, leg * 0.12);
	} else VERTEX.y += abs(leg) * 0.042;
}
void fragment() {
	ALBEDO = COLOR.rgb;
	ROUGHNESS = 0.58;
}
"""
	var uniform := ShaderMaterial.new()
	uniform.shader = shader
	mesh.surface_set_material(0, uniform)
	return mesh


func batch(mesh: Mesh, count: int, custom: bool) -> MultiMesh:
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_custom_data = custom
	mm.instance_count = count
	mm.mesh = mesh
	var view := MultiMeshInstance3D.new()
	view.multimesh = mm
	view.custom_aabb = AABB(Vector3(-42, -12, -48), Vector3(84, 36, 300))
	view.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(view)
	return mm


func plain(tint: Color) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = tint
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	if tint.a < 1: mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	return mat


func setup(total: int, me: int, avatar: int) -> void:
	local = me
	shells = batch(runners_mesh(), total, true)
	var disc := CylinderMesh.new()
	disc.radial_segments = 12
	disc.height = 0.012
	disc.material = plain(Color("34215147"))
	shadows = batch(disc, total, false)
	var ring := TorusMesh.new()
	ring.inner_radius = 0.923
	ring.outer_radius = 1
	ring.rings = 24
	ring.ring_segments = 6
	ring.material = plain(Color("ffffb8"))
	waves = batch(ring, total, false)
	for i in total:
		shells.set_instance_custom_data(i, Color(COLORWAYS[(i * 7 + i / 5) % COLORWAYS.size()]))
	hero = Egg.new()
	add_child(hero)
	hero.set_physics_process(false)
	hero.set_process_unhandled_key_input(false)
	hero.collision_layer = 0
	hero.collision_mask = 0
	hero.set_avatar(avatar)
	add_child(marker)
	for k in 2:
		var triangle := CylinderMesh.new()
		triangle.radial_segments = 3
		triangle.bottom_radius = 0
		triangle.top_radius = 0.35 - k * 0.115
		triangle.height = 0.48 - 0.16 * k
		var mat := plain(Color("5f36b1") if k == 0 else Color("ffeb58"))
		mat.no_depth_test = true
		mat.render_priority = 8 + k
		triangle.material = mat
		var arrow := MeshInstance3D.new()
		arrow.mesh = triangle
		arrow.rotation.y = PI / 3
		arrow.position.z = -0.19 * k
		arrow.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		marker.add_child(arrow)


func draw(sim: Sim, weight: float, dt: float, parade: bool) -> void:
	var me := sim.runners[local]
	follow = me.previous.lerp(me.pos, weight)
	var emitted := 0
	var shade_count := 0
	for r in sim.runners:
		if r.place and r.id != local or (not parade and r.pos.z < follow.z - 12):
			shells.set_instance_transform(r.id, OFF)
			continue
		var p := r.previous.lerp(r.pos, weight)
		if r.id == local:
			shells.set_instance_transform(r.id, OFF)
			hero.position = p
			hero.velocity = r.vel
			if r.vel.x * r.vel.x + r.vel.z * r.vel.z > 0.25:
				hero.facing = Vector3(r.vel.x, 0, r.vel.z).normalized()
			elif r.place:
				hero.facing = Vector3.FORWARD
			elif parade: hero.facing = Vector3.BACK
			hero.roll_remaining = r.spin
			hero._update_visuals(dt)
			marker.position = p + Vector3(0, 2.1 + 0.075 * sin(sim.clock * 5), 0)
		else:
			var yaw := atan2(r.vel.x, r.vel.z) if r.vel.length_squared() > 0.2 else 0.0
			var pitch := (0.57 - r.spin) * 11.02 if r.spin > 0 else r.impact * -2.4
			var pose := Basis.from_euler(Vector3(pitch, yaw, 0))
			var center := p + Vector3.UP * 0.71 - pose.y * 0.71
			shells.set_instance_transform(r.id, Transform3D(pose, center))
			var tint := Color(COLORWAYS[(r.id * 7 + r.id / 5) % COLORWAYS.size()])
			if r.human: tint = Color("fff1a5")
			if r.impact > 0: tint = tint.lightened(0.5)
			tint.a = clampf(r.vel.length() / 8.0, 0.0, 1.0)
			shells.set_instance_custom_data(r.id, tint)
		if p.y >= 0.0:
			var s := maxf(0.49, 1.08 - 0.21 * p.y)
			shadows.set_instance_transform(shade_count, Transform3D(Basis.from_scale(Vector3(s, 1, s * 0.84)), Vector3(p.x, 0.1, p.z)))
			shade_count += 1
		if r.shout > 0 or r.impact > 0 or (r.id == local and r.shield > 0):
			var size := 0.8 + (0.25 - r.shout) * 5.4 if r.shout > 0 else 0.84
			waves.set_instance_transform(emitted, Transform3D(Basis.from_scale(Vector3(size, 1, size)), p + Vector3.UP * 0.32))
			emitted += 1
	waves.visible_instance_count = emitted
	shadows.visible_instance_count = shade_count
