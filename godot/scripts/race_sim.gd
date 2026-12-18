extends RefCounted
## Fixed 30 Hz race. The host runs this once for everyone. The render meshes
## and the collision tests use the same track rectangles and barrier centres.
const STEP := 1.0 / 30.0
const FINISH := 222.0
const MAX_RUNNERS := 500
const JUMP := 1
const ROLL := 2
const SHOVE := 4
const WIDTH := 1.06
const RATE := 9.6
const NEARBY := [-33, -32, -31, -1, 0, 1, 31, 32, 33]
# z start, z end, centre x, half width, style
const TRACK := [
	[-35, 19, 0, 19, "start"], [19, 40, 0, 12, "aqua"],
	[40, 57, 0, 6, "bridge"], [57, 78, 2, 9, "ice"],
	[80.5, 101, 3, 7, "aqua"], [101, 116, 5, 4.2, "bridge"],
	[116, 139, 0, 10, "pink"], [139, 155, -4, 5, "bridge"],
	[158, 181, -3, 8, "ice"], [181, 198, 0, 5, "bridge"],
	[198, 239, 0, 12, "finish"]]
const PADS := [Vector3(-4.0, 25.0, 4.6), Vector3(4.0, 25.0, 4.6),
	Vector3(3.0, 87.0, 4.7), Vector3(-4.0, 145.0, 4.2), Vector3(0.0, 207.0, 6.0)]
const BARS := [Vector3(0, 48, 5.2), Vector3(2, 128, 7), Vector3(-1.5, 189, 4.5)]
const CHECKS := [Vector2(0, 0), Vector2(0, 35), Vector2(2, 66), Vector2(3, 94), Vector2(0, 121), Vector2(-4, 148), Vector2(-3, 170), Vector2(0, 203)]

class Runner:
	var id: int
	var human := false
	var pos := Vector3.ZERO
	var previous := Vector3.ZERO
	var vel := Vector3.ZERO
	var steer := Vector2.ZERO
	var flags := 0
	var lane := 0.0
	var skill := 0.0
	var speed := 0.0
	var delay := 0.0
	var stride := 0.0
	var ground := true
	var spin := 0.0
	var cooldown := 0.0
	var impact := 0.0
	var shout := 0.0
	var stunned := 0.0
	var push_cd := 0.0
	var shield := 0.0
	var falls := 0
	var place := 0
	var check := 0
	var bumps := 0
	var time := 0.0
	var tile := 0
	var boost := 0.0

var runners: Array[Runner] = []
var clock := 0.0
var finished := 0
var contacts := 0
var pushes := 0
var bar_hits := 0
var human_ids: Array = []
var heads := PackedInt32Array()
var chain := PackedInt32Array()
var stream_id := 0
var _rng := RandomNumberGenerator.new()


func setup(total: int, players: Array = [0], variation: int = 0) -> void:
	runners.clear()
	total = clampi(total, 2, MAX_RUNNERS)
	if variation: _rng.seed = variation
	else: _rng.randomize()
	heads.resize(32 * 160)
	chain.resize(total)
	clock = 0
	finished = 0
	contacts = 0
	pushes = 0
	bar_hits = 0
	stream_id = 0
	for id in total:
		var r := Runner.new()
		r.id = id
		var col: int = id % 25
		var side := 1 if col % 2 else -1
		r.pos = Vector3(((col + 1) / 2) * 1.38 * side, 0, -(id / 25) * 1.47)
		if total == 2: r.pos.x = 0.94 if id == 0 else -0.94
		r.previous = r.pos
		r.lane = _rng.randf_range(-0.81, 0.81)
		r.skill = _rng.randf()
		r.speed = 7.7 + 2.15 * r.skill if total > 2 else 9.17
		r.delay = _rng.randf_range(0.08, 0.54)
		r.stride = _rng.randf_range(0, TAU)
		r.cooldown = _rng.randf_range(1.1, 4.3)
		if total == 2: r.skill = 0.88
		runners.append(r)
	roster(players)


func roster(players: Array) -> void:
	human_ids = players.duplicate()
	for r in runners:
		var was_human := r.human
		r.human = r.id in players
		if r.human and not was_human: r.cooldown = minf(r.cooldown, 0.01)


func drive(id: int, move: Vector2, actions := 0) -> void:
	if id < 0 or id >= runners.size() or not runners[id].human: return
	var r := runners[id]
	r.steer = move.limit_length(1.0)
	r.flags |= actions & 7


func rank_of(id: int) -> int:
	var r := runners[id]
	if r.place: return r.place
	var rank := 1
	for other in runners:
		if other.place or other.pos.z > r.pos.z + 0.001 or (absf(other.pos.z - r.pos.z) <= 0.001 and other.id < id): rank += 1
	return rank


static func section(z: float) -> int:
	if z < -35 or z > 239: return -1
	for i in TRACK.size():
		if z <= TRACK[i][1]: return i if z >= TRACK[i][0] else -1
	return -1


static func on_track(p: Vector3) -> bool:
	var tile := section(p.z)
	return tile >= 0 and absf(p.x - TRACK[tile][2]) <= TRACK[tile][3]


static func bar_angle(i: int, time: float) -> float:
	return time * (1.45 + i * 0.27) * (1 if i % 2 == 0 else -1) + i * 0.92


func _think(r: Runner) -> void:
	if clock < r.delay:
		r.steer = Vector2.ZERO
		return
	var z := r.pos.z
	var x := r.pos.x
	var next := section(z + 6.5)
	if next < 0: next = section(z + 10)
	if next < 0: next = TRACK.size() - 1
	var info: Array = TRACK[next]
	var goal: float = info[2] + r.lane * (info[3] - 1.0)
	if z < 20: goal = lerpf(x * 0.49, r.lane * 8, clampf(z * 0.05, 0.0, 1.0))
	if z > 89 and z < 117: goal = 5 + r.lane * 2.9
	if z > 131 and z < 158: goal = -4 + r.lane * 3.3
	if z > 172 and z < 199: goal = r.lane * 3.6
	goal += 0.58 * sin(r.stride + clock * 2.25)
	var avoid := clampf((goal - x) * 0.33, -1.1, 1.1)
	r.steer = Vector2(avoid, 1).normalized()
	if not r.ground or r.stunned > 0: return
	var lip := 78.0 if z < 100 else 155.0
	if lip - z > 0.25 and lip - z < 1.65 + r.skill * 0.85:
		r.flags |= JUMP
	for bar in BARS:
		if bar.y - z < 2.9 and bar.y - z > 2.2 and r.skill > 0.57: r.flags |= JUMP
	if r.cooldown <= 0 and absf(avoid) < 0.25 and r.skill > 0.35 and (z < 31 or (z > 80 and z < 100) or z > 199):
		r.flags |= ROLL
	if r.push_cd <= 0 and z > 5 and _rng.randf() < 0.0035 + 0.0025 * r.skill: r.flags |= SHOVE


func _move(r: Runner) -> void:
	r.previous = r.pos
	r.spin = maxf(0, r.spin - STEP)
	r.cooldown = maxf(0, r.cooldown - STEP)
	r.push_cd = maxf(0, r.push_cd - STEP)
	r.shout = maxf(0, r.shout - STEP)
	r.impact = maxf(0, r.impact - STEP)
	r.shield = maxf(0, r.shield - STEP)
	r.stunned = maxf(0, r.stunned - STEP)
	r.boost = maxf(0, r.boost - STEP)
	if r.place: return
	if not r.human: _think(r)
	if r.flags & SHOVE and r.push_cd <= 0 and r.pos.y >= 0 and r.stunned <= 0:
		r.shout = 0.25
		r.push_cd = 1.05
	if r.flags & JUMP and r.ground and r.stunned <= 0:
		r.vel.y = 9.6
		r.ground = false
	if r.flags & ROLL and r.ground and r.cooldown <= 0 and r.stunned <= 0:
		r.spin = 0.57
		r.cooldown = 2.8
	r.flags = 0
	var ice: bool = r.tile >= 0 and TRACK[r.tile][4] == "ice"
	if r.ground:
		for pad in PADS:
			if absf(r.pos.z - pad.y) < 4.0 and absf(r.pos.x - pad.x) < pad.z * 0.5:
				r.boost = 0.52
	var speed := RATE if r.human else r.speed
	if r.spin > 0: speed += 6.3
	if r.boost > 0: speed += 5.5
	var accel := 13.0 if ice and r.ground else (48.0 if r.ground else 23.0)
	if r.stunned <= 0 and r.pos.y > -0.08:
		var desired := r.steer * speed
		if r.spin > 0 and desired.length() < 0.1: desired.y = speed
		r.vel.x = move_toward(r.vel.x, desired.x, STEP * accel)
		r.vel.z = move_toward(r.vel.z, desired.y, STEP * accel)
	r.vel.y = maxf(-26, r.vel.y - STEP * 25)
	r.pos += STEP * r.vel
	if r.pos.y > -0.25 and r.pos.y < 0.88 and r.shield <= 0:
		for i in BARS.size():
			var bar: Vector3 = BARS[i]
			if absf(r.pos.z - bar.y) > bar.z + 0.5: continue
			var axis := Vector2.RIGHT.rotated(-bar_angle(i, clock))
			var delta := Vector2(r.pos.x - bar.x, r.pos.z - bar.y)
			var local := delta.dot(axis)
			if absf(local) < bar.z + 0.45 and absf(delta.cross(axis)) < 0.55:
				var direction := 1.0 if ((i % 2 == 0) == (local >= 0)) else -1.0
				var kick := Vector2(axis.y, -axis.x) * direction * 10.6
				r.vel = Vector3(kick.x, 4.0, kick.y)
				r.shield = 0.82
				r.stunned = 0.27
				r.impact = 0.29
				r.spin = 0
				r.ground = false
				bar_hits += 1
				break


func _contact(a: Runner, b: Runner) -> void:
	if absf(a.pos.y - b.pos.y) > 1.12: return
	var d := Vector2(a.pos.x - b.pos.x, a.pos.z - b.pos.z)
	var norm2 := d.length_squared()
	if norm2 >= 2.12 * 2.12 or (norm2 >= WIDTH * WIDTH and a.shout <= 0.17 and b.shout <= 0.17): return
	var length := sqrt(norm2)
	var n := d / length if length > 0.0001 else Vector2(1 if a.id < b.id else -1, 0)
	var normal := Vector3(n.x, 0, n.y)
	if length < WIDTH:
		var correction := normal * ((WIDTH - length) * 0.5)
		a.pos += correction
		b.pos -= correction
		var approach := (b.vel - a.vel).dot(normal)
		if approach > 0:
			a.vel += normal * approach * 0.58
			b.vel -= normal * approach * 0.58
		contacts += 1
	if a.shout > 0.17 or (length < WIDTH and a.spin > 0 and b.spin <= 0):
		_knock(a, b, -normal)
	if b.shout > 0.17 or (length < WIDTH and b.spin > 0 and a.spin <= 0):
		_knock(b, a, normal)


func _knock(attacker: Runner, target: Runner, away: Vector3) -> void:
	if target.shield > 0: return
	target.vel = away * (13.7 if attacker.shout > 0 else 9.7) + Vector3.UP * 3.65
	target.shield = 0.65
	target.stunned = 0.27
	target.ground = false
	target.spin = 0
	target.impact = 0.29
	attacker.bumps += 1
	pushes += 1


func _land(r: Runner) -> void:
	r.tile = section(r.pos.z)
	var above: bool = r.tile >= 0 and absf(r.pos.x - TRACK[r.tile][2]) <= TRACK[r.tile][3]
	if above and r.pos.y <= 0 and r.previous.y >= -0.008 and r.vel.y <= 0:
		r.pos.y = 0
		r.vel.y = 0
		r.ground = true
		if r.check + 1 < CHECKS.size() and r.pos.z >= CHECKS[r.check + 1].y: r.check += 1
	else: r.ground = false
	if r.pos.y < -7.2:
		var mark: Vector2 = CHECKS[r.check]
		r.falls += 1
		r.pos = Vector3(mark.x + clampf(r.lane * 3, -2, 2), 0, mark.y)
		r.previous = r.pos
		r.vel = Vector3.ZERO
		r.ground = true
		r.shield = 1.3
		r.spin = 0
		r.stunned = 0
		r.boost = 0
		r.shout = 0
	if r.pos.z >= FINISH and above and r.pos.y >= 0 and not r.place:
		finished += 1
		r.place = finished
		r.time = clock
		r.vel = Vector3.ZERO
		r.pos.y = 0


func step() -> void:
	clock += STEP
	heads.fill(-1)
	# A linked list per 2.3 m bin. Each pair is tested once, including bots
	# far behind the camera. There is no distinct, non-colliding spectator tier.
	for r in runners:
		_move(r)
		if r.place or r.pos.y < -1.2: continue
		var col := clampi(floori(r.pos.x / 2.3) + 16, 1, 30)
		var row := clampi(floori(r.pos.z / 2.3) + 25, 1, 158)
		var key := row * 32 + col
		for offset in NEARBY:
			var prev: int = heads[key + offset]
			while prev >= 0:
				_contact(r, runners[prev])
				prev = chain[prev]
		chain[r.id] = heads[key]
		heads[key] = r.id
	for r in runners:
		if not r.place: _land(r)
