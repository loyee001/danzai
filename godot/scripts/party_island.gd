extends RefCounted
## Free flight uses the regular character, inventory and terrain. Only the
## island owns these flight controls and its private supply of pickups.
const Art = preload("res://scripts/park_art.gd")
const RADIUS := 59.5
const CEILING := 500.0
const REFILL := 12.0
const TYPES := ["crate", "jetpack", "grapple", "fish"]
const COLORS := ["ff7a83", "ffcf62", "2fcad0", "977df8", "ff95bc"]
var axis := 0
var flying := false
var vertical := 0.0
var reached := false
var rng := RandomNumberGenerator.new()


func reset() -> void:
	axis = 0
	flying = false
	vertical = 0


func course(variation: int = 0) -> Dictionary:
	reset()
	reached = false
	if variation == 0: rng.randomize()
	else: rng.seed = variation
	var tiles := []
	var supplies := []
	var shields := []
	var anchors := []
	var center := 0
	var start := rng.randi_range(0, 3)
	for a in range(-6, 7):
		for b in range(-6, 7):
			var pos := Vector2(a, b) * 10
			if pos.length() > 67.1: continue
			var kind := "plain"
			if (a == 0 and b in [1, 2]) or (abs(a) == 3 and abs(b) == 1) or (b == -3 and abs(a) <= 1): kind = "boost"
			elif (abs(a) <= 1 and b in [3, 4]) or (abs(a) in [3, 4] and b in [-3, -2]): kind = "ice"
			elif abs(a) == 2 and abs(b) == 2: kind = "bounce"
			var id := tiles.size()
			tiles.append({"id": id, "x": pos.x, "y": 0, "z": pos.y, "type": kind, "w": 10, "d": 10})
			if pos == Vector2.ZERO:
				center = id
			if pos.length() > 53 or kind == "bounce": continue
			var x := pos.x + rng.randf_range(-3.1, 3.1)
			var z := pos.y + rng.randf_range(-3.1, 3.1)
			if a == 0 and b in [0, 1, 2, 3]:
				x = 0
				z = [3.4, 11.0, 21.0, 33.0][b]
			elif not (abs(a) == 2 and abs(b) == 1) and rng.randf() < 0.42: continue
			if abs(a) == 2 and abs(b) == 1:
				shields.append({"x": x, "y": 0.9, "z": z, "platformId": id})
			else:
				_supply(supplies, Vector3(x, 0, z), id, (start + b) % 4 if a == 0 and b in [0, 1, 2, 3] else rng.randi_range(0, 3))
	for i in 12:
		var angle := i * TAU / 12
		anchors.append({"x": 19 * sin(angle), "y": 9 + i % 3, "z": 19 * cos(angle), "platformId": -1})
	for altitude in range(25, 501, 25):
		_supply(supplies, Vector3(0, altitude, 0), -1, rng.randi_range(0, 3))
	return {"name": "蛋仔岛屿", "spawn": {"x": 0, "y": 0, "z": 0}, "spawnPlatform": center,
		"arena": {"open": true, "grassColor": "#73ce8e", "edgeColor": "#50b98a"},
		"bounds": {"minZ": -66, "maxZ": 66}, "platforms": tiles, "gadgetPickups": supplies,
		"grappleAnchors": anchors, "shieldPickups": shields}


func _supply(items: Array, at: Vector3, id: int, kind: int) -> void:
	items.append({"id": items.size(), "platformId": id, "x": at.x, "y": at.y, "z": at.z,
		"gadget": TYPES[kind], "amount": 1, "baseAmount": 1, "island": true})


func fly(body: CharacterBody3D, delta: float) -> void:
	var direction := clampi(axis + int(Input.is_physical_key_pressed(KEY_Q)) - int(Input.is_physical_key_pressed(KEY_B)), -1, 1)
	if direction > 0 or (direction < 0 and not body.is_on_floor()): flying = true
	if not flying: return
	if body.grapple_active or (direction == 0 and body.jetpack_remaining > 0):
		vertical = 0
		return
	if direction == 0: vertical = 0
	else:
		if signf(vertical) != signi(direction): vertical = 0
		vertical = move_toward(vertical, 43.0 * direction, delta * 19)
	body.velocity.y = vertical
	if body.is_on_floor() and direction < 0:
		flying = false
		vertical = 0


func limit(body: CharacterBody3D) -> bool:
	var at := body.position
	var flat := Vector2(at.x, at.z)
	if flat.length() > RADIUS:
		var normal := flat.normalized()
		var edge := normal * RADIUS
		at.x = edge.x
		at.z = edge.y
		var outward := Vector3(normal.x, 0, normal.y)
		body.velocity -= outward * maxf(body.velocity.dot(outward), 0.0)
	if at.y <= 0.003 and body.velocity.y <= 0:
		at.y = maxf(0, at.y)
		flying = false
		vertical = 0
	if at.y >= CEILING - 0.01 and body.velocity.y >= 0.0:
		at.y = CEILING
		body.velocity.y = 0
		vertical = 0
		flying = true
	body.position = at
	if at.y == CEILING and not reached:
		reached = true
		return true
	return false


func decorate(parent: Node3D, data: Dictionary) -> void:
	var ceiling := StaticBody3D.new()
	ceiling.name = "SkyLimit500m"
	var shape := BoxShape3D.new()
	shape.size = Vector3(160, 2, 160)
	var collision := CollisionShape3D.new()
	collision.shape = shape
	ceiling.add_child(collision)
	ceiling.position = Vector3(0, CEILING + 1.3 + 1.0, 0)
	parent.add_child(ceiling)
	var art := Art.new()
	art.add("disk", Vector3(0, -4.4, 0), Vector3(73, 7.5, 73), Color("ffdf9f"))
	art.add("disk", Vector3(0, -7, 0), Vector3(2600, 1, 2600), Color("38aece"))
	art.add("ring", Vector3(0, -6.5, 0), Vector3(76, 4, 76), Color("f1fff9"))
	art.add("ring", Vector3(0, 0.035, 0), Vector3(4, 0.5, 4), Color("fff6c7"))
	for p in data.platforms:
		var pos := Vector3(p.x, 0.025, p.z)
		if p.type == "ice":
			for n in 4:
				art.add("box", pos + Vector3(n * 1.85 - 2.7, 0, sin(n * 3) * 2.0), Vector3(0.12, 0.014, 2.3 + n * 0.53), Color("edffff"), Vector3(0, 0.43, 0))
		if p.type == "boost":
			for s in [-1, 1]:
				art.add("box", pos + Vector3(s * 4.37, 0, 0), Vector3(0.21, 0.02, 9.7), Color("fff9cd"))
				for n in [-3, 3]:
					art.add("box", pos + Vector3(s * 1.45, 0, n), Vector3(0.48, 0.02, 3.5), Color("fff9dd"), Vector3(0, -s * 1.04, 0))
	for i in 64:
		var a := TAU * i / 64
		var direction := Vector3(sin(a), 0, cos(a))
		var c := Color(COLORS[i % COLORS.size()])
		var point := direction * 60.0
		art.add("ball", point + Vector3.UP * 0.14, Vector3(3.05, 0.45, 0.65), c.lightened(0.2), Vector3(0, a, 0))
		if i % 3 == 1: art.palm(direction * 59, 0.82 + 0.45 * sin(i * 1.2) + 0.35)
		if i % 5 == 0: art.balloon(direction * 84 + Vector3.UP * (9 + i % 15), 2.2 + i % 5, c)
		if i % 4 == 0: art.cloud(direction * 135 + Vector3.UP * (14 + i % 24), 6.0)
	for i in 12:
		var a := TAU * (i + 0.5) / 12
		var at := Vector3(sin(a), 0, cos(a)) * (17 + (i % 3) * 13)
		art.palm(at, 0.8 + (i % 4) * 0.2)
	for i in 20:
		var height := (i + 1) * 25.0
		var tone := Color(COLORS[i % COLORS.size()])
		art.add("ring", Vector3(0, height, 0), Vector3(5.4, 5, 5.4), tone)
		for j in 9:
			var angle := j * TAU / 9 + i * 0.6
			var point := Vector3(sin(angle), 0, cos(angle)) * (60 + (j * 7 + i) % 35)
			point.y = height + sin(j * 12) * 9
			if j % 4 == 0: art.balloon(point * Vector3(0.7, 1, 0.7), 3.6, Color(COLORS[(i + j) % 5]))
			else: art.cloud(point, 2.7 + j * 0.43)
		for j in 8:
			var angle := j * TAU / 8 + i * 0.6
			art.add("ball", Vector3(sin(angle) * 18, height - 12, cos(angle) * 18), Vector3.ONE * 0.5, tone)
	art.bake(parent)
