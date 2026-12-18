extends SceneTree
## Physical input through lesson 15, from the start and close to its lip. No
## teleports, height edits, artificial velocity or direct completion calls.
class TestGame:
	extends "res://scripts/main.gd"
	func _save() -> void: pass
	func _load_save() -> void: pass
	func _moment_directory() -> String: return ""

var game: TestGame
var checks := 0
var failures := 0
var hz := 60


func _initialize() -> void:
	call_deferred("_run")


func check(ok: bool, label: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(label)


func key(code: Key, pressed: bool) -> void:
	var event := InputEventKey.new()
	event.keycode = code
	event.physical_keycode = code
	event.pressed = pressed
	Input.parse_input_event(event)


func _run() -> void:
	game = TestGame.new()
	root.add_child(game)
	game.growth_best = 15
	for rate in [60, 30]:
		hz = rate
		Engine.physics_ticks_per_second = hz
		await attempt(0.0, 0.0)
		await attempt(5.8, 0.0)
		await attempt(0.0, 1.65)
	print("LADDER checks=%d failures=%d" % [checks, failures])
	quit(0 if failures == 0 else 1)


func attempt(runup: float, wait: float) -> void:
	game.load_growth(15)
	for i in 6: await physics_frame
	var tag := "%d Hz, runup %.1f, delay %.2f" % [hz, runup, wait]
	check(game.player.is_on_floor(), tag + " ground start")
	if runup > 0:
		game.virtual_move = Vector2(0, 1)
		for i in range(hz):
			await physics_frame
			if game.player.position.z >= runup: break
	key(KEY_K, true)
	await physics_frame
	key(KEY_K, false)
	for i in roundi(wait * hz): await physics_frame
	game.virtual_move = Vector2(0, 1)
	var peak := 0.0
	var landed := false
	for i in range(hz * 4):
		if game.player.position.z > 16: game.virtual_move = Vector2.ZERO
		await physics_frame
		peak = maxf(game.player.position.y, peak)
		if game.player.is_on_floor() and game.player.ground_id == 1:
			landed = true
			break
		if game.shatter != null: break
	game.virtual_move = Vector2.ZERO
	print(tag, " peak=", snappedf(peak, 0.01), " feet=", game.player.position, " landed=", landed)
	check(landed and absf(game.player.position.y - 9.0) < 0.05, tag + " one K reaches the top face at 9m")
	check(game.player.growth_powers.antigravity_uses == 1, tag + " costs only one use")
	check(game.growth_used_commands.has("antigravity"), tag + " K satisfies the lesson objective")
	if not landed: return
	for i in 4: await physics_frame
	check(game.checkpoint_id == 1, tag + " real upper checkpoint registered")
	game.virtual_move = Vector2(0, 1)
	for edge in [23.0, 43.0]:
		for i in range(hz * 4):
			if game.player.position.z >= edge - 0.44: break
			await physics_frame
		key(KEY_SPACE, true)
		await physics_frame
		key(KEY_SPACE, false)
	for i in range(hz * 3):
		await physics_frame
		if game.completed: break
	game.virtual_move = Vector2.ZERO
	check(game.completed and game.growth_best == 16, tag + " can walk and jump through the final portal")
	check(game.falls == 0, tag + " no death or auto-reset")
