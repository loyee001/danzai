extends SceneTree
## Actual Main input and save transports, with isolated legacy/cloud fixtures.
## Late clear boundaries invoke the production method after marking a practiced
## skill; they do not claim physical traversal of 999 courses.

class IsolatedGame:
	extends "res://scripts/main.gd"
	var saved: Dictionary = {}
	var requests: Array[Dictionary] = []
	func _load_save() -> void:
		growth_best = 13 # Existing pre-expansion profile, no personal file access.
	func _save_local() -> void:
		saved = {"completed":completed_levels.duplicate(),"avatar":avatar,"weather":weather,"growthBest":growth_best,"growthSelected":growth_selected,"growthSlots":growth_slots.duplicate()}
	func _member_request(kind: String, payload: Dictionary) -> void:
		requests.append({"kind":kind,"payload":payload.duplicate(true)})

var game: IsolatedGame
var checks: int = 0
var failures: int = 0

func verify(condition: bool, message: String) -> void:
	checks += 1
	if not condition:
		failures += 1
		push_error(message)

func frames(count: int) -> void:
	for i in count: await physics_frame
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

func cloud(save: Dictionary, initial: bool = true) -> void:
	game._on_membership_event([JSON.stringify({"type":"cloud","initial":initial,"save":save})])

func event_count(kind: String) -> int:
	var count: int = 0
	for event in game.events:
		if str(event.get("type", "")) == kind: count += 1
	return count

func _initialize() -> void: call_deferred("run")

func run() -> void:
	game = IsolatedGame.new()
	root.add_child(game)
	await frames(4)
	verify(game.growth_best == 13, "Existing stage-thirteen profile survives the expansion")
	game.load_growth(1000)
	await frames(4)
	verify(game.growth_level == 13 and game.growth_best == 13, "Future URL/direct request remains locked to earned progress")
	verify(not game.growth_allows("power_0021"), "New recipes are unavailable in an old uncompleted profile")
	cloud({"growthBest":1000})
	verify(game.growth_best == 1000, "A separate seeded cloud fixture restores all earned late-stage access")
	game.load_growth(21)
	await frames(4)
	verify(game.growth_level == 21 and game.growth_known().size() == 21, "Expanded course installs with exactly its cumulative unlock set")
	verify(game.growth_selected == "power_0021" and game.growth_slots[0] == "power_0021", "The new lesson automatically selects and equips its current recipe")
	verify(not game.growth_select("power_0022") and not game.growth_bind_slot(2,"power_0022"), "Future recipes cannot be selected or bound even with later profile progress")
	verify(not game.player.action("power_0022"), "Direct player/virtual input cannot bypass the current-course skill lock")
	var start: Vector3 = game.player.position
	var remaining: int = game.player.growth_powers.advanced.remaining("power_0021")
	await press(KEY_Q)
	await frames(30)
	verify(game.growth_used_commands.has("power_0021"), "Actual Q keyboard input calls the successful-action practice hook")
	verify(game.player.position.y > start.y + 0.3 and game.player.position.z > start.z + 0.3, "Q recipe really performs its air-jump and forward impulse")
	verify(game.player.growth_powers.advanced.remaining("power_0021") == remaining - 1, "The actual Q cast consumes one recipe use")
	remaining = game.player.growth_powers.advanced.remaining("power_0021")
	await press(KEY_1)
	verify(game.player.growth_powers.advanced.remaining("power_0021") == remaining - 1, "Digit one actually casts its automatically equipped recipe")
	for slot in range(8):
		verify(game.growth_bind_slot(slot,"boost"), "All eight quick slots accept an already learned action %d" % slot)
		var before: bool = game.player.growth_powers.boost_active
		await press((KEY_1 + slot) as Key)
		verify(game.player.growth_powers.boost_active != before, "Real number key %d activates its equipped ability" % (slot + 1))
	verify(game.saved.growthSlots.size() == 8 and game.saved.growthSlots == game.growth_slots, "The local-save transport captures all eight equipped slots")
	verify(not game.requests.is_empty() and game.requests.back().payload.growthSlots == game.growth_slots, "Production cloud-save payload includes the eight-slot configuration")
	verify(not game.growth_bind_slot(8,"boost") and not game.growth_bind_slot(-1,"boost"), "Out-of-range quick slot positions are rejected")
	game.growth_select("power_0021")
	game.paused = true
	remaining = game.player.growth_powers.advanced.remaining("power_0021")
	var position_before: Vector3 = game.player.position
	await press(KEY_Q)
	await press(KEY_1)
	verify(game.player.growth_powers.advanced.remaining("power_0021") == remaining and game.player.position.is_equal_approx(position_before), "Pause blocks both selected and quick-slot casts as well as movement")
	game.paused = false
	game.hud._hide_modal()
	game.load_growth(1)
	await frames(3)
	verify(game.growth_selected.is_empty() and not game.growth_cast_slot(0) and not game.growth_cast_selected(), "A first-stage replay cannot cast advanced saved preferences")
	verify(not game.player.action("power_0021") and not game.growth_select("boost"), "Replay locks apply to both direct actions and selection")
	verify(not game.hud.growth_skill_scroll.visible, "Replaying the movement-only opener hides the advanced control strip")
	game.load_growth(20)
	await frames(3)
	game.growth_best = 20
	game.growth_note_action("shockwave")
	game.finish_level()
	verify(game.completed and game.growth_best == 21, "Completing old stage twenty unlocks the first expanded stage")
	game.finish_level()
	verify(game.growth_best == 21, "Repeated stage-twenty completion cannot unlock multiple levels")
	game.growth_best = 999
	game.load_growth(999)
	await frames(3)
	game.growth_note_action("power_0999")
	var clears: int = event_count("growth_completed")
	game.finish_level()
	verify(game.completed and game.growth_best == 1000, "The 999-to-1000 boundary unlocks exactly the final stage")
	game.finish_level()
	verify(event_count("growth_completed") == clears + 1, "Late repeated completion is idempotent")
	game.load_growth(1000)
	await frames(3)
	verify(game.growth_selected == "power_1000" and game.growth_known().size() == 1000, "The final course exposes all 1000 earned gameplay actions")
	cloud({"growthBest":1000,"growthSelected":"power_0040","growthSlots":["power_0040","power_0021"]})
	verify(game.growth_selected == "power_1000" and game.growth_slots[0] == "power_1000", "A late initial cloud response cannot replace the new lesson's automatic Q and first slot")
	verify(game.growth_slots[1] == "power_0021", "Other cloud quick slots still restore during a fresh advanced lesson")
	game.growth_note_action("power_1000")
	game.finish_level()
	verify(game.completed and game.growth_best == 1000 and int(game.saved.growthBest) == 1000, "Completing stage 1000 persists the cap and never creates stage 1001")
	game.load_challenge(1)
	await frames(3)
	var cloud_slots: Array[String] = ["power_0021","power_0022","power_0100","power_0200","power_0300","power_0500","power_0999","power_1000"]
	cloud({"growthBest":5000,"growthSelected":"power_0999","growthSlots":cloud_slots})
	verify(game.growth_best == 1000 and game.growth_selected == "power_0999", "Cloud restore clamps unlocks at 1000 while retaining a valid selected skill")
	verify(game.growth_slots == cloud_slots and game.saved.growthSlots == cloud_slots, "Initial cloud restore persists all eight valid quick slots")
	cloud({"growthBest":13,"growthSelected":"jump","growthSlots":["jump"]},false)
	verify(game.growth_best == 1000 and game.growth_slots == cloud_slots, "Periodic old-device refresh neither downgrades progress nor overwrites current preferences")
	verify(not game.growth_active and game.player.action("jump"), "Leaving the campaign preserves ordinary course controls")
	game.weapon = 0
	await press(KEY_Q)
	verify(game.weapon == 1, "Q returns to normal weapon switching outside the growth campaign")
	print("GODOT_GROWTH_THOUSAND_PROGRESS ",JSON.stringify({"checks":checks,"failures":failures,"input":"production Main physical keyboard dispatch","movement":"actual recipe 21","lateClears":"method boundary fixtures, not full traversal","persistence":"isolated save transports"}))
	game.queue_free()
	await process_frame
	quit(0 if failures == 0 else 1)
