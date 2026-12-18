extends SceneTree
## Rendered and headless: menu, actual keyboard, starter crowd and result.
const Sim = preload("res://scripts/race_sim.gd")
class Game:
	extends "res://scripts/main.gd"
	func _load_save() -> void: pass
	func _save() -> void: pass
	func _focus_lost() -> void: pass
	func _moment_directory() -> String: return ""

var game: Game
var out := ""
var checks := 0
var failures := 0


func _initialize() -> void: call_deferred("_run")


func check(ok: bool, label: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error(label)


func frames(count: int) -> void:
	for i in count: await process_frame


func shot(name: String) -> void:
	if out.is_empty(): return
	RenderingServer.force_draw(false)
	RenderingServer.force_draw(false)
	root.get_texture().get_image().save_png(out.path_join(name + ".png"))


func key(code: Key, down: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = code
	event.keycode = code
	event.pressed = down
	Input.parse_input_event(event)


func _run() -> void:
	if OS.get_cmdline_user_args().size(): out = OS.get_cmdline_user_args()[0]
	game = Game.new()
	root.add_child(game)
	await frames(12)
	shot("entries")
	var start := game.player.position
	var old_clock := game.elapsed
	game.hud.root_ui.get_node("Race").pressed.emit()
	await frames(8)
	var race := game.race
	check(race.state == "menu" and not game.world.visible and game.paused, "mode switch")
	shot("choose")
	race.fixed_seed = 45
	race.start_solo(500)
	await frames(18)
	check(race.sim.runners.size() == 500 and race.ui.roster_text.text.contains("499"), "500 lineup")
	check(race.crowd.shells.instance_count == 500, "full crowd")
	shot("grid")
	for i in 300:
		if race.countdown <= 0: break
		await process_frame
	check(race.countdown <= 0, "race countdown")
	key(KEY_W, true)
	key(KEY_SHIFT, true)
	await frames(12)
	key(KEY_SHIFT, false)
	check(race.sim.runners[0].spin > 0, "roll key works")
	key(KEY_F, true)
	await frames(5)
	key(KEY_F, false)
	check(race.sim.runners[0].shout > 0, "push key works")
	await frames(75)
	check(race.sim.runners[0].pos.z > 9, "advancing")
	shot("sprint")
	key(KEY_W, false)
	key(KEY_ESCAPE, true)
	await frames(3)
	key(KEY_ESCAPE, false)
	var t := race.sim.clock
	await frames(8)
	check(t == race.sim.clock and race.paused, "solo pause")
	race.replay()
	await frames(3)
	check(game.replay_active and not race.ui.visible, "gallery in pause")
	game._close_gallery()
	check(not game.hud.root_ui.visible and race.ui.visible, "return to race pause")
	race.show_menu()
	race.start_solo(2)
	await frames(12)
	shot("duo")
	for i in 300:
		if race.countdown <= 0: break
		await process_frame
	check(race.countdown <= 0, "duel countdown")
	print("Duel starting ", race.state, " ", race.paused, " ", race.countdown, " ", game.replay_active)
	var runner := race.sim.runners[0]
	var shots := 0
	for i in 3500:
		if race.state == "finished": break
		if i % 500 == 0: print("Duel status ", runner.pos, " ", race.state, " ", race.sim.clock)
		var z := runner.pos.z
		var x := 3.4 if z > 67 and z < 118 else (-3.5 if z > 125 and z < 175 else 0.0)
		var jump := (z > 75 and z < 77) or (z > 152 and z < 154) or (z > 45 and z < 46) or (z > 125 and z < 127) or (z > 186 and z < 188)
		if jump: race.act(Sim.JUMP)
		race.move = Vector2(clampf((x - runner.pos.x) * 0.4, -0.7, 0.7), 1)
		await process_frame
		if shots < 4 and z > [40.0, 76.8, 128.0, 210.0][shots]:
			shot("race%d" % shots)
			shots += 1
	check(race.state == "finished" and runner.place in [1, 2], "complete a duel")
	await frames(6)
	shot("result")
	race.retry()
	await frames(2)
	check(race.countdown > 0 and race.sim.finished == 0, "rematch")
	race.exit_race()
	check(game.race == null and game.world.visible and game.camera.current and not game.paused, "restored")
	check(game.player.position == start and game.elapsed == old_clock, "no overwriting the original round")
	await frames(4)
	print("GODOT_RACE_SESSION ", {"checks":checks, "failures":failures})
	quit(int(failures != 0))
