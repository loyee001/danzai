extends SceneTree
## Walk off an actual ledge in short test courses. No position, speed, damage,
## or animation state is injected, and these courses never touch the save.

class TestGame:
	extends "res://scripts/main.gd"
	func _save() -> void:
		pass
	func _load_save() -> void:
		pass

var game: Node
var impacts: Array[String] = []
var checks := 0
var failures := 0

func _initialize() -> void:
	call_deferred("_run")

func verify(condition: bool, message: String) -> void:
	checks += 1
	if not condition:
		failures += 1
		push_error(message)

func frames(count: int) -> void:
	for i in range(count):
		await physics_frame

func fixture(height: float, surface: String = "plain", jetpack: bool = false) -> void:
	game.load_challenge(12)
	var data: Dictionary = game.level.duplicate(true)
	data.spawn = {"x": 0, "y": height, "z": 0}
	data.spawnPlatform = 0
	data.platforms = [{"id": 0, "x": 0, "y": height, "z": 0, "w": 8, "d": 8, "type": "checkpoint", "checkpoint": true}]
	if surface != "void":
		data.platforms.append({"id": 1, "x": 0, "y": 0, "z": 20, "w": 32, "d": 32, "type": surface})
	data.routeWaypoints = [{"platformId": 0, "x": 0, "y": height, "z": 0, "distance": 0}]
	for key in ["routeSegments", "beans", "hazards", "monsters", "walls", "portals", "challengePortals", "grappleAnchors", "shieldPickups", "gadgetPickups", "lavaZones"]:
		data[key] = []
	if jetpack:
		data.gadgetPickups = [{"id": "jet", "gadget": "jetpack", "amount": 1, "x": 0, "y": height, "z": 0, "platformId": 0}]
	data.finishPortal = {"x": 0, "y": 8, "z": 60, "radius": 1}
	data.exitPortal = {"x": -40, "y": 0, "z": -40, "radius": 1}
	data.erase("tricks")
	game._install(data)
	await frames(6)
	impacts.clear()
	verify(game.player.ground_id == 0, "Player must start on the upper ledge")

func walk_off(command := "", trigger_height := 0.0) -> void:
	game.virtual_move = Vector2(0, 1)
	var acted := false
	for i in range(180):
		await physics_frame
		if game.shatter != null or game.player.ground_id == 1:
			break
		if not acted and not command.is_empty() and not game.player.is_on_floor() and game.player.position.y <= trigger_height:
			acted = game.player.action(command)
	game.virtual_move = Vector2.ZERO
	verify(command.is_empty() or acted, "Failed to start airborne " + command)

func check_shattered(reason: String) -> void:
	if reason == "void":
		verify(impacts.is_empty(), "Void is not a landing impact")
	else:
		verify(impacts.size() == 1 and impacts[0] == reason, "Expected one %s impact, got %s" % [reason, impacts])
	verify(game.shatter != null and game.player.shattered, "Missing shell animation for " + reason)
	verify(not game.moments.reel.pending.is_empty() and game.moments.reel.pending.back().kind == reason, "Replay marker for " + reason)
	if game.shatter == null:
		return
	verify(not game.player.visible and game.shatter.is_visible_in_tree(), "The broken shell must visibly replace the player")
	verify(game.hud.notice.visible and game.hud.notice.text.contains("碎"), "Missing shatter notice for " + reason)
	verify(game.falls == 1 and game.transitioning, "One fall should lock movement for " + reason)
	verify(not game.player.action("jump") and not game.reset_player(), "Input interrupted the animation")
	game.start_ad()
	verify(not game.ad_active, "Ad interrupted the animation")

func check_animation() -> void:
	verify(game.shatter.pieces.size() > 1, "Shell did not break into fragments")
	if game.shatter.pieces.is_empty():
		return
	var part: MeshInstance3D = game.shatter.pieces[0].node
	var start: Transform3D = part.transform
	await frames(12)
	verify(part.position.distance_to(start.origin) > 0.1 and not part.basis.is_equal_approx(start.basis), "Shell fragments must move and tumble")
	var freeze: Transform3D = part.transform
	game.paused = true
	await frames(80)
	verify(is_instance_valid(part) and part.transform.is_equal_approx(freeze) and game.player.shattered, "Pause advanced the animation")
	game.paused = false
	await frames(49)
	verify(game.shatter != null, "Animation ended too early")
	await frames(5)
	verify(game.shatter == null and game.player.visible and not game.player.shattered and not game.transitioning, "Animation did not end after 1.05 seconds")
	verify(game.falls == 1 and game.player.position.distance_to(game.checkpoint) < 0.2, "Did not respawn once at checkpoint")

func check_jetpack_landing() -> void:
	# Pick up a real jetpack on DZ-002 and carry it to the level in the report.
	game.load_map(2)
	await frames(6)
	game.virtual_move = Vector2(-1, 0)
	await frames(30)
	game.virtual_move = Vector2.ZERO
	verify(game.inventory.jetpack == 1, "Walk to the jetpack on DZ-002")
	game.load_challenge(5)
	await frames(6)
	verify(game.player.action("jetpack") and game.inventory.jetpack == 0, "Use the carried jetpack on challenge 5")
	await frames(290)
	verify(game.player.jetpack_remaining > 0 and game.player.position.y >= 11.9, "Five-second flight still reaches 12 metres")
	await frames(110)
	verify(game.player.jetpack_remaining == 0 and game.player.is_on_floor() and game.player.ground_id == 0, "Land on the launch platform after fuel runs out")
	verify(game.falls == 0 and game.shatter == null and impacts.is_empty(), "Jetpack descent counted as a fall")
	verify(game.moments.reel.pending.is_empty(), "Protected landing must not record a shatter")

	# The landing consumes protection. A separate drop must still count.
	await fixture(10, "plain", true)
	verify(game.player.action("jetpack"), "Launch above the high ledge")
	await frames(400)
	verify(game.player.ground_id == 0 and game.falls == 0 and impacts.is_empty(), "Land safely on the upper ledge")
	await walk_off()
	check_shattered("high")

	await fixture(10, "plain", true)
	verify(game.player.action("jetpack"), "Take off before reset")
	await frames(315)
	verify(game.reset_player(), "Reset while descending after fuel runs out")
	await frames(8)
	await walk_off()
	check_shattered("high")

	await fixture(0, "void", true)
	verify(game.player.action("jetpack"), "Fly beyond the edge")
	await frames(300)
	await walk_off()
	check_shattered("void")

func _run() -> void:
	game = TestGame.new()
	root.add_child(game)
	game.player.shell_impact.connect(func(reason: String) -> void: impacts.append(reason))
	await frames(4)
	await check_jetpack_landing()
	await fixture(0)
	verify(game.player.action("jump"), "Normal jump was rejected")
	await frames(22)
	verify(game.player.position.y > 1.5, "Normal jump must leave the ground")
	await frames(46)
	verify(game.player.is_on_floor() and game.falls == 0 and impacts.is_empty(), "An ordinary jump should be safe")

	# Fast feet-first landing below 8 m, then a low-speed dive below 14 m/s.
	await fixture(7.5)
	await walk_off()
	verify(game.player.ground_id == 1 and game.falls == 0 and impacts.is_empty(), "Moderate upright drop shattered the shell")
	await fixture(3)
	await walk_off("dive", 2.7)
	verify(game.player.ground_id == 1 and game.falls == 0 and impacts.is_empty(), "Low-speed dive shattered the shell")
	await fixture(10, "bounce")
	await walk_off()
	await frames(2)
	verify(game.player.velocity.y > 10 and game.falls == 0 and impacts.is_empty(), "Bounce pad must cushion a high fall and launch the player")

	await fixture(8)
	await walk_off()
	check_shattered("high")
	await fixture(12)
	await walk_off()
	check_shattered("high")
	if game.shatter != null:
		await check_animation()

	await fixture(6)
	await walk_off("dive", 5.7)
	check_shattered("head")
	await fixture(6)
	# Start ~0.19 s before impact so the roll turns the egg upside down.
	await walk_off("roll", 3.0)
	check_shattered("head")
	await fixture(0, "void")
	await walk_off()
	check_shattered("void")
	var old_effect: Node3D = game.shatter
	game.load_challenge(13)
	await frames(4)
	verify(not is_instance_valid(old_effect) and game.shatter == null and not game.player.shattered, "Leftover shell after level change")
	await frames(70)
	verify(game.challenge_number == 13 and game.falls == 0 and not game.transitioning, "Old effect interfered with new level")
	print("GODOT_SHELL_IMPACT checks=%d failures=%d" % [checks, failures])
	game.queue_free()
	await process_frame
	quit(0 if failures == 0 else 1)
