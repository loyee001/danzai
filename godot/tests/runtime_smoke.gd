extends SceneTree
## Native integration smoke. Completion is earned through CharacterBody3D
## movement into the real first-course gate; no score/completion writes occur.
## Tail fixtures validate bounded geometry and int64 bookkeeping only, and do
## not claim that the enormous full courses were physically traversed.

const Data = preload("res://scripts/course_data.gd")
class IsolatedGame:
	extends "res://scripts/main.gd"
	func _save() -> void: pass
	func _load_save() -> void: pass
var game: Node
var checks: int = 0
var failures: Array[String] = []

func _initialize() -> void:
	call_deferred("_run")

func verify(condition: bool, message: String) -> void:
	checks += 1
	if not condition:
		failures.append(message)
		push_error(message)

func frames(count: int) -> void:
	for index in range(count):
		await physics_frame
	await process_frame

func completion_events() -> int:
	var count: int = 0
	for event in game.events:
		if event.get("type", "") == "completed":
			count += 1
	return count

func reward_records() -> Array:
	var result: Array = []
	for item in game.records.get("gadgets", []):
		if str(item.data.get("id", "")).begins_with("reward-"):
			result.append(item)
	return result

func press_key(key: Key) -> void:
	var press: InputEventKey = InputEventKey.new()
	press.physical_keycode = key
	press.keycode = key
	press.pressed = true
	Input.parse_input_event(press)
	await frames(1)
	var release: InputEventKey = InputEventKey.new()
	release.physical_keycode = key
	release.keycode = key
	release.pressed = false
	Input.parse_input_event(release)
	await frames(1)

func _run() -> void:
	var packed: PackedScene = load("res://main.tscn") as PackedScene
	verify(packed != null, "Main scene parses as PackedScene")
	if packed == null:
		_finish()
		return
	game = IsolatedGame.new()
	root.add_child(game)
	await frames(3)
	verify(not game.level.is_empty(), "Main ready installs course data")
	verify(is_instance_valid(game.player), "Native CharacterBody3D player exists")
	verify(is_instance_valid(game.world), "Native world builder exists")
	verify(is_instance_valid(game.hud), "In-game HUD exists")
	if game.level.is_empty() or not is_instance_valid(game.player):
		_finish()
		return
	verify(game.player is CharacterBody3D, "Player uses Godot physics")
	verify(game.catalog.get("challenges", []).size() == 1000, "1000 courses available at runtime")
	verify(game.mode == "challenge" and game.challenge_number == 1, "Starts in course one")
	verify(not game.completed, "Loading does not award completion")
	verify(game.player.position.z < 0.01, "No automatic movement to gate")
	verify(game.player.is_on_floor(), "Real capsule stands on the platform")
	var start_z: float = game.player.position.z
	var events_before: int = completion_events()
	# An ordinary full-speed start must enter the first gate without waiting.
	game.virtual_move = Vector2(0, 1)
	for index in range(240):
		await frames(1)
		if game.completed:
			break
	game.virtual_move = Vector2.ZERO
	verify(game.completed, "Physically walking into course-one gate completes it")
	verify(game.player.position.z - start_z >= 0.99, "Character actually walked the one-metre course")
	verify(game.falls == 0, "First course completes without falling")
	verify(completion_events() == events_before + 1, "One completion event from physical gate contact")
	var rewards: Array = reward_records()
	verify(rewards.size() == 4, "Four physical gadget reward kinds appear")
	var reward_amount: int = 0
	for item in rewards:
		reward_amount += int(item.data.get("amount", 0))
	verify(reward_amount == 5, "Rewards are two crates and three other tools")
	for kind in game.inventory:
		verify(int(game.inventory[kind]) == 0, "Reward requires world pickup: " + str(kind))
	await frames(24)
	verify(completion_events() == events_before + 1, "Gate does not award repeatedly while paused")
	verify(reward_records().size() == 4, "No duplicate physical reward records")

	game.load_map(1)
	await frames(3)
	verify(game.mode == "arena" and game.map_number == 1, "Map-code destination can be installed")
	verify(int(game.level.requiredScore) == 12, "Map one uses its real 12-point threshold")
	verify(game.score == 0 and not game.completed, "Map load neither grants score nor completes")
	var spawn: Vector3 = Data.point(game.level.spawn)
	game.virtual_move = Vector2(1, 0)
	await frames(12)
	game.virtual_move = Vector2.ZERO
	verify(game.player.position.distance_to(spawn) > 0.4, "Native player physically walks before reset")
	verify(game.reset_player(), "Normal manual reset succeeds")
	verify(game.player.position.distance_to(spawn) < 0.08, "Manual reset returns to current checkpoint")
	verify(is_equal_approx(game.reset_cooldown, 10.0), "Manual reset starts ten-second cooldown")
	verify(not game.reset_player(), "Immediate repeated reset is rejected")
	await press_key(KEY_ESCAPE)
	verify(game.paused, "Escape pauses through the ordinary input handler")
	var paused_cooldown: float = game.reset_cooldown
	await frames(24)
	verify(is_equal_approx(game.reset_cooldown, paused_cooldown), "Pause freezes the reset cooldown")
	await press_key(KEY_ESCAPE)
	verify(not game.paused, "Escape resumes through the ordinary input handler")
	await frames(8)
	verify(game.reset_cooldown < paused_cooldown, "Reset cooldown resumes with gameplay")

	game.load_challenge(17)
	await frames(3)
	var jump: Dictionary = game.level.get("tricks", {}).get("jumpToFinish", {})
	verify(not jump.is_empty(), "Natural course 17 contains the hidden jump pad")
	if not jump.is_empty():
		verify(game.records.platforms.has(int(jump.platformId)), "The hidden pad has a real Godot surface")
		verify(game.records.platforms[int(jump.platformId)].node is PhysicsBody3D, "Hidden pad is a physics body")
	verify(not game.completed and not game.trick_used, "Loading or waiting does not activate hidden jump")
	game.load_challenge(989)
	await frames(3)
	verify(game.level.get("tricks", {}).has("jumpToFinish"), "Last eligible course 989 retains its trick")
	game.load_challenge(990)
	await frames(3)
	verify(not game.level.get("tricks", {}).has("jumpToFinish"), "Course 990 prohibits jump-to-finish")
	for number in range(990, 1001):
		var blocked: Dictionary = Data.challenge(number)
		verify(not blocked.get("tricks", {}).has("jumpToFinish"), "No forbidden jump metadata at %d" % number)
	var target: int = 1000000000000000000
	var tail: Dictionary = Data.challenge(1000, target - 1000)
	verify(str(tail.chunk.targetDistanceMm).to_int() == target, "Final target ledger stays exact at int64 scale")
	verify(str(tail.chunk.startDistanceMm).to_int() == target - 1000, "Tail start ledger stays exact")
	verify(str(tail.chunk.lengthMm) == "1000" and bool(tail.chunk.isLast), "Final fixture has a one-metre final chunk")
	verify(tail.platforms.size() <= 3, "Final tail uses bounded local geometry")
	verify(not tail.has("tricks"), "Later chunks never recreate hidden tricks")
	verify(Data.distance_text(target) == "1,000,000,000,000,000 米", "Distance displays full digits without abbreviating")
	verify(Data.distance_text(target - 1) == "999,999,999,999,999.999 米", "Distance displays exact millimetre remainder")
	_finish()

func _finish() -> void:
	print("GODOT_RUNTIME_SMOKE " + JSON.stringify({"checks": checks, "failures": failures.size(), "physical_completion": "course-one only", "tail_geometry": "bounded fixture only"}))
	if is_instance_valid(game):
		game.queue_free()
	await process_frame
	quit(0 if failures.is_empty() else 1)
