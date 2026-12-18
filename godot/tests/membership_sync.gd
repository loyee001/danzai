extends SceneTree
## Exercises the production Main callbacks and gameplay methods natively.
## Only persistence destinations and browser/network transport are replaced.
## Completion checks call the real completion method; this is not a claim that
## a custom route has been physically traversed or browser transport was tested.

const Data = preload("res://scripts/course_data.gd")

class IsolatedGame:
	extends "res://scripts/main.gd"
	var test_save_path: String = ""
	var local_writes: int = 0
	var requests: Array[Dictionary] = []

	func _load_save() -> void:
		# Never read the player's existing user://progress.json.
		pass

	func _save_local() -> void:
		var file := FileAccess.open(test_save_path, FileAccess.WRITE)
		if file:
			file.store_string(JSON.stringify({"completed": completed_levels, "avatar": avatar, "weather": weather}))
			local_writes += 1

	func _member_request(kind: String, payload: Dictionary) -> void:
		requests.append({"kind": kind, "payload": payload.duplicate(true)})

var game: IsolatedGame
var checks: int = 0
var failures: Array[String] = []
var save_path: String = ""

func _initialize() -> void:
	call_deferred("_run")

func verify(condition: bool, message: String) -> void:
	checks += 1
	if not condition:
		failures.append(message)
		push_error(message)

func dispatch(payload: Dictionary) -> void:
	# This is the same one-element JSON callback shape JavaScriptBridge delivers.
	game._on_membership_event([JSON.stringify(payload)])

func saved_data() -> Dictionary:
	return Data.read_json(save_path)

func request_count(kind: String) -> int:
	var count: int = 0
	for request in game.requests:
		if request.kind == kind: count += 1
	return count

func event_count(kind: String) -> int:
	var count: int = 0
	for event in game.events:
		if event.get("type", "") == kind: count += 1
	return count

func reward_count() -> int:
	var count: int = 0
	for item in game.records.get("gadgets", []):
		if str(item.data.get("id", "")).begins_with("reward-"): count += 1
	return count

func _run() -> void:
	save_path = "user://membership-sync-%d.json" % Time.get_ticks_usec()
	game = IsolatedGame.new()
	game.test_save_path = save_path
	root.add_child(game)
	await physics_frame
	await process_frame
	game.paused = true
	verify(not game.level.is_empty(), "Real Main initializes native course geometry")
	verify(is_instance_valid(game.player) and is_instance_valid(game.world), "Real player and world exist")
	verify(game.completed_levels.is_empty(), "Test isolation never imports personal completion history")
	if game.level.is_empty() or not is_instance_valid(game.player):
		_finish()
		return

	var now: int = int(Time.get_unix_time_from_system())
	dispatch({"type": "status", "planId": "ai_svip", "user": "sync-fixture", "source": "test", "expiresAt": now + 3600,
		"capabilities": ["cloud_save", "stats", "premium_avatars", "advanced_avatars", "workshop", "ai_coach", "ai_maps"]})
	verify(game.membership.avatar_allowed(13), "Active AI SVIP unlocks advanced appearance")

	# A first login with no cloud data must upload the existing local history.
	game.completed_levels = {"C3": true, "DZ7": true}
	game.avatar = 2
	game.preferred_avatar = 2
	game.weather = 1
	game.player.set_avatar(2)
	game._apply_weather()
	var uploads_before: int = request_count("save")
	dispatch({"type": "cloud", "initial": true, "save": {}})
	var stored: Dictionary = saved_data()
	verify(stored.get("completed", {}) == {"C3": true, "DZ7": true}, "An empty first cloud preserves and persists local completions")
	verify(int(stored.get("avatar", -1)) == 2 and int(stored.get("weather", -1)) == 1, "An empty first cloud preserves local appearance and weather")
	verify(request_count("save") == uploads_before + 1, "An empty first cloud triggers one merged upload")
	var uploaded: Dictionary = game.requests.back().payload
	verify(uploaded.get("completed", {}) == stored.completed, "First upload contains the retained local completion history")

	# An account's first real cloud response restores preferences and merges wins.
	dispatch({"type": "cloud", "initial": true, "save": {"completed": {"C8": true, "DZ100": true, "C9": false}, "avatar": 13, "weather": 2}})
	stored = saved_data()
	verify(game.completed_levels.get("C3", false) and game.completed_levels.get("DZ7", false), "Cloud restore retains existing local completion keys")
	verify(game.completed_levels.get("C8", false) and game.completed_levels.get("DZ100", false), "Cloud restore merges completed challenges and eating maps")
	verify(not game.completed_levels.has("C9"), "A false cloud entry cannot create a completed level")
	verify(game.avatar == 13 and game.preferred_avatar == 13 and game.player.avatar_index == 13, "Initial cloud applies an allowed appearance to the real player")
	verify(game.weather == 2 and game.sky_particles.emitting, "Initial cloud applies weather to the real scene")
	verify(int(stored.get("avatar", -1)) == 13 and int(stored.get("weather", -1)) == 2, "Restored appearance and weather are written to isolated local storage")
	verify(stored.get("completed", {}) == game.completed_levels, "Merged cloud history is written to isolated local storage")
	verify(request_count("save") == uploads_before + 2, "Initial nonempty restore triggers exactly one merged upload")
	verify(game.requests.back().payload.get("completed", {}) == game.completed_levels, "Merged upload contains both local and cloud completions")

	# Periodic refresh must not roll back preferences the player changed meanwhile.
	game.avatar = 4
	game.preferred_avatar = 4
	game.weather = 3
	game.player.set_avatar(4)
	game._apply_weather()
	var writes_before: int = game.local_writes
	uploads_before = request_count("save")
	dispatch({"type": "cloud", "initial": false, "save": {"completed": {"C20": true, "C3": false}, "avatar": 8, "weather": 0}})
	stored = saved_data()
	verify(game.avatar == 4 and game.preferred_avatar == 4 and game.player.avatar_index == 4, "Periodic cloud refresh keeps the current appearance preference")
	verify(game.weather == 3 and not game.sky_particles.emitting, "Periodic cloud refresh keeps the current weather preference")
	verify(game.completed_levels.get("C20", false) and game.completed_levels.get("C3", false), "Periodic refresh merges wins without deleting a local win")
	verify(int(stored.get("avatar", -1)) == 4 and int(stored.get("weather", -1)) == 3 and stored.completed.get("C20", false), "Periodic refresh persists merged wins and current preferences locally")
	verify(game.local_writes == writes_before + 1, "Periodic refresh writes a local snapshot once")
	verify(request_count("save") == uploads_before, "Periodic refresh does not create an upload feedback loop")

	# Expired membership cannot re-enable premium rendering through an old save.
	game.avatar = 13
	game.preferred_avatar = 13
	game.player.set_avatar(13)
	dispatch({"type": "status", "planId": "ai_svip", "source": "test", "expiresAt": now - 1,
		"capabilities": ["cloud_save", "premium_avatars", "advanced_avatars"]})
	verify(game.avatar == 0 and game.player.avatar_index == 0, "Expired membership immediately removes an advanced appearance")
	verify(not game.membership.avatar_allowed(8) and not game.membership.avatar_allowed(13), "Expired capabilities cannot unlock paid appearances")
	dispatch({"type": "cloud", "initial": true, "save": {"completed": {}, "avatar": 13, "weather": 4}})
	stored = saved_data()
	verify(game.avatar == 0 and game.player.avatar_index == 0 and int(stored.get("avatar", -1)) == 0, "Restoring an expired premium cloud appearance keeps the free fallback")
	verify(game.membership.avatars().size() == 8, "Every original free appearance remains available after expiry")

	# Load via the production map callback, then test actual completion isolation.
	var scene: Dictionary = Data.challenge(1).duplicate(true)
	scene.id = "custom-sync-fixture"
	scene.challenge.id = "custom-sync-fixture"
	scene.challenge.number = 0
	scene.challenge.name = "会员同步测试工坊"
	dispatch({"type": "map", "result": {"map": {"id": "sync-fixture", "name": "会员同步测试工坊", "data": scene, "published": false}}})
	verify(game.is_custom and game.custom_id == "sync-fixture" and game.challenge_number == 0, "Workshop API response installs through the real Main callback")
	verify(game.mode == "challenge" and not game.completed, "Custom load creates a playable uncompleted challenge")
	verify(reward_count() == 0, "Custom fixture starts without physical completion rewards")
	var completed_before: Dictionary = game.completed_levels.duplicate(true)
	var inventory_before: Dictionary = game.inventory.duplicate(true)
	var formal_events_before: int = event_count("completed")
	var custom_events_before: int = event_count("custom_completed")
	var network_events_before: int = request_count("event")
	uploads_before = request_count("save")
	writes_before = game.local_writes
	game.finish_level()
	game.finish_level()
	verify(game.completed and game.paused, "Custom completion finishes and pauses the real game")
	verify(event_count("custom_completed") == custom_events_before + 1, "Repeated gate completion records one custom completion event")
	verify(game.completed_levels == completed_before and event_count("completed") == formal_events_before, "Custom completion cannot add a formal clear or achievement")
	verify(reward_count() == 0 and game.inventory == inventory_before, "Custom completion grants neither physical rewards nor inventory")
	verify(request_count("event") == network_events_before and request_count("save") == uploads_before, "Custom completion sends neither formal statistics nor a progress upload")
	verify(game.local_writes == writes_before, "Custom completion cannot alter the local formal progress file")

	# Positive control: the same real method still rewards an official course.
	game.load_challenge(1)
	game.finish_level()
	verify(not game.is_custom and game.completed_levels.get("C1", false), "Official completion continues to record its formal course")
	verify(reward_count() == 4 and event_count("completed") == formal_events_before + 1, "Official completion still creates four real reward pickups and one event")
	verify(request_count("event") == network_events_before + 1 and request_count("save") == uploads_before + 1, "Official completion still calls the statistics and cloud-save transports")
	_finish()

func _finish() -> void:
	print("GODOT_MEMBERSHIP_SYNC " + JSON.stringify({"checks": checks, "failures": failures.size(), "persistence": "isolated temporary file", "transport": "captured", "gameplay": "production Main callbacks"}))
	if is_instance_valid(game): game.queue_free()
	await process_frame
	if not save_path.is_empty():
		DirAccess.remove_absolute(ProjectSettings.globalize_path(save_path))
	quit(0 if failures.is_empty() else 1)
