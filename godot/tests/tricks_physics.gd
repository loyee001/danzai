extends SceneTree
## Actual native movement through optional trick routes. Only initial level
## fixtures may be installed; player position, support, inventory and score
## are never written to fake arrival or completion.

const Data = preload("res://scripts/course_data.gd")

class TestGame:
	extends "res://scripts/main.gd"
	# Exercise the full runtime without modifying the player's personal save.
	func _save() -> void:
		pass
	func _load_save() -> void:
		pass

var game: Node
var checks: int = 0
var failures: Array[String] = []
var traversed_jumps: int = 0

func _initialize() -> void:
	call_deferred("_run")

func verify(condition: bool, message: String) -> bool:
	checks += 1
	if not condition:
		failures.append(message)
		push_error(message)
	return condition

func frames(count: int) -> void:
	for index in range(count):
		await physics_frame
	await process_frame

func surface(id: int) -> Dictionary:
	return game.get_surface(id)

func standing_on(destination: Dictionary) -> bool:
	if destination.is_empty() or not game.player.is_on_floor():
		return false
	if game.player.ground_id == int(destination.id):
		return true
	# Short final walking decks overlap a checkpoint at exactly the same top
	# height. Godot may choose the deck collider while the actual feet remain
	# inside the checkpoint. Accept that physical footprint without changing
	# player support state or pretending to have reached a different floor.
	if not bool(destination.get("checkpoint", false)):
		return false
	var feet: Vector3 = game.player.position
	return absf(feet.y - float(destination.y)) < 0.08 and absf(feet.x - float(destination.x)) < float(destination.w) * 0.5 and absf(feet.z - float(destination.z)) < float(destination.d) * 0.5

func horizontal_distance(target: Vector3) -> float:
	return Vector2(game.player.position.x - target.x, game.player.position.z - target.z).length()

func steering(target: Vector3) -> Vector2:
	var error: Vector3 = target - game.player.position
	var acceleration: float = 60.0 if game.player.is_on_floor() else 30.0
	var x: float = signf(error.x) * minf(7.5, sqrt(2.0 * acceleration * absf(error.x))) * 0.72 / 7.5
	var z: float = signf(error.z) * minf(7.5, sqrt(2.0 * acceleration * absf(error.z))) * 0.72 / 7.5
	return Vector2(x, z).limit_length(1.0)

func walk_to(target: Vector3, tolerance: float = 0.13, max_frames: int = 360) -> bool:
	var falls_before: int = game.falls
	for index in range(max_frames):
		if horizontal_distance(target) <= tolerance:
			game.virtual_move = Vector2.ZERO
			return true
		game.virtual_move = steering(target)
		await frames(1)
		if game.falls != falls_before or game.completed:
			game.virtual_move = Vector2.ZERO
			return false
	game.virtual_move = Vector2.ZERO
	return false

func jump_to(destination: Dictionary) -> bool:
	var current: Dictionary = surface(game.player.ground_id)
	var saved_surface: Dictionary = surface(game.checkpoint_id)
	if standing_on(saved_surface):
		current = saved_surface
	if current.is_empty() or not game.player.is_on_floor():
		return false
	var target: Vector3 = Data.point(destination)
	var departure: Vector3 = Data.point(current)
	# Clockwork platforms have a visible safe outer lane. Stay outside the
	# rotating bar's entire sweep instead of walking through its centre.
	var departure_hazard: Dictionary = {}
	for hazard in game.level.get("hazards", []):
		if absf(float(hazard.x) - target.x) < 0.01 and absf(float(hazard.z) - target.z) < 0.01:
			var side: float = -1.0 if game.player.position.x < target.x else 1.0
			target.x += side * (float(hazard.get("w", 4.4)) * 0.5 + 0.85)
		if absf(float(hazard.x) - departure.x) < float(current.w) * 0.5 and absf(float(hazard.z) - departure.z) < float(current.d) * 0.5:
			departure_hazard = hazard
	if not departure_hazard.is_empty():
		var side: float = -1.0 if game.player.position.x < departure.x else 1.0
		var safe_edge: Vector3 = departure + Vector3(side * (float(departure_hazard.get("w", 4.4)) * 0.5 + 0.85), 0, signf(target.z - departure.z) * (float(current.d) * 0.5 - 0.55))
		if not await walk_to(safe_edge): return false
	var direction: Vector2 = Vector2(target.x - departure.x, target.z - departure.z).normalized()
	var edge: float = INF
	if absf(direction.x) > 0.001:
		edge = minf(edge, float(current.w) * 0.5 / absf(direction.x))
	if absf(direction.y) > 0.001:
		edge = minf(edge, float(current.d) * 0.5 / absf(direction.y))
	var takeoff: Vector3 = departure + Vector3(direction.x, 0, direction.y) * (edge - 0.5)
	if not departure_hazard.is_empty():
		takeoff.x = game.player.position.x
		takeoff.z = departure.z + signf(target.z - departure.z) * (float(current.d) * 0.5 - 0.55)
	if not await walk_to(takeoff):
		return false
	var falls_before: int = game.falls
	var needs_dive: bool = horizontal_distance(target) > 7.7
	if not game.player.action("jump"):
		return false
	traversed_jumps += 1
	for index in range(360):
		if needs_dive and index == 16:
			game.player.action("dive")
		game.virtual_move = steering(target) if horizontal_distance(target) > 0.12 else Vector2.ZERO
		await frames(1)
		if game.falls != falls_before or game.completed:
			game.virtual_move = Vector2.ZERO
			return false
		if standing_on(destination) and horizontal_distance(target) < 0.6:
			game.virtual_move = Vector2.ZERO
			await frames(8)
			return standing_on(destination)
	game.virtual_move = Vector2.ZERO
	return false

func completion_count() -> int:
	var count: int = 0
	for event in game.events:
		if event.get("type", "") == "completed": count += 1
	return count

func reward_count() -> int:
	var count: int = 0
	for rec in game.records.get("gadgets", []):
		if str(rec.data.get("id", "")).begins_with("reward-"): count += 1
	return count

func _run() -> void:
	game = TestGame.new()
	root.add_child(game)
	await frames(4)
	await _natural_jump()
	for number in [4, 12]:
		await _natural_fake(number)
	for number in [990, 1000]:
		await _forbidden_jump_fixture(number)
	print("GODOT_TRICKS_PHYSICS " + JSON.stringify({"checks": checks, "failures": failures.size(), "physical_jumps": traversed_jumps, "natural_jump_course": 17, "natural_fake_courses": [4, 12], "late_guards": "990 and 1000 short fixtures", "persistence": "disabled for test"}))
	game.queue_free()
	await process_frame
	quit(0 if failures.is_empty() else 1)

func _natural_jump() -> void:
	game.load_challenge(17)
	await frames(4)
	var spec: Dictionary = game.level.get("tricks", {}).get("jumpToFinish", {})
	if not verify(not spec.is_empty(), "Natural 17 has a hidden pad"): return
	var pad: Dictionary = surface(int(spec.platformId))
	if not verify(await jump_to(pad), "Physically jump across the gap onto natural 17 hidden pad"): return
	verify(game.player.is_on_floor() and game.player.ground_id == int(spec.platformId), "Player stands on the real hidden platform")
	await frames(20)
	verify(not game.trick_used and game.completed_mm == 0, "Standing and landing do not activate the skip")
	var completed_before: int = completion_count()
	verify(game.player.action("jump"), "Fresh grounded jump action is accepted")
	for index in range(16):
		await frames(1)
		if game.completed_mm > 0: break
	verify(game.trick_used, "A real upward jump activates the trick")
	verify(not game.moments.reel.pending.is_empty() and game.moments.reel.pending.back().kind == "warp", "Jump shortcut replay marker")
	verify(game.completed_mm == 178000, "Skip reaches the whole course's last metre")
	verify(str(game.level.chunk.lengthMm) == "1000" and bool(game.level.chunk.isLast), "Installed tail is the true last one-metre chunk")
	verify(game.skipped_mm > 0 and not game.completed, "Skip is recorded but does not settle before gate contact")
	verify(completion_count() == completed_before and reward_count() == 0, "Teleporting does not issue a reward")
	await frames(8)
	var gate: Vector3 = Data.point(game.level.finishPortal)
	game.virtual_move = Vector2.ZERO
	for index in range(240):
		if game.completed: break
		game.virtual_move = steering(gate) if horizontal_distance(gate) > 0.05 else Vector2.ZERO
		await frames(1)
	game.virtual_move = Vector2.ZERO
	verify(game.completed, "Physically walking into final gate completes natural 17")
	verify(game.falls == 0, "Natural hidden-pad route completes without falling")
	verify(completion_count() == completed_before + 1, "Exactly one completion event")
	verify(reward_count() == 4, "Final gate creates the four physical reward types")
	await frames(30)
	verify(completion_count() == completed_before + 1 and reward_count() == 4, "Waiting on final gate never duplicates rewards")

func _natural_fake(number: int) -> void:
	game.load_challenge(number)
	await frames(4)
	var spec: Dictionary = game.level.get("tricks", {}).get("fakeCheckpoint", {})
	if not verify(not spec.is_empty(), "Natural %d contains a fake checkpoint" % number): return
	var source_id: int = int(spec.sourcePlatformId)
	var source_surface: Dictionary = surface(source_id)
	for segment in game.level.routeSegments:
		if standing_on(source_surface) and game.checkpoint_id == source_id: break
		var destination: Dictionary = surface(int(segment.to))
		if not verify(await jump_to(destination), "Physical main-route crossing to platform %d" % int(segment.to)): return
	verify(standing_on(source_surface) and game.checkpoint_id == source_id, "Real movement saves the source checkpoint despite overlapping final deck in course %d" % number)
	var pad: Dictionary = surface(int(spec.platformId))
	if not verify(await jump_to(pad), "Physically side-jump onto the natural fake checkpoint"): return
	await frames(4)
	verify(game.checkpoint_id == int(spec.platformId), "Fake flag initially records as a normal saved checkpoint")
	verify(game.player.position.distance_to(Data.point(game.level.spawn)) > 10, "Player is genuinely far from the start")
	var inventory_before: Dictionary = game.inventory.duplicate(true)
	var score_before: int = game.score
	verify(game.reset_player(), "Manual reset is accepted at the fake checkpoint")
	verify(not game.moments.reel.pending.is_empty() and game.moments.reel.pending.back().kind == "fake", "Fake checkpoint replay marker")
	verify(game.checkpoint_id == int(game.level.spawnPlatform), "Fake reset records the real start checkpoint")
	verify(game.player.position.distance_to(Data.point(game.level.spawn)) < 0.08, "Fake reset actually returns to the course start")
	verify(is_equal_approx(game.reset_cooldown, 10.0), "Fake reset retains ten-second cooldown")
	verify(game.inventory == inventory_before and game.score == score_before, "Fake reset preserves actual collected state")
	verify(not game.reset_player(), "Repeated reset is blocked during cooldown")
	verify(not game.completed, "Fake reset never completes the course")

func _forbidden_jump_fixture(number: int) -> void:
	# Explicit bounded initial fixture tests the runtime guard, not naturally
	# traversing the final enormous courses. The pad is still reached by physics.
	game.load_challenge(number)
	var fixture: Dictionary = game.level.duplicate(true)
	fixture.platforms = [
		{"id": 0, "x": 0, "y": 0, "z": 0, "w": 12, "d": 12, "type": "checkpoint", "checkpoint": true},
		{"id": 91, "x": 9.45, "y": 0, "z": 0, "w": 4.2, "d": 4.2, "type": "plain", "checkpoint": false}
	]
	fixture.spawn = {"x": 0, "y": 0, "z": 0}
	fixture.spawnPlatform = 0
	fixture.routeWaypoints = [{"platformId": 0, "x": 0, "y": 0, "z": 0, "distance": 0}]
	fixture.routeSegments = []
	fixture.gadgetPickups = []
	fixture.beans = []
	fixture.hazards = []
	fixture.monsters = []
	fixture.walls = []
	fixture.portals = []
	fixture.challengePortals = []
	fixture.grappleAnchors = []
	fixture.shieldPickups = []
	fixture.finishPortal = {"x": 0, "y": 0, "z": 60, "radius": 1}
	fixture.exitPortal = {"x": -40, "y": 0, "z": -40, "radius": 1}
	fixture.tricks = {"jumpToFinish": {"id": "test-forbidden", "platformId": 91, "sourcePlatformId": 0, "enabled": true}}
	game._install(fixture)
	await frames(5)
	if not verify(await jump_to(surface(91)), "%d fixture: physically reach injected hidden pad" % number): return
	verify(game.player.action("jump"), "%d fixture: grounded jump action is accepted" % number)
	await frames(8)
	verify(game.player.position.y > 0.3 and not game.player.is_on_floor(), "%d fixture: jump physically rises" % number)
	verify(not game.trick_used and game.completed_mm == 0, "%d runtime guard rejects injected jump-to-finish" % number)
	verify(not game.completed, "%d forbidden pad does not complete course" % number)
	await frames(60)
	verify(not game.trick_used and game.completed_mm == 0, "%d guard remains effective after landing" % number)
