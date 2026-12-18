extends SceneTree
## Use a local server on the supplied port. Two independent Game nodes use
## actual socket peers. The second player can only submit their own controls.
const Link = preload("res://scripts/race_link.gd")
const Sim = preload("res://scripts/race_sim.gd")
class Game:
	extends "res://scripts/main.gd"
	func _load_save() -> void: pass
	func _save() -> void: pass
	func _moment_directory() -> String: return ""
	func _focus_lost() -> void: pass

var count := 0
var failures := 0


func _initialize() -> void: call_deferred("_run")


func verify(truth: bool, why: String) -> void:
	count += 1
	if not truth:
		push_error(why)
		failures += 1


func wait_until(fn: Callable, seconds := 4.0) -> bool:
	var until := Time.get_ticks_msec() + int(seconds * 1000)
	while Time.get_ticks_msec() < until:
		if fn.call(): return true
		await process_frame
	return false


func _run() -> void:
	var large := Sim.new()
	large.setup(500, [0, 42], 72)
	large.drive(42, Vector2.DOWN)
	for i in 9: large.step()
	var snapshot := Link.pack_frame(large, 0)
	verify(snapshot.size() == 7016, "snapshot size")
	var client := Sim.new()
	client.setup(500, [0,42])
	verify(Link.apply_frame(client, snapshot), "receive 500")
	verify(not Link.apply_frame(client, snapshot) and not Link.apply_frame(client, snapshot.slice(10)), "invalid/stale rejected")
	for i in 500: verify(client.runners[i].pos.distance_to(large.runners[i].pos) < 0.011, "runner " + str(i))
	var host := Game.new()
	var guest := Game.new()
	root.add_child(host)
	root.add_child(guest)
	host.open_race()
	guest.open_race()
	var h := host.race
	var g := guest.race
	var port := OS.get_cmdline_user_args()[0] if OS.get_cmdline_user_args().size() else "4177"
	h.link.host_address = "ws://127.0.0.1:" + port + "/race-room"
	g.link.host_address = h.link.host_address
	h.create_room(2)
	if not await wait_until(func(): return h.state == "room"):
		push_error("Start node server.mjs, then pass the server port after --")
		quit(1)
		return
	var heading := h.ui._card.get_child(0).get_child(0) as Label
	var code := heading.text.right(6)
	verify(code.length() == 6 and code.is_valid_int(), "real join code")
	g.join_room(code)
	verify(await wait_until(func(): return g.state == "room" and g.self_id == 1), "guest admitted")
	h.begin_room()
	verify(await wait_until(func(): return g.running and h.running), "synchronized start")
	verify(h.sim.human_ids == [0, 1] and g.sim.human_ids == [0, 1], "two participants")
	verify(await wait_until(func(): return g.countdown <= 0.01, 6.0), "countdown")
	h.move = Vector2.DOWN
	g.move = Vector2.DOWN
	g.act(Sim.SHOVE)
	verify(await wait_until(func(): return h.sim.runners[1].bumps == 1, 1.0), "remote pushes local")
	verify(await wait_until(func(): return g.sim.runners[1].pos.z > 6, 1.0), "remote can steer")
	verify(g.sim.runners[0].pos.distance_to(h.sim.runners[0].pos) < 2, "host replicated")
	h.retry()
	verify(await wait_until(func(): return g.state == "room" and h.state == "room"), "both back in lobby")
	h.begin_room()
	verify(await wait_until(func(): return g.running and h.running), "rematch")
	g.exit_race()
	verify(await wait_until(func(): return h.sim.human_ids == [0]), "guest leaves, bot replaces")
	h.exit_race()
	await process_frame
	print("GODOT_RACE_NETWORK ", {"checks":count, "failures":failures})
	quit(int(failures != 0))
