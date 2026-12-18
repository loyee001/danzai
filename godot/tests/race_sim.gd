extends SceneTree
const Sim = preload("res://scripts/race_sim.gd")
var failures := 0
var checks := 0


func check(ok: bool, label: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(label)


func _initialize() -> void:
	var sim := Sim.new()
	sim.setup(510, [0], 9)
	check(sim.runners.size() == 500 and sim.runners.filter(func(a): return not a.human).size() == 499, "limit and fill")
	var positions := {}
	for r in sim.runners: positions[r.pos] = true
	check(positions.size() == 500, "unique starting slots")
	sim.roster([0, 1])
	check(sim.runners.filter(func(a): return a.human).size() == 2, "second player takes a bot seat")
	sim.roster([0])
	var started := Time.get_ticks_usec()
	var contacts_at_start := 0
	for i in 1800:
		var r := sim.runners[0]
		if r.pos.z < 18: sim.drive(0, Vector2.DOWN)
		else: sim.drive(0, Vector2.ZERO)
		sim.step()
		if i == 60: contacts_at_start = sim.contacts
		if i == 300: print("300 ticks with 500 racers (ms) ", (Time.get_ticks_usec() - started) / 1000)
	check(sim.contacts > contacts_at_start and sim.pushes > 0, "contacts and shoves")
	check(sim.bar_hits > 0, "sweepers hit runners")
	check(sim.finished >= 425, "crowd can finish")
	var winners := {}
	for r in sim.runners:
		if r.place: winners[r.place] = true
	check(winners.size() == sim.finished and winners.has(1), "unique finish order")
	print("500 result ", {"finished": sim.finished, "contacts": sim.contacts, "pushes": sim.pushes, "bar": sim.bar_hits})
	sim.setup(2, [0, 1], 23)
	var a := sim.runners[0]
	var b := sim.runners[1]
	a.pos = Vector3(4.7, 0, 42)
	b.pos = Vector3(5.8, 0, 42)
	a.check = 1
	b.check = 1
	sim.drive(0, Vector2.ZERO, Sim.SHOVE)
	for i in 36: sim.step()
	check(a.bumps == 1 and b.falls == 1 and a.falls == 0, "shove off ledge")
	check(b.pos.z == 35 and b.shield > 0, "last checkpoint protection")
	sim.setup(2, [0,1], 2)
	sim.drive(1, Vector2.ZERO, Sim.SHOVE)
	sim.step()
	check(sim.runners[0].vel.x > 10, "reverse shove")
	sim.setup(2, [0, 1], 2)
	sim.drive(0, Vector2.RIGHT * -1)
	sim.drive(1, Vector2.RIGHT)
	for i in 15: sim.step()
	check(sim.runners[0].pos.x > sim.runners[1].pos.x and sim.contacts > 0, "bodies block each other")
	for id in [0, 1]:
		sim.setup(2, [id], 143)
		for i in 1600:
			var player := sim.runners[id]
			var z := player.pos.z
			var tx := 3.4 if z > 67 and z < 118 else (-3.5 if z > 125 and z < 175 else 0.0)
			var jump := (z > 75 and z < 77) or (z > 152 and z < 154) or (z > 45 and z < 46) or (z > 125 and z < 127) or (z > 186 and z < 188)
			sim.drive(id, Vector2(clampf((tx - player.pos.x) * 0.4, -0.7, 0.7), 1), Sim.JUMP if jump else 0)
			sim.step()
			if sim.finished == 2: break
		check(sim.finished == 2, "two-way finish: " + str(sim.runners[id].pos))
		check(sim.rank_of(0) + sim.rank_of(1) == 3, "final positions")
		print("Duel ", id, " time ", sim.clock, " at ", sim.runners[id].pos, " bot ", sim.runners[1-id].pos)
	print("GODOT_RACE_SIM ", {"checks": checks, "failures": failures})
	quit(int(failures != 0))
