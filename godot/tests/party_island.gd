extends SceneTree
class LocalGame:
	extends "res://scripts/main.gd"
	func _load_save() -> void: pass
	func _save() -> void: pass
	func _moment_directory() -> String: return ""
	func _focus_lost() -> void: pass

var game: LocalGame
var checks := 0
var failures := 0
var output := ""


func _initialize() -> void:
	call_deferred("_run")


func check(ok: bool, why: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(why + " at " + str(game.player.position))


func step(n: int) -> void:
	for i in n: await physics_frame


func shot(label: String) -> void:
	if output.is_empty(): return
	await process_frame
	RenderingServer.force_draw(false)
	root.get_texture().get_image().save_png(output.path_join(label + ".png"))


func key(code: Key, active: bool) -> void:
	var input := InputEventKey.new()
	input.keycode = code
	input.physical_keycode = code
	input.pressed = active
	Input.parse_input_event(input)


func _run() -> void:
	if OS.get_cmdline_user_args().size(): output = OS.get_cmdline_user_args()[0]
	game = LocalGame.new()
	root.add_child(game)
	game.inventory.crate = 4
	game._restore_rewards([{"id": 100, "gadget": "grapple", "amount": 1, "reward": true}])
	game.hud.island_entry.pressed.emit()
	await step(6)
	check(game.mode == "island" and game.hud.flight_keys.visible, "HUD island entry")
	check(game.inventory.crate == 0, "empty local bag")
	check(game.world.has_node("SkyLimit500m"), "solid ceiling")
	var previous: Array = game.level.gadgetPickups.duplicate(true)
	game.load_island(156)
	check(previous != game.level.gadgetPickups, "layout refreshed")
	check(game.records.gadgets.size() > 45 and game.records.shields.size() == 4, "abundant pickups")
	for rate in [60, 30]:
		Engine.physics_ticks_per_second = rate
		game.load_island(117)
		await step(10)
		if rate == 60: await shot("beach")
		game.virtual_move = Vector2.UP * -1
		var fastest := 0.0
		var icy := false
		var pickup: Dictionary
		for g in game.records.gadgets:
			if is_equal_approx(g.data.z, 3.4) and g.data.x == 0: pickup = g
		for i in 6 * rate:
			await physics_frame
			fastest = maxf(fastest, game.player.velocity.z)
			if game.get_surface(game.player.ground_id).get("type") == "ice":
				icy = true
				game.virtual_move = Vector2.ZERO
				if rate == 60: await shot("ice")
				await step(rate / 3)
				check(game.player.velocity.z > 6, "ice slides")
				break
		check(fastest > 11.5 and icy, "boost and ice traversal")
		check(not pickup.is_empty() and not pickup.available, "walk to collect")
		game.virtual_move = Vector2.DOWN
		await step(rate * 8)
		check(game.player.position.z >= 59.4 and game.player.position.z <= 59.51, "land boundary")
		game.virtual_move = Vector2.ZERO
		check(game.falls == 0 and game.shatter == null, "protected from ocean")
		for kind in game.inventory: check(game.inventory[kind] >= 1, "collected " + kind)
		check(game.reset_player(), "reset")
		await step(rate * 3)
		check(pickup.get("available", false), "island pickup returned")
		key(KEY_Q, true)
		await step(rate * 2)
		key(KEY_Q, false)
		await step(3)
		var level := game.player.position.y
		check(level > 25 and level < 60, "climb")
		await step(rate)
		check(absf(level - game.player.position.y) < 0.004, "hover")
		if rate == 60: await shot("rise")
		game.hud.flight_keys.get_child(0).button_down.emit()
		await step(rate * 16)
		check(absf(game.player.position.y - 500) < 0.01, "500m stop")
		check(game.hud.progress_label.text.contains("空气墙") and game.island.reached, "ceiling noticed")
		if rate == 60: await shot("sky")
		game.hud.flight_keys.get_child(0).button_up.emit()
		game.action("jetpack")
		await step(rate / 2)
		check(game.player.position.y <= 500.0, "no gadget bypass")
		key(KEY_B, true)
		await step(rate * 16)
		key(KEY_B, false)
		await step(8)
		check(game.player.is_on_floor() and not game.island.flying, "safe return")
		check(game.falls == 0 and game.shatter == null, "no impact on descent")
	game.load_growth(1)
	check(game.inventory.crate == 0, "no items leaked into growth")
	game.load_map(1)
	check(game.inventory.crate == 4 and game.inventory.fish == 0, "original bag restored")
	check(game._pending_rewards().size() == 1, "reward preserved")
	key(KEY_Q, true)
	await step(3)
	key(KEY_Q, false)
	check(game.weapon == 1, "ordinary weapon hotkey restored")
	print("GODOT_ISLAND ", {"checks": checks, "failures": failures})
	quit(int(failures != 0))
