extends SceneTree
## Full-speed contacts and a minimal flat test track. No direct writes to the
## live body or completion flags after the initial level has been installed.
class TestGame:
	extends "res://scripts/main.gd"
	func _save() -> void: pass
	func _load_save() -> void: pass
	func _moment_directory() -> String: return ""

var game: TestGame
var checks := 0
var failures := 0


func _initialize() -> void:
	call_deferred("_run")


func check(ok: bool, message: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(message)


func frames(count: int) -> void:
	for i in count: await physics_frame
	await process_frame


func track(x: float, kind := "finish", lesson := 0, start_z := 0.0) -> void:
	game.virtual_move = Vector2.ZERO
	if lesson:
		game.growth_best = lesson
		game.load_growth(lesson)
	else: game.load_challenge(5)
	var gate := {"x": 0, "z": 3.3, "y": 0, "radius": 0.18}
	var data: Dictionary = game.level.duplicate(true)
	data.spawn = {"x": x, "y": 0, "z": start_z}
	data.spawnPlatform = 0
	data.platforms = [{"id": 0, "x": 0, "y": 0, "z": 4, "w": 24, "d": 36, "type": "plain"}]
	data.routeWaypoints = []
	for k in ["beans", "hazards", "monsters", "walls", "portals", "challengePortals", "routeSegments", "grappleAnchors", "shieldPickups", "gadgetPickups", "lavaZones"]:
		data[k] = []
	data.erase("tricks")
	data.erase("exitPortal")
	data.erase("finishPortal")
	match kind:
		"finish": data.finishPortal = gate
		"exit": data.exitPortal = gate
		"challenge":
			gate.number = 4
			data.challengePortals = [gate]
		"pair":
			gate.id = 10
			gate.target = 20
			data.portals = [gate, {"id": 20, "target": 10, "x": 0, "y": 0, "z": 13, "platformId": 0}]
	game._install(data)
	await frames(5)


func _run() -> void:
	game = TestGame.new()
	root.add_child(game)
	for hz in [30, 60]:
		Engine.physics_ticks_per_second = hz
		var tag := str(hz) + " Hz "
		for roll in [false, true]:
			game.load_challenge(1)
			game.virtual_move = Vector2(0, 1)
			if roll: check(game.player.action("roll"), tag + "rolling start accepted")
			await frames(int(hz * 0.55))
			check(game.completed and game.paused and game.player.position.z >= 0.99, tag + "first gate reacts immediately at full speed")
			check(game.events.back().number == 1, tag + "correct first gate")
			game.virtual_move = Vector2.ZERO
		for x in [-1.35, 1.35]:
			await track(x)
			game.virtual_move = Vector2(0, 1)
			check(game.player.action("roll"), tag + "roll into frame")
			await frames(hz)
			check(not game.completed and game.player.position.z < 2.78, tag + "solid rim blocks both uprights")
		await track(0.53)
		game.virtual_move = Vector2(0, 1)
		await frames(hz)
		check(game.completed, tag + "off-centre traversal in the visible opening")
		await track(0.0, "finish", 13)
		check(game.player.action("dash"), tag + "dash from rest")
		await frames(int(hz * 0.35))
		check(game.completed and game.growth_best == 14, tag + "swept dash cannot skip a very shallow gate")
		await track(0.0, "finish", 10)
		game.virtual_move = Vector2(0, 1)
		await frames(hz)
		check(not game.completed and game.player.position.z < 3.0, tag + "unfinished lesson has a visible solid barrier")
		check("加速" in game.hud.notice.text, tag + "explains required ability")
		check(game.player.action("boost"), tag + "ability opens barrier")
		await frames(hz / 2)
		check(game.completed, tag + "can continue once eligible")
		await track(0.0, "finish", 0, 7.0)
		game.virtual_move = Vector2(0, -1)
		await frames(hz)
		check(game.completed, tag + "entrance also works from the opposite side")
		await track(0.0, "pair")
		var arch: Node = game.records.portals[0].node
		check(not arch.crossed(Vector3(0, -2, 0), Vector3(0, -2, 9)), tag + "falling below the floor misses gate")
		check(not arch.crossed(Vector3(0, 4, 0), Vector3(0, 4, 9)), tag + "flight over the top misses gate")
		check(not arch.crossed(Vector3(1.35, 0, 0), Vector3(1.35, 0, 9)), tag + "rim cannot teleport")
		check(arch.crossed(Vector3(0, 0, 2), Vector3(0, 0, 4)), tag + "both endpoints outside still intersect opening")
		game.virtual_move = Vector2(0, 1)
		for i in hz:
			await physics_frame
			if game.player.position.z > 10: break
		game.virtual_move = Vector2.ZERO
		await frames(3)
		check(game.player.position.z >= 13.8 and game.player.is_on_floor(), tag + "safe exit with no automatic bounce-back")
		game.virtual_move = Vector2(0, -1)
		await frames(int(hz * 0.35))
		check(game.player.position.z < 3.0, tag + "immediate intentional return through pair")
		await track(0.0, "exit")
		game.virtual_move = Vector2(0, 1)
		await frames(int(hz * 0.7))
		check(game.mode == "arena", tag + "blue exit returns to arena")
		await track(0.0, "challenge")
		game.virtual_move = Vector2(0, 1)
		await frames(int(hz * 0.7))
		check(game.challenge_number == 4 and game.mode == "challenge", tag + "challenge door loads intended course")
	print("PORTALS checks=%d failures=%d" % [checks, failures])
	quit(0 if failures == 0 else 1)
