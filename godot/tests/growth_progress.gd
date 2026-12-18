extends SceneTree
## Real Main, player input, portal and HUD; persistence is isolated in memory.

class IsolatedGame:
	extends "res://scripts/main.gd"
	var saved: Dictionary = {}
	func _load_save() -> void: pass
	func _save_local() -> void:
		saved = {"completed": completed_levels.duplicate(), "avatar": avatar, "weather": weather, "growthBest": growth_best}
	func _member_request(_kind: String, _payload: Dictionary) -> void: pass

var game: IsolatedGame
var checks: int = 0
var failures: int = 0

func verify(value: bool, message: String) -> void:
	checks += 1
	if not value:
		failures += 1
		push_error(message)

func frames(number: int) -> void:
	for i in number: await physics_frame
	await process_frame

func press(key: Key) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = key
	event.keycode = key
	event.pressed = true
	Input.parse_input_event(event)
	await frames(2)
	event = InputEventKey.new()
	event.physical_keycode = key
	event.keycode = key
	Input.parse_input_event(event)
	await frames(2)

func _initialize() -> void: call_deferred("run")

func run() -> void:
	game = IsolatedGame.new()
	root.add_child(game)
	await frames(4)
	game.inventory.crate = 3
	var reward := {"id":"reward-test", "gadget":"fish", "x":-2,"y":0,"z":-2,"amount":1,"reward":true}
	game.records.gadgets.append(game.world.add_gadget(reward))
	game.load_growth(20)
	await frames(4)
	verify(game.growth_level == 1 and game.growth_best == 1, "A URL or direct request cannot skip locked stages")
	verify(game.growth_known() == ["move"], "Stage one has movement and no other gameplay action")
	verify(game.inventory.crate == 0, "Entering growth isolates the regular backpack")
	verify(game.records.gadgets.is_empty(), "Regular rewards cannot grant first-stage tools")
	for command in ["jump","roll","dive","crate","grapple","jetpack","fish","boost","super_jump","space","shockwave"]:
		verify(not game.player.action(command), "Direct/virtual action respects first-stage lock: " + command)
	var start_height: float = game.player.position.y
	await press(KEY_SPACE)
	await press(KEY_SHIFT)
	await press(KEY_J)
	verify(game.player.position.y < start_height + 0.1 and game.player.jump_buffer <= 0, "Real locked keyboard events do not jump")
	game.attack()
	verify(game.fire_timer <= 0 and game.growth_used_commands.is_empty(), "Locked attack does not fire or count as practice")
	for button in game.hud.action_buttons.values(): verify(not button.visible, "Stage-one touch action is hidden")
	verify(not game.hud.bag_panel.visible, "Stage-one backpack is absent")
	game.virtual_move = Vector2(0, 1)
	for i in 300:
		await frames(1)
		if game.completed: break
	game.virtual_move = Vector2.ZERO
	verify(game.completed and game.player.position.z > 22, "Walking alone physically reaches the stage-one portal")
	verify(game.growth_best == 2 and game.saved.growthBest == 2, "One real clear unlocks and persists exactly one stage")
	verify(game.completed_levels.is_empty(), "Growth clear does not forge official course progress")
	verify(game.records.gadgets.is_empty(), "Growth unlock does not put tools into the world or bag")
	game.finish_level()
	verify(game.growth_best == 2, "Repeated completion cannot unlock extra stages")
	game.load_growth(2)
	await frames(4)
	verify(game.growth_known() == ["move","jump"], "Stage two retains movement and adds only jump")
	game.finish_level()
	verify(not game.completed and game.growth_best == 2, "A new key must be tried before clearing its stage")
	await press(KEY_SPACE)
	verify(game.player.velocity.y > 0 and game.growth_used_commands.has("jump"), "Real Space input now jumps and records successful practice")
	verify(not game.player.action("roll"), "Future roll remains locked at stage two")
	game.finish_level()
	verify(game.completed and game.growth_best == 3, "Practiced stage can unlock the next key once")
	game.load_growth(1)
	await frames(3)
	verify(not game.growth_allows("jump"), "Replaying stage one still starts with only movement")
	game.load_challenge(1)
	await frames(3)
	verify(not game.growth_active and game.inventory.crate == 3, "Leaving growth restores the regular backpack")
	verify(game.player.action("jump"), "Original 1000 courses keep their normal actions")
	verify(game.records.gadgets.size() == 1 and game.records.gadgets[0].data.id == "reward-test", "Unclaimed regular reward survives the separate campaign")
	print("GODOT_GROWTH_PROGRESS ", JSON.stringify({"checks":checks,"failures":failures,"physical":"stage-one portal","later_clear":"method fixture after real jump","persistence":"isolated"}))
	game.queue_free()
	await process_frame
	quit(0 if failures == 0 else 1)
