extends SceneTree
## Three explicit short INITIAL fixtures test supply state transitions only.
## Initial inventory is part of each fixture; collection, consumption, respawn
## and cross-map carry are real runtime actions. No post-action result writes.

const Data = preload("res://scripts/course_data.gd")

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

func walk_to(target: Vector3) -> bool:
	var falls_before: int = game.falls
	for index in range(360):
		var delta: Vector2 = Vector2(target.x - game.player.position.x, target.z - game.player.position.z)
		if delta.length() < 0.13:
			game.virtual_move = Vector2.ZERO
			await frames(3)
			return true
		game.virtual_move = (delta * 0.65).limit_length(0.8)
		await frames(1)
		if game.falls != falls_before:
			game.virtual_move = Vector2.ZERO
			return false
	game.virtual_move = Vector2.ZERO
	return false

func fixture(kind: String, amount: int, reward: bool, required: bool, initial_bag: Dictionary) -> void:
	game.load_challenge(12)
	var data: Dictionary = game.level.duplicate(true)
	data.platforms = [{"id": 0, "x": 0, "y": 0, "z": 0, "w": 30, "d": 30, "type": "checkpoint", "checkpoint": true}]
	data.spawn = {"x": 0, "y": 0, "z": 0}
	data.spawnPlatform = 0
	data.routeWaypoints = [{"platformId": 0, "x": 0, "y": 0, "z": 0, "distance": 0}]
	data.routeSegments = [{"from": 0, "to": 1, "kind": kind, "requiredGadget": kind, "requiredAmount": amount, "pickupIds": ["supply-fixture"]}] if required else []
	data.gadgetPickups = [{"id": "supply-fixture", "x": 3, "y": 0, "z": 1, "gadget": kind, "amount": amount, "baseAmount": amount, "platformId": 0, "reward": reward, "required": required}]
	data.beans = []
	data.hazards = []
	data.monsters = []
	data.walls = []
	data.portals = []
	data.challengePortals = []
	data.grappleAnchors = []
	data.shieldPickups = []
	data.finishPortal = {"x": 0, "y": 8, "z": 60, "radius": 1}
	data.exitPortal = {"x": -40, "y": 0, "z": -40, "radius": 1}
	data.erase("tricks")
	game._install(data)
	# The only direct inventory setup: these are explicitly labelled initial
	# fixtures, not values fabricated after collection or consumption.
	game.inventory = initial_bag.duplicate(true)
	await frames(4)

func find_item(id: String) -> Dictionary:
	for item in game.records.get("gadgets", []):
		if str(item.data.get("id", "")) == id:
			return item
	return {}

func _run() -> void:
	game = TestGame.new()
	root.add_child(game)
	await frames(4)
	await required_supply()
	await carry_rewards()
	await full_bag_remainder()
	print("GODOT_SUPPLIES_REGRESSION " + JSON.stringify({"checks": checks, "failures": failures.size(), "cases": ["required supply after consumption/respawn", "pending rewards and bag across map load", "full-bag reward remainder"], "geometry": "explicit short initial fixtures", "persistence": "disabled"}))
	game.queue_free()
	await process_frame
	quit(0 if failures.is_empty() else 1)

func required_supply() -> void:
	await fixture("jetpack", 1, false, true, {"jetpack": 0, "crate": 0, "grapple": 0, "fish": 0})
	var item: Dictionary = find_item("supply-fixture")
	verify(int(game.inventory.jetpack) == 0 and int(item.data.amount) == 1, "Required fixture starts with a world pickup, not a free item")
	if not verify(await walk_to(Data.point(item.data)), "Physically approach required jetpack pickup"): return
	verify(int(game.inventory.jetpack) == 1 and int(item.data.amount) == 0 and not item.available, "Actual first pickup depletes the world amount")
	verify(game.player.action("jetpack"), "Actually use the collected required tool")
	verify(int(game.inventory.jetpack) == 0, "Tool use consumes one inventory item")
	await frames(6)
	verify(game.player.position.y > 0.1, "The collected jetpack really lifts the native player")
	game.respawn()
	verify(int(game.inventory.jetpack) == 0, "Respawn does not grant an item into the bag")
	verify(item.available and int(item.data.amount) == 1, "Respawn restores a positive pickup amount after complete consumption")
	game.respawn()
	game.respawn()
	verify(int(item.data.amount) == 1 and int(game.inventory.jetpack) == 0, "Repeated respawns neither stack supply amounts nor gift inventory")
	if not verify(await walk_to(Data.point(item.data)), "Physically approach the restored required supply"): return
	verify(int(game.inventory.jetpack) == 1 and int(item.data.amount) == 0, "Restored supply can actually be collected again")
	game.respawn()
	verify(not item.available and int(item.data.amount) == 0, "Having the required tool prevents an unnecessary extra refill")
	verify(game.player.action("jetpack"), "The physically recovered tool is usable")
	verify(int(game.inventory.jetpack) == 0, "Recovered tool is consumed normally")

func carry_rewards() -> void:
	await fixture("jetpack", 2, true, false, {"jetpack": 1, "crate": 3, "grapple": 0, "fish": 0})
	var item: Dictionary = find_item("supply-fixture")
	verify(item.available and int(item.data.amount) == 2, "Carry fixture starts with two unclaimed physical rewards")
	verify(int(game.inventory.jetpack) == 1 and int(game.inventory.crate) == 3, "Carry fixture has an explicit pre-existing bag")
	game.load_map(2)
	await frames(4)
	verify(game.mode == "arena" and game.map_number == 2, "Load an actual different eating map")
	verify(int(game.inventory.jetpack) == 1 and int(game.inventory.crate) == 3, "Changing maps preserves the bag without auto-granting rewards")
	item = find_item("supply-fixture")
	if not verify(not item.is_empty(), "Unclaimed reward appears physically in the destination map"): return
	verify(item.available and item.node.visible and int(item.data.amount) == 2 and bool(item.data.reward), "Pending reward amount and visibility survive crossing maps")
	if not verify(await walk_to(Data.point(item.data)), "Physically walk to the carried reward"): return
	verify(int(game.inventory.jetpack) == 3 and int(game.inventory.crate) == 3, "Carried reward is credited only after real pickup")
	verify(not item.available and int(item.data.amount) == 0, "Destination reward is depleted after pickup")

func full_bag_remainder() -> void:
	await fixture("crate", 2, true, false, {"jetpack": 0, "crate": 8, "grapple": 0, "fish": 0})
	var item: Dictionary = find_item("supply-fixture")
	verify(int(game.inventory.crate) == 8 and int(item.data.amount) == 2, "Partial-reward fixture starts with eight of nine slots filled")
	if not verify(await walk_to(Data.point(item.data)), "Physically approach a two-crate reward with only one free slot"): return
	verify(int(game.inventory.crate) == 9, "Pickup fills only the one free slot")
	verify(item.available and item.node.visible and int(item.data.amount) == 1, "The uncollected one-crate remainder stays physically available")
	await frames(8)
	verify(int(game.inventory.crate) == 9 and int(item.data.amount) == 1, "Standing on a full bag cannot delete the remainder")
	verify(game.player.action("crate"), "Actually place one collected crate to free a bag slot")
	verify(game.crates.size() == 1 and int(game.inventory.crate) == 8, "A real crate body is created and the bag is consumed")
	await frames(3)
	verify(int(game.inventory.crate) == 9 and int(item.data.amount) == 0 and not item.available, "The remaining reward is picked up after a real slot becomes free")
