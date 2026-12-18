class_name WorldBuilder
extends Node3D

const PortalFrame = preload("res://scripts/portal_frame.gd")
## The entire playable world is made of native Godot meshes and physics bodies.
## Scene data is build-time exported JSON; no JavaScript engine runs this world.
var label_font: Font
var records: Dictionary = {}
var _materials: Dictionary = {}
var _moving: Array = []
var _rotating: Array = []
var _arena: bool = false

func build(data: Dictionary) -> Dictionary:
	for child in get_children():
		remove_child(child)
		child.queue_free()
	_moving.clear()
	_rotating.clear()
	records = {"platforms": {}, "beans": [], "gadgets": [], "shields": [], "monsters": [], "portals": [], "hazards": []}
	_arena = bool(data.get("arena", {}).get("open", false))
	var grass: Color = Color(str(data.get("arena", {}).get("grassColor", "#a4d9ba")))
	var edge: Color = Color(str(data.get("arena", {}).get("edgeColor", "#77a39e")))
	var plain: Array = []
	for raw in data.get("platforms", []):
		var p: Dictionary = raw
		var kind: String = str(p.get("type", "plain"))
		var body: PhysicsBody3D
		if kind == "moving":
			var moving := AnimatableBody3D.new()
			moving.sync_to_physics = false
			body = moving
		else:
			body = StaticBody3D.new()
		body.name = "Platform_%s" % str(p.get("id", 0))
		body.position = _point(p)
		body.set_meta("platform_id", int(p.get("id", -1)))
		body.set_meta("surface_type", kind)
		body.collision_layer = 1
		body.collision_mask = 0
		add_child(body)
		var height: float = float(p.get("h", 1.25)) if kind == "airCrate" else float(p.get("riserHeight", 0.65))
		var size := Vector3(float(p.get("w", 3.4)), height, float(p.get("d", 3.4)))
		var shape := BoxShape3D.new()
		shape.size = size
		var collision := CollisionShape3D.new()
		collision.shape = shape
		collision.position.y = -height / 2.0
		body.add_child(collision)
		var mesh: MeshInstance3D
		var r: Dictionary = {"node": body, "data": p, "base": body.position, "collision": collision, "enabled": true}
		if _arena and kind == "plain" and not bool(p.get("checkpoint", false)):
			# All grass tiles share two draw calls rather than thousands of meshes.
			mesh = MeshInstance3D.new()
			body.add_child(mesh)
			plain.append(r)
		else:
			var top: Color = _surface_color(kind, grass)
			mesh = _box(body, Vector3(0, -height / 2.0, 0), size, top.darkened(.12))
			r["top"] = _box(body, Vector3(0, -.035, 0), Vector3(size.x, .09, size.z), top)
			if kind == "checkpoint" or bool(p.get("checkpoint", false)):
				_flag(body, size)
			elif kind == "collapse":
				for i in range(3):
					var crack: MeshInstance3D = _box(body, Vector3((i - 1) * .6, .022, 0), Vector3(.055, .025, minf(size.z * .6, 2.8)), Color("#895c57"))
					crack.rotation.y = -.4 if i % 2 == 0 else .4
			elif kind in ["conveyor", "wind", "boost"]:
				_arrow(body, Color("#fffae4"), float(p.get("dir", 1)), str(p.get("axis", "z")))
			elif kind == "bounce":
				_torus(body, Vector3(0, .09, 0), .8, .1, Color("#fff8c6"))
			elif kind == "airCrate":
				_crate_marks(body, size)
		r["mesh"] = mesh
		records.platforms[int(p.get("id", -1))] = r
		if kind == "moving":
			_moving.append(r)
	if not plain.is_empty():
		_grass_batch(plain, grass, edge)
	for raw in data.get("walls", []):
		_wall(raw)
	var zones: Array = data.get("lavaZones", [])
	if not zones.is_empty():
		for raw in zones:
			var zone: Dictionary = raw
			var lava: MeshInstance3D = _box(self, _point(zone) - Vector3(0, .15, 0), Vector3(float(zone.get("w", 300)), .2, float(zone.get("d", 600))), Color("#f58a50"), true)
			records["lava"] = lava
			# Warm islands retain a readable danger floor without animated textures.
			for i in range(12):
				var a: float = float(i) * .5236
				_ball(lava, Vector3(sin(a) * float(zone.get("w", 300)) * .28, .11, cos(a) * float(zone.get("d", 600)) * .3), Vector3(2.0, .08, 1.0), Color("#ffdb8b"), true)
	else:
		_box(self, Vector3(0, -8, 0), Vector3(900, .2, 900), Color("#8bd6ed"))
	for raw in data.get("beans", []):
		_bean(raw)
	for raw in data.get("gadgetPickups", []):
		records.gadgets.append(_gadget(raw))
	var shield_data: Array = data.get("shieldPickups", data.get("shields", []))
	for raw in shield_data:
		_shield(raw)
	for raw in data.get("monsters", []):
		_monster(raw)
	for raw in data.get("hazards", []):
		_hazard(raw)
	for raw in data.get("portals", []):
		_portal(raw, "teleport")
	for raw in data.get("challengePortals", []):
		_portal(raw, "challenge")
	if data.get("exitPortal") is Dictionary:
		_portal(data.exitPortal, "exit")
	if data.get("finishPortal") is Dictionary:
		_portal(data.finishPortal, "finish")
	for raw in data.get("grappleAnchors", []):
		var anchor := Node3D.new()
		add_child(anchor)
		anchor.position = _point(raw)
		_torus(anchor, Vector3.ZERO, .36, .08, Color("#fff2b5"), true)
		_ball(anchor, Vector3.ZERO, Vector3.ONE * .12, Color("#71e7ef"), true)
	if _arena:
		for raw in data.get("landmarks", []):
			_landmark(raw)
	return records

func _grass_batch(tiles: Array, grass: Color, edge: Color) -> void:
	for layer in range(2):
		var batch := MultiMeshInstance3D.new()
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.use_colors = true
		var cube := BoxMesh.new()
		cube.size = Vector3.ONE
		mm.mesh = cube
		mm.instance_count = tiles.size()
		batch.multimesh = mm
		var material: StandardMaterial3D = _material(Color.WHITE)
		material = material.duplicate()
		material.vertex_color_use_as_albedo = true
		batch.material_override = material
		add_child(batch)
		for i in range(tiles.size()):
			var r: Dictionary = tiles[i]
			var p: Dictionary = r.data
			var t := Transform3D.IDENTITY
			t.basis = Basis.from_scale(Vector3(float(p.w), .09 if layer == 0 else .65, float(p.d)))
			t.origin = _point(p) + Vector3(0, -.035 if layer == 0 else -.325, 0)
			mm.set_instance_transform(i, t)
			var tint: Color = grass if layer == 0 else edge
			if layer == 0:
				tint = tint.lightened(float(int(p.id) % 5) * .006)
			mm.set_instance_color(i, tint)
			if not r.has("batches"):
				r["batches"] = []
			r.batches.append({"multimesh": mm, "index": i, "transform": t})

func set_platform_enabled(id: int, enabled: bool) -> void:
	if not records.get("platforms", {}).has(id):
		return
	var r: Dictionary = records.platforms[id]
	r.enabled = enabled
	r.node.visible = enabled
	r.collision.set_deferred("disabled", not enabled)
	for b in r.get("batches", []):
		var t: Transform3D = b.transform
		if not enabled:
			t.basis = Basis.from_scale(Vector3.ZERO)
		b.multimesh.set_instance_transform(int(b.index), t)

func mark_checkpoint(id: int) -> void:
	for key in records.get("platforms", {}):
		var body: Node3D = records.platforms[key].node
		if body.has_meta("checkpoint_flag"):
			var cloth: MeshInstance3D = body.get_meta("checkpoint_flag")
			cloth.material_override = _material(Color("#36b88d") if int(key) == id else Color("#89c7b0"))

func set_platform_warning(id: int, warning: bool) -> void:
	if not records.get("platforms", {}).has(id):
		return
	var r: Dictionary = records.platforms[id]
	if r.has("top"):
		var color: Color = Color("#ed7b75") if warning else _surface_color(str(r.data.get("type", "plain")), Color("#a4d9ba"))
		r.top.material_override = _material(color)
		r.mesh.material_override = _material(color.darkened(.12))

func animate(time: float, delta: float) -> void:
	for r in _moving:
		var p: Dictionary = r.data
		var offset: float = sin(time * float(p.get("speed", .8)) + float(p.get("phase", 0))) * float(p.get("amp", 0))
		r.node.position = r.base + (Vector3.RIGHT if str(p.get("axis", "x")) == "x" else Vector3.BACK) * offset
	for kind in ["beans", "gadgets", "shields"]:
		var items: Array = records.get(kind, [])
		for i in range(items.size()):
			var r: Dictionary = items[i]
			if not is_instance_valid(r.node) or not r.node.visible:
				continue
			r.node.rotation.y += delta * (.75 if kind == "beans" else .45)
			var base: Vector3 = r.get("base", r.node.position)
			r.node.position.y = base.y + sin(time * 2.4 + i * .7) * .07
			var spark: Node3D = r.get("spark")
			if is_instance_valid(spark):
				spark.rotation.z = time * .7
				spark.scale = Vector3.ONE * (.75 + .25 * sin(time * 4.0 + i))
	for r in records.get("portals", []):
		var ring: Node3D = r.get("inner")
		if is_instance_valid(ring):
			ring.rotation.z = time * .35
	for r in records.get("hazards", []):
		var p: Dictionary = r.data
		var cycle: float = time * float(p.get("speed", .8)) + float(p.get("phase", 0))
		var kind: String = str(p.get("type", "sweeper"))
		if kind == "sweeper":
			r.node.rotation.y = cycle
		elif kind == "pendulum":
			r.node.rotation.z = sin(cycle) * .8
		elif kind == "gate":
			var closed: bool = sin(cycle) > -.1
			r["closed"] = closed
			r.barrier.visible = closed
			r.collision.set_deferred("disabled", not closed)
		elif kind == "pusher":
			r.node.position = r.base + (Vector3.RIGHT if str(p.get("axis", "x")) == "x" else Vector3.BACK) * sin(cycle) * float(p.get("range", .85))

func _surface_color(kind: String, fallback: Color) -> Color:
	match kind:
		"checkpoint": return Color("#b7e4cc")
		"collapse": return Color("#e1b68d")
		"moving": return Color("#b8d8f4")
		"ice": return Color("#bbebfc")
		"bounce": return Color("#e4b2e6")
		"conveyor": return Color("#f0cf80")
		"wind": return Color("#a0ded1")
		"boost": return Color("#f7d78b")
		"airCrate", "crate": return Color("#dcb386")
	return fallback

func _flag(parent: Node3D, size: Vector3) -> void:
	var root := Node3D.new()
	parent.add_child(root)
	root.position = Vector3(minf(size.x * .35, 2.1), .03, -minf(size.z * .25, 1.4))
	_cylinder(root, Vector3(0, 1.05, 0), .035, 2.1, Color("#fff9e9"))
	var cloth: MeshInstance3D = _box(root, Vector3(.38, 1.8, 0), Vector3(.75, .43, .06), Color("#89c7b0"))
	parent.set_meta("checkpoint_flag", cloth)
	_torus(parent, Vector3(0, .035, 0), .65, .035, Color("#fff3ac"), true)

func _crate_marks(parent: Node3D, size: Vector3) -> void:
	for side in [-1.0, 1.0]:
		var strip: MeshInstance3D = _box(parent, Vector3(0, -size.y / 2, side * (size.z / 2 + .006)), Vector3(size.x * .8, .09, .04), Color("#9e7853"))
		strip.rotation.z = .55
		var other: MeshInstance3D = _box(parent, strip.position, Vector3(size.x * .8, .09, .04), Color("#9e7853"))
		other.rotation.z = -.55

func _arrow(parent: Node3D, color: Color, direction: float, axis: String) -> void:
	var g := Node3D.new()
	parent.add_child(g)
	g.position.y = .035
	g.rotation.y = (PI / 2 if axis == "x" else 0.0) + (PI if direction < 0 else 0.0)
	_box(g, Vector3(0, .025, -.2), Vector3(.18, .025, .9), color)
	for sign_x in [-1.0, 1.0]:
		var wing: MeshInstance3D = _box(g, Vector3(sign_x * .18, .025, .27), Vector3(.15, .025, .55), color)
		wing.rotation.y = sign_x * -.7

func _bean(p: Dictionary) -> void:
	var node := Node3D.new()
	node.name = "Bean_%s" % str(p.get("id", 0))
	add_child(node)
	node.position = _point(p)
	var value: int = int(p.get("value", 1))
	var effect: String = str(p.get("effect", ""))
	var color := Color("#ff687a")
	if value == 5: color = Color("#69cfff")
	elif value == 10: color = Color("#bd98ff")
	elif value == 100: color = Color("#ffb5dd")
	elif value == 500: color = Color("#f7c86e")
	elif value >= 1000: color = Color("#87efe2")
	elif value < 0 or effect == "zero": color = Color("#4b436e")
	var radius: float = float(p.get("radius", 1))
	var body: MeshInstance3D = _ball(node, Vector3.ZERO, Vector3(radius * .78, radius * .54, radius * .24), color, true)
	_ball(node, Vector3(-radius * .2, radius * .19, radius * .21), Vector3(radius * .19, radius * .07, .015), Color("#fff6f0"), true)
	var score_text: String = "×0" if effect == "zero" else str(value)
	var label: Label3D = _label(node, score_text, Vector3(0, 0, radius * .27 + .02), Color("#fffdf0"), 64)
	label.billboard = BaseMaterial3D.BILLBOARD_DISABLED
	label.pixel_size = radius * .0062
	var back: Label3D = _label(node, score_text, Vector3(0, 0, -radius * .27 - .02), Color("#fffdf0"), 64)
	back.billboard = BaseMaterial3D.BILLBOARD_DISABLED
	back.rotation.y = PI
	back.pixel_size = radius * .0062
	var spark := Node3D.new()
	node.add_child(spark)
	if value > 0:
		for i in range(4):
			var a: float = float(i) * PI / 2
			var pos := Vector3(cos(a) * radius * .95, sin(a) * radius * .75, 0)
			_box(spark, pos, Vector3(.065, .22, .045), Color("#ffffec"), true)
			_box(spark, pos, Vector3(.2, .065, .045), Color("#ffffec"), true)
	records.beans.append({"node": node, "mesh": body, "spark": spark, "data": p, "available": true, "refresh_at": 0.0, "base": node.position})

## Build a new physical supply. The caller registers the returned record once.
func add_gadget(p: Dictionary) -> Dictionary:
	return _gadget(p)

func _gadget(p: Dictionary) -> Dictionary:
	var node := Node3D.new()
	add_child(node)
	node.position = _point(p) + Vector3(0, .8, 0)
	var kind: String = str(p.get("gadget", "crate"))
	var color := Color("#c3a8f7")
	var title: String = "垫脚箱"
	if kind == "jetpack":
		color = Color("#ffad88")
		title = "喷气背包"
		_box(node, Vector3.ZERO, Vector3(.62, .58, .25), Color("#566f91"))
		for side in [-1.0, 1.0]:
			_cylinder(node, Vector3(side * .3, .02, 0), .17, .72, Color("#a2dfef"))
			_ball(node, Vector3(side * .3, -.48, 0), Vector3(.11, .2, .11), color, true)
	elif kind == "grapple":
		color = Color("#86e5ed")
		title = "钩爪"
		_box(node, Vector3(0, 0, -.1), Vector3(.35, .38, .65), Color("#55798f"))
		var ring: MeshInstance3D = _torus(node, Vector3(0, .1, .45), .23, .055, Color("#fff0ab"))
		ring.rotation.x = PI / 2
	elif kind == "fish":
		color = Color("#a4dcec")
		title = "咸鱼打击"
		_ball(node, Vector3.ZERO, Vector3(.55, .22, .16), color)
		var tail: MeshInstance3D = _ball(node, Vector3(-.58, 0, 0), Vector3(.2, .3, .07), Color("#88b8db"))
		tail.rotation.z = .2
		_ball(node, Vector3(.3, .05, .15), Vector3.ONE * .045, Color("#384a69"))
	else:
		_box(node, Vector3.ZERO, Vector3(.75, .75, .75), Color("#dcb386"))
		for side in [-1.0, 1.0]:
			var strip: MeshInstance3D = _box(node, Vector3(0, 0, side * .39), Vector3(.8, .08, .045), Color("#a98054"))
			strip.rotation.z = .7
	_torus(node, Vector3(0, -.65, 0), .65, .035, color, true)
	var signpost := _label(node, title + " ×" + str(int(p.get("amount", 1))), Vector3(0, .85, 0), Color("#fff9e7"), 40)
	if p.get("island", false): signpost.visibility_range_end = 23
	node.visible = bool(p.get("available", true))
	return {"node": node, "data": p, "available": bool(p.get("available", true)), "refresh_at": 0.0, "base": node.position}

func _shield(p: Dictionary) -> void:
	var node := Node3D.new()
	add_child(node)
	node.position = _point(p)
	var shell: MeshInstance3D = _ball(node, Vector3.ZERO, Vector3(.62, .75, .22), Color("#80d7ff"), true)
	_box(node, Vector3(0, .03, .25), Vector3(.1, .6, .05), Color("#f1fcff"), true)
	_box(node, Vector3(0, .03, .25), Vector3(.4, .1, .05), Color("#f1fcff"), true)
	_label(node, "护盾", Vector3(0, 1, 0), Color("#f4fbff"), 40)
	records.shields.append({"node": node, "mesh": shell, "data": p, "available": true, "refresh_at": 0.0, "base": node.position})

func _monster(p: Dictionary) -> void:
	var node := Node3D.new()
	add_child(node)
	node.position = _point(p)
	var tier: int = int(p.get("tier", 1))
	var factor: float = .75 + float(tier) / 180.0
	var color := Color(str(p.get("color", "#78cb95")))
	var actor := Node3D.new()
	node.add_child(actor)
	_ball(actor, Vector3(0, .65 * factor, 0), Vector3(.68, .66, .56) * factor, color)
	for side in [-1.0, 1.0]:
		_ball(actor, Vector3(side * .25, .78, .48) * factor, Vector3(.1, .13, .06) * factor, Color("#fcf9e9"))
		_ball(actor, Vector3(side * .25, .77, .535) * factor, Vector3(.055, .075, .03) * factor, Color("#3e3b54"))
		_ball(actor, Vector3(side * .35, .08, .1) * factor, Vector3(.22, .1, .3) * factor, color.darkened(.2))
		if tier > 20:
			var horn: MeshInstance3D = _cylinder(actor, Vector3(side * .37, 1.28, 0) * factor, .14 * factor, .45 * factor, Color("#fff1bc"), .015)
			horn.rotation.z = side * -.3
	if tier > 80:
		for i in range(3):
			_cylinder(actor, Vector3((i - 1) * .25, 1.45, 0) * factor, .12 * factor, .35 * factor, Color("#ffdb79"), 0.0)
	elif tier > 40:
		_torus(actor, Vector3(0, .5 * factor, 0), .68 * factor, .07 * factor, Color("#a7bed2"))
	var body := StaticBody3D.new()
	node.add_child(body)
	body.collision_layer = 2
	body.collision_mask = 0
	body.set_meta("monster_id", int(p.get("id", -1)))
	var collider := CollisionShape3D.new()
	var shape := CapsuleShape3D.new()
	shape.radius = .58 * factor
	shape.height = maxf(1.25 * factor, shape.radius * 2.0)
	collider.shape = shape
	collider.position.y = shape.height / 2
	body.add_child(collider)
	var hp: int = int(p.get("hp", 1)) + int(p.get("shieldHP", 0))
	var label: Label3D = _label(node, str(p.get("enemyName", "小怪物")) + " · " + str(hp), Vector3(0, factor * 1.85, 0), Color("#fff7e7"), 36)
	records.monsters.append({"node": node, "actor": actor, "body": body, "collision": collider, "label": label, "data": p, "hp": hp, "max_hp": hp, "available": true, "patrol_index": 0, "base": node.position})

func _portal(p: Dictionary, kind: String) -> void:
	var node := PortalFrame.new()
	add_child(node)
	node.position = _point(p)
	var color := Color(str(p.get("color", "#a69bf1")))
	var title: String = str(p.get("label", "传送门"))
	if kind == "finish":
		color = Color("#ffdb88")
		title = str(p.get("label", "终点"))
	elif kind == "exit":
		color = Color("#9bdef1")
		title = "返回草坪"
	elif kind == "challenge":
		title = str(p.get("label", "闯关入口"))
	else:
		title = "传送门 " + title
	node.setup(p, _material(color, true), kind == "finish")
	_cylinder(node, Vector3(0, .012, 0), 1.55, .024, Color("#677d94"))
	for side in [-1.0, 1.0]:
		_cylinder(node, Vector3(side * PortalFrame.RADIUS, .11, 0), .235, .22, color)
	_box(node, Vector3(0, .036, 0), Vector3(2.34, .028, .16), color, true)
	var inner := Node3D.new()
	node.add_child(inner)
	inner.position.y = 1.6
	for i in range(8):
		var a: float = float(i) * TAU / 8
		_ball(inner, Vector3(cos(a) * 1.13, sin(a) * 1.13, 0), Vector3.ONE * .055, Color("#fff9d9"), true)
	_label(node, title, Vector3(0, 3.35, 0), Color("#fffbe5"), 44)
	records.portals.append({"node": node, "inner": inner, "data": p, "kind": kind})

func _hazard(p: Dictionary) -> void:
	var node := Node3D.new()
	add_child(node)
	node.position = _point(p)
	var kind: String = str(p.get("type", "sweeper"))
	var width: float = float(p.get("w", 3.0))
	var r: Dictionary = {"node": node, "data": p, "base": node.position}
	if kind == "gate":
		for side in [-1.0, 1.0]:
			_box(node, Vector3(side * (width / 2 + .2), 1.4, 0), Vector3(.32, 2.8, .4), Color("#9d8cca"))
		_box(node, Vector3(0, 2.8, 0), Vector3(width + .7, .3, .45), Color("#d6c3ef"))
		var barrier: MeshInstance3D = _box(node, Vector3(0, 1.2, 0), Vector3(width, 2.4, .25), Color("#ef9fbd"))
		var body := StaticBody3D.new()
		node.add_child(body)
		body.collision_layer = 1
		body.collision_mask = 0
		var collision := CollisionShape3D.new()
		var shape := BoxShape3D.new()
		shape.size = Vector3(width, 2.4, .25)
		collision.shape = shape
		collision.position.y = 1.2
		body.add_child(collision)
		r["barrier"] = barrier
		r["collision"] = collision
		r["closed"] = true
	elif kind == "pendulum":
		_cylinder(node, Vector3(0, 1.7, 0), .045, 3.4, Color("#aa8cba"))
		_ball(node, Vector3(0, .65, 0), Vector3.ONE * .65, Color("#f3b6b4"))
	elif kind == "bumper":
		_ball(node, Vector3(0, .75, 0), Vector3.ONE * .75, Color("#f29cbd"))
		_torus(node, Vector3(0, .25, 0), .65, .1, Color("#fff1d7"))
	elif kind == "pusher":
		_box(node, Vector3(0, .7, 0), Vector3(width, 1.4, .5), Color("#f4c37c"))
	else:
		_cylinder(node, Vector3(0, .45, 0), .18, .9, Color("#a18cbe"))
		_box(node, Vector3(0, .6, 0), Vector3(width, .3, .35), Color("#edb3c5"))
		for side in [-1.0, 1.0]:
			_ball(node, Vector3(side * width / 2.0, .6, 0), Vector3.ONE * .24, Color("#fff0d4"))
	records.hazards.append(r)

func _wall(p: Dictionary) -> void:
	var body := StaticBody3D.new()
	add_child(body)
	body.position = _point(p)
	var size := Vector3(float(p.get("w", 2)), float(p.get("h", 2)), float(p.get("d", 2)))
	var collider := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = size
	collider.shape = shape
	collider.position.y = size.y / 2
	body.add_child(collider)
	_box(body, Vector3(0, size.y / 2, 0), size, Color("#b6a2d3"))

func _landmark(p: Dictionary) -> void:
	var node := Node3D.new()
	add_child(node)
	node.position = _point(p)
	if str(p.get("type", "")) == "pot":
		var pan: MeshInstance3D = _ball(node, Vector3(0, .6, 0), Vector3(2.3, .45, 2.3), Color("#586c85"))
		_torus(node, Vector3(0, .85, 0), 2.1, .12, Color("#788ea2"))
		for i in range(10):
			var a: float = float(i) * 2.4
			_ball(node, Vector3(cos(a) * 1.3, 1.0, sin(a) * 1.3), Vector3(.45, .25, .25), Color("#f9788f"), true)
		for side in [-1.0, 1.0]:
			_box(node, Vector3(side * 2.6, .7, 0), Vector3(1, .16, .25), Color("#475a70"))
	else:
		_ball(node, Vector3(0, 1.1, 0), Vector3(.95, 1.1, .9), Color("#ffdf9f"))
		_ball(node, Vector3(0, 1.75, -.2), Vector3(1.0, .7, .8), Color("#8adce6"))
		_cylinder(node, Vector3(0, 2.55, 0), .7, .55, Color("#fff8eb"))
		for side in [-1.0, 1.0]:
			_ball(node, Vector3(side * .3, 1.55, .78), Vector3(.12, .14, .06), Color("#5c5066"))
			_ball(node, Vector3(side * .4, 1.25, .75), Vector3(.18, .07, .04), Color("#f8b4ba"))

func _point(p: Dictionary) -> Vector3:
	return Vector3(float(p.get("x", 0)), float(p.get("y", 0)), float(p.get("z", 0)))

func _material(color: Color, glow: bool = false) -> StandardMaterial3D:
	var key: String = color.to_html() + ("+" if glow else "")
	if _materials.has(key):
		return _materials[key]
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	mat.roughness = .85
	if glow:
		mat.emission_enabled = true
		mat.emission = color
		mat.emission_energy_multiplier = .3
		mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_materials[key] = mat
	return mat

func _mesh(parent: Node3D, mesh: Mesh, pos: Vector3, color: Color, glow: bool = false) -> MeshInstance3D:
	var instance := MeshInstance3D.new()
	instance.mesh = mesh
	instance.material_override = _material(color, glow)
	instance.position = pos
	parent.add_child(instance)
	return instance

func _box(parent: Node3D, pos: Vector3, size: Vector3, color: Color, glow: bool = false) -> MeshInstance3D:
	var shape := BoxMesh.new()
	shape.size = size
	return _mesh(parent, shape, pos, color, glow)

func _ball(parent: Node3D, pos: Vector3, scale_value: Vector3, color: Color, glow: bool = false) -> MeshInstance3D:
	var shape := SphereMesh.new()
	shape.radius = 1
	shape.height = 2
	shape.radial_segments = 16
	shape.rings = 8
	var result: MeshInstance3D = _mesh(parent, shape, pos, color, glow)
	result.scale = scale_value
	return result

func _cylinder(parent: Node3D, pos: Vector3, radius: float, height: float, color: Color, top: float = -1) -> MeshInstance3D:
	var shape := CylinderMesh.new()
	shape.bottom_radius = radius
	shape.top_radius = radius if top < 0 else top
	shape.height = height
	shape.radial_segments = 16
	return _mesh(parent, shape, pos, color)

func _torus(parent: Node3D, pos: Vector3, radius: float, tube: float, color: Color, glow: bool = false) -> MeshInstance3D:
	var shape := TorusMesh.new()
	shape.inner_radius = maxf(.01, radius - tube)
	shape.outer_radius = radius + tube
	shape.rings = 24
	shape.ring_segments = 8
	return _mesh(parent, shape, pos, color, glow)

func _label(parent: Node3D, value: String, pos: Vector3, color: Color, size: int) -> Label3D:
	var label := Label3D.new()
	label.text = value
	label.position = pos
	label.font_size = size
	label.pixel_size = .007
	label.modulate = color
	label.outline_modulate = Color("#4e5372")
	label.outline_size = 5
	label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	label.no_depth_test = false
	if label_font:
		label.font = label_font
	parent.add_child(label)
	return label
