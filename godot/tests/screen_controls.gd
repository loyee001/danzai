extends SceneTree
## Native input regression: press real key events and the HUD direction
## callbacks, then project actual CharacterBody3D displacement through the
## real camera. Camera follow is frozen only while measuring the displacement.

class TestGame:
	extends "res://scripts/main.gd"
	func _save() -> void:
		pass
	func _load_save() -> void:
		pass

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
	for i in count:
		await physics_frame
	await process_frame

func key_event(code: Key, pressed: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = code
	event.keycode = code
	event.pressed = pressed
	Input.parse_input_event(event)

func reset_view(overview: bool = false) -> void:
	game.load_map(1)
	game.overview = overview
	game.set_process(true)
	await frames(45)
	game.set_process(false)
	game.paused = false
	verify(game.player.is_on_floor(), "Movement starts on a real floor")

func screen_position() -> Vector2:
	return game.camera.unproject_position(game.player.global_position + Vector3.UP * 0.7)

func check_motion(before_world: Vector3, before_screen: Vector2, expected: Vector2, label: String) -> void:
	var movement: Vector2 = screen_position() - before_screen
	verify(game.player.position.distance_to(before_world) > 0.1, label + ": native body actually moves")
	verify(movement.dot(expected.normalized()) > 0.05, label + ": projected motion follows the screen direction")
	if expected.x != 0:
		verify(movement.x * expected.x > 0.05, label + ": horizontal sign is correct")
	if expected.y != 0:
		verify(movement.y * expected.y > 0.05, label + ": vertical sign is correct")

func run_keys(codes: Array, expected: Vector2, label: String, overview: bool = false) -> void:
	await reset_view(overview)
	var before: Vector2 = screen_position()
	var world_before: Vector3 = game.player.position
	for code in codes:
		key_event(code, true)
	await frames(12)
	for code in codes:
		key_event(code, false)
	check_motion(world_before, before, expected, label)
	await frames(2)

func touch_button(text: String) -> Button:
	for child in game.hud.direction_panel.get_children():
		if child is Button and child.text == text:
			return child
	return null

func run_touch(text: String, expected: Vector2) -> void:
	await reset_view()
	var button: Button = touch_button(text)
	verify(button != null, "HUD includes " + text)
	if button == null:
		return
	var before: Vector2 = screen_position()
	var world_before: Vector3 = game.player.position
	button.button_down.emit()
	await frames(12)
	button.button_up.emit()
	check_motion(world_before, before, expected, "Touch " + text)
	verify(game.virtual_move.is_zero_approx(), "Releasing touch " + text + " clears movement")
	await frames(2)

func _run() -> void:
	game = TestGame.new()
	root.add_child(game)
	await frames(3)
	for row in [[KEY_W, Vector2.UP, "W"], [KEY_UP, Vector2.UP, "Up arrow"], [KEY_S, Vector2.DOWN, "S"], [KEY_DOWN, Vector2.DOWN, "Down arrow"], [KEY_A, Vector2.LEFT, "A"], [KEY_LEFT, Vector2.LEFT, "Left arrow"], [KEY_D, Vector2.RIGHT, "D"], [KEY_RIGHT, Vector2.RIGHT, "Right arrow"]]:
		await run_keys([row[0]], row[1], row[2])
	await run_keys([KEY_W, KEY_D], Vector2(1, -1), "W+D diagonal")
	for row in [["↑", Vector2.UP], ["↓", Vector2.DOWN], ["←", Vector2.LEFT], ["→", Vector2.RIGHT]]:
		await run_touch(row[0], row[1])
	await run_keys([KEY_RIGHT], Vector2.RIGHT, "Overview right", true)
	await run_keys([KEY_UP], Vector2.UP, "Overview up", true)
	# The internal navigation API remains world X/Z; applying camera conversion
	# to it a second time would break route drivers and grapple steering.
	await reset_view()
	game.virtual_move = Vector2(1, 0)
	var internal_before: Vector3 = game.player.position
	await frames(12)
	game.virtual_move = Vector2.ZERO
	verify(game.player.position.x > internal_before.x + 0.1, "Internal virtual_move retains world-X semantics")
	print("GODOT_SCREEN_CONTROLS " + JSON.stringify({"checks": checks, "failures": failures.size(), "input": "real keyboard events and native HUD callbacks", "projection": "actual camera unproject_position"}))
	game.queue_free()
	await process_frame
	quit(0 if failures.is_empty() else 1)
