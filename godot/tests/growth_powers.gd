extends SceneTree
## Runs the production CharacterBody3D against real floor/wall collisions.

const Player = preload("res://scripts/egg_player.gd")
const POWER_COMMANDS: Array[String] = ["jump", "roll", "dive", "crate", "grapple", "jetpack", "fish", "boost", "super_jump", "glide", "dash", "freeze", "antigravity", "magnet", "barrier", "space", "bounce", "shockwave"]

class TestHost:
	extends Node3D
	var paused: bool = false
	var growth_active: bool = true
	var growth_level: int = 1
	var mode: String = "challenge"
	var weather: int = 0
	var scene_time: float = 0.0
	var virtual_move := Vector2.ZERO
	var inventory: Dictionary = {"crate":9,"grapple":9,"jetpack":9,"fish":9}
	var level: Dictionary = {"platforms":[]}
	var records: Dictionary = {"monsters":[]}
	var noted: Array[String] = []
	var messages: Array[String] = []
	var world: Node3D
	func growth_allows(command: String) -> bool:
		return growth_level >= 20 or command == "move"
	func growth_note_action(command: String) -> void:
		noted.append(command)
	func toast(message: String) -> void:
		messages.append(message)
	func get_surface(_id: int) -> Dictionary:
		return {"type":"plain"}
	func on_jump_started(_id: int) -> void:
		pass
	func consume_item(kind: String) -> bool:
		inventory[kind] -= 1
		return true
	func add_crate(_bottom: Vector3) -> bool:
		return true
	func grapple_target(_origin: Vector3, _direction: Vector3, _reach: float) -> Dictionary:
		return {}
	func fish_attack(_origin: Vector3, _direction: Vector3) -> bool:
		return true
	func _defeat(enemy: Dictionary) -> void:
		enemy.available = false
		enemy.node.visible = false
		enemy.body.collision_layer = 0

var host: TestHost
var player: CharacterBody3D
var checks: int = 0
var failures: Array[String] = []

func _initialize() -> void:
	call_deferred("run")

func verify(condition: bool, message: String) -> void:
	checks += 1
	if not condition:
		failures.append(message)
		push_error(message)

func frames(count: int) -> void:
	for index in count: await physics_frame
	await process_frame

func box(position: Vector3, size: Vector3, id: int = -1) -> StaticBody3D:
	var body := StaticBody3D.new()
	body.position = position
	body.collision_layer = 1
	if id >= 0: body.set_meta("platform_id", id)
	var collider := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = size
	collider.shape = shape
	body.add_child(collider)
	host.add_child(body)
	return body

func reset_fixture(where: Vector3 = Vector3(0, 0.08, -15)) -> void:
	host.paused = false
	host.virtual_move = Vector2.ZERO
	player.growth_powers.reset_stage()
	player.teleport(where)
	player.facing = Vector3.FORWARD * -1
	await frames(12)

func jump_peak(command: String) -> float:
	await reset_fixture()
	var start: float = player.position.y
	verify(player.is_on_floor(), command + " starts on actual floor")
	verify(player.action(command), command + " starts")
	var peak: float = start
	for index in 90:
		await physics_frame
		peak = maxf(peak, player.position.y)
	await process_frame
	return peak - start

func run() -> void:
	host = TestHost.new()
	root.add_child(host)
	host.world = host
	box(Vector3(0, -0.5, 0), Vector3(90, 1, 90), 0)
	player = Player.new()
	host.add_child(player)
	player.setup(host)
	await reset_fixture()
	verify(player.is_on_floor(), "Fixture uses real CharacterBody floor contact")
	var bag_before: Dictionary = host.inventory.duplicate()
	for command in POWER_COMMANDS:
		verify(not player.action(command), "First course locks " + command + " through the action API")
	verify(host.inventory == bag_before, "Locked gadgets consume no collected inventory")
	verify(host.noted.is_empty(), "Locked abilities never record a successful unlock action")
	var key := InputEventKey.new()
	key.physical_keycode = KEY_SPACE
	key.keycode = KEY_SPACE
	key.pressed = true
	Input.parse_input_event(key)
	await frames(8)
	verify(player.position.y < 0.08 and player.jump_buffer == 0, "Keyboard Space cannot bypass first-course lock")
	key.pressed = false
	Input.parse_input_event(key)
	var before: Vector3 = player.position
	host.virtual_move = Vector2(0, 1)
	await frames(20)
	host.virtual_move = Vector2.ZERO
	verify(player.position.z > before.z + 1.4, "Movement alone remains usable in course one")

	host.growth_level = 20
	await reset_fixture()
	before = player.position
	host.virtual_move = Vector2(0, 1)
	await frames(30)
	var normal_distance: float = player.position.z - before.z
	await reset_fixture()
	verify(player.action("boost"), "Boost starts after unlocking")
	host.virtual_move = Vector2(0, 1)
	before = player.position
	await frames(30)
	var fast_distance: float = player.position.z - before.z
	verify(fast_distance > normal_distance * 1.45, "Boost genuinely increases physical distance by about 1.6x")
	verify(host.noted.has("boost"), "Successful new abilities notify campaign progress")
	host.virtual_move = Vector2.ZERO
	var normal_peak: float = await jump_peak("jump")
	var super_peak: float = await jump_peak("super_jump")
	verify(normal_peak > 1.8 and super_peak > 4.5 and super_peak > normal_peak * 1.9, "Super jump reaches a genuinely higher physical peak")

	await reset_fixture(Vector3(0, 12, -15))
	player.velocity.y = -8
	before = player.position
	await frames(25)
	var normal_fall: float = before.y - player.position.y
	await reset_fixture(Vector3(0, 12, -15))
	player.velocity.y = -8
	verify(player.action("glide"), "Glide toggles on")
	before = player.position
	await frames(25)
	verify(player.velocity.y >= -3.01, "Glide caps physical falling speed")
	verify(before.y - player.position.y < normal_fall * 0.45, "Glide reduces actual falling distance")
	verify(not player.action("super_jump"), "Super jump cannot repeatedly jump in mid-air")

	await reset_fixture(Vector3(0, 0.1, 0))
	var wall: StaticBody3D = box(Vector3(0, 2, 3), Vector3(8, 4, 0.5))
	await frames(3)
	verify(player.action("dash"), "Dash starts")
	await frames(20)
	verify(player.position.z > 1.0 and player.position.z < 2.4, "Fast dash moves but cannot tunnel through a real wall")
	wall.queue_free()
	await frames(3)
	await reset_fixture(Vector3(0, 2, 0))
	verify(player.action("dash"), "Air dash starts")
	verify(not player.action("dash"), "Air dash cannot be repeated before landing")

	await reset_fixture()
	verify(player.action("freeze"), "Freeze begins")
	var frozen_time: float = player.growth_powers.freeze_remaining
	host.paused = true
	await frames(12)
	verify(is_equal_approx(player.growth_powers.freeze_remaining, frozen_time), "Pause does not spend freeze duration")
	host.paused = false
	await frames(8)
	verify(player.growth_powers.freeze_remaining < frozen_time, "Freeze duration ticks during play")
	verify(not player.action("freeze") and player.growth_powers.freeze_uses == 0, "Freeze cannot be replenished by spamming its key")

	await reset_fixture()
	verify(player.action("antigravity"), "Antigravity starts")
	var start_height: float = player.position.y
	var highest: float = start_height
	for index in 170:
		await physics_frame
		highest = maxf(highest, player.position.y)
	await process_frame
	verify(highest > start_height + 7.7 and highest <= start_height + 8.15, "Antigravity raises the native body and respects the eight-metre ceiling")
	var anti_uses: int = player.growth_powers.antigravity_uses
	player.teleport(Vector3(0, 0.1, 0))
	verify(player.growth_powers.antigravity_remaining == 0 and player.growth_powers.antigravity_uses == anti_uses, "Teleport clears lift without refunding its per-course use")
	verify(player.action("magnet") and player.growth_powers.magnet_active, "Magnet has a real enabled state for the pickup host")
	verify(player.action("barrier") and player.shield, "Barrier equips the production one-hit shield")
	player.shield = false
	player.teleport(Vector3(0, 0.1, 0))
	verify(not player.action("barrier"), "Respawn/teleport cannot mint more barrier charges")

	await reset_fixture(Vector3(0, 0.1, 0))
	player.ground_id = 0
	host.level.platforms = [
		{"id":0,"x":0,"y":0,"z":0,"w":8,"d":8,"type":"plain"},
		{"id":1,"x":0,"y":0,"z":5,"w":6,"d":6,"type":"collapse"},
		{"id":2,"x":0,"y":0,"z":-5,"w":6,"d":6,"type":"plain"},
		{"id":3,"x":0,"y":0,"z":7,"w":0.5,"d":0.5,"type":"plain"},
		{"id":4,"x":0,"y":0,"z":10,"w":6,"d":6,"type":"plain"}]
	var target: Dictionary = player.growth_powers.space_target()
	verify(int(target.get("platform_id", -1)) == 4, "Space ignores current, collapsing, rear and undersized platforms")
	var blocked: StaticBody3D = box(Vector3(0, 1.5, 10), Vector3(3, 3, 3))
	await frames(3)
	verify(player.growth_powers.space_target().is_empty(), "Space refuses an occupied landing volume")
	verify(not player.action("space") and player.growth_powers.space_uses == 3, "Failed space lock does not consume a use")
	blocked.queue_free()
	await frames(3)
	verify(player.action("space"), "Space locks and teleports to a safe platform")
	verify(player.position.z > 9.8 and player.growth_powers.space_uses == 2, "Space physically moves the body and spends exactly one use")
	await frames(2)
	verify(player.get_node("GrowthAbilityGlow").visible, "Successful powers show an actual emissive ring")
	player.teleport(Vector3(0, 0.1, 0))
	verify(player.growth_powers.space_uses == 2, "Teleport does not refund the space use")

	await reset_fixture(Vector3(0, 0.1, 0))
	var enemy_node := Node3D.new()
	host.add_child(enemy_node)
	enemy_node.position = Vector3(0, 0, 3)
	var enemy_body: StaticBody3D = box(Vector3(0, 0.7, 3), Vector3(0.8, 1.4, 0.8))
	var enemy: Dictionary = {"available":true,"node":enemy_node,"body":enemy_body}
	host.records.monsters = [enemy]
	wall = box(Vector3(0, 1.5, 1.5), Vector3(4, 3, 0.4))
	await frames(3)
	verify(not player.action("shockwave") and enemy.available, "Shockwave does not defeat an enemy behind a real wall")
	wall.queue_free()
	await frames(3)
	verify(player.action("shockwave") and not enemy.available, "Shockwave defeats a visible enemy inside its radius")
	verify(player.growth_powers.shockwave_uses == 2, "Only the successful shockwave spends one use")
	verify(player.action("shockwave") and player.growth_powers.shockwave_uses == 1, "A cleared arena still permits learning the final key without a softlock")
	verify(player.action("bounce"), "Bounce toggles on")
	await frames(10)
	verify(player.position.y > 0.7, "Bounce causes an actual automatic upward movement")

	host.growth_active = false
	host.virtual_move = Vector2.ZERO
	await frames(2)
	verify(not player.growth_powers.boost_active and not player.growth_powers.magnet_active and not player.growth_powers.bounce_active, "Leaving campaign clears passive powers")
	verify(player.growth_powers.speed_multiplier() == 1.0, "Normal maps restore original walking speed")
	verify(not player.action("boost"), "Normal maps cannot activate campaign-only power")
	player.teleport(Vector3(20, 0.1, 0))
	await frames(12)
	verify(player.action("jump") and player.action("roll"), "Original normal-map controls stay available")
	print("GODOT_GROWTH_POWERS " + JSON.stringify({"checks":checks,"failures":failures.size(),"physics":"production CharacterBody3D against floor and wall","normalJumpPeak":normal_peak,"superJumpPeak":super_peak,"walkDistance":normal_distance,"boostDistance":fast_distance}))
	host.queue_free()
	await process_frame
	quit(0 if failures.is_empty() else 1)
