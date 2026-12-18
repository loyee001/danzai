extends SceneTree
## Use the normal headless clock, without --fixed-fps. The Vorbis mixer
## consumes samples in real time, including on the dummy audio driver.

class TestGame:
	extends "res://scripts/main.gd"
	func _load_save() -> void: pass
	func _save() -> void: pass

var game: TestGame
var failures: Array[String] = []


func _initialize() -> void:
	call_deferred("_run")


func check(ok: bool, message: String) -> void:
	if not ok:
		failures.append(message)
		push_error(message)


func _run() -> void:
	Engine.max_fps = 60
	game = TestGame.new()
	root.add_child(game)
	game.load_map(101)
	await process_frame
	# Depleted physical drops away from spawn. Only the ordinary one may return.
	var drops: Array = []
	for reward: bool in [false, true]:
		var data := {"gadget":"crate", "x":9, "y":0, "z":12, "amount":0, "baseAmount":2, "reward":reward}
		var drop: Dictionary = game.world.add_gadget(data)
		drop.available = false
		drop.node.hide()
		game.records.gadgets.append(drop)
		drops.append(drop)
	var bag: Dictionary = game.inventory.duplicate()
	game.hud.ad_button.pressed.emit()
	if not game.ad_active:
		push_error("Reward clip failed to start")
		quit(1)
		return
	var saved_time := game.elapsed
	var initial_player := game.reward_video
	game.start_ad()
	check(initial_player == game.reward_video, "Second click opened another video")
	check(game.paused and not game.hud.root_ui.visible, "Game must pause while watching")
	check(is_equal_approx(game.reward_video.player.volume, 1.0), "Clip should start with audio enabled")
	game.reward_video.sound_button.button_pressed = true
	check(is_zero_approx(game.reward_video.player.volume), "Mute button did not silence the clip")
	game.reward_video.sound_button.button_pressed = false
	check(is_equal_approx(game.reward_video.player.volume, 1.0), "Unmuting did not restore clip volume")
	for i in 600:
		if not game.ad_active or game.reward_video.player.stream_position > 7.0: break
		await process_frame
	check(game.ad_active and not drops[0].available, "Old six-second timer granted a reward")
	check(is_equal_approx(saved_time, game.elapsed), "Game clock advanced during playback")
	if game.ad_active:
		check(game.reward_video.player.stream_position > 7.0, "The decoder did not play past the old timer")
		print("AD_PROGRESS seconds=", game.reward_video.player.stream_position, " length=", game.reward_video.player.get_stream_length())
		game.reward_video.close_button.pressed.emit()
	check(not game.ad_active and not game.paused and not drops[0].available, "Closing early granted supplies or left the game stuck")
	await process_frame
	game.start_ad()
	game._focus_lost()
	check(not game.ad_active and game.paused and not drops[0].available, "Focus loss should cancel and stay paused")
	game.paused = false
	await process_frame
	game.start_ad()
	for i in 2400:
		if not game.ad_active: break
		await process_frame
	check(not game.ad_active and not game.paused and game.hud.root_ui.visible, "Completed video did not return to the game")
	check(drops[0].available and drops[0].node.visible and drops[0].data.amount == 2, "Ordinary supply was not restored")
	check(not drops[1].available and not drops[1].node.visible and drops[1].data.amount == 0, "Completion reward was duplicated")
	check(game.inventory == bag, "Reward must require walking to the pickup")
	game.queue_free()
	await process_frame
	print("REWARD_VIDEO failures=", failures.size())
	quit(0 if failures.is_empty() else 1)
