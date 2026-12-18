extends SceneTree
## Actual production player, world colliders and 980 executable recipe dispatches.
const Player = preload("res://scripts/egg_player.gd")
const World = preload("res://scripts/world_builder.gd")
const Catalog = preload("res://scripts/growth_catalog.gd")

class Host:
	extends Node3D
	var paused: bool = false
	var growth_active: bool = true
	var growth_level: int = 1000
	var mode: String = "challenge"
	var weather: int = 0
	var scene_time: float = 0
	var virtual_move := Vector2.ZERO
	var world: Node3D
	var records: Dictionary = {}
	var level: Dictionary = {}
	var checkpoint := Vector3.ZERO
	var checkpoint_id: int = 0
	var noted: Dictionary = {}
	func growth_allows(command: String) -> bool:
		return Catalog.unlock_level(command) > 0 and Catalog.unlock_level(command) <= growth_level
	func growth_note_action(command: String) -> void: noted[command] = true
	func toast(_message: String) -> void: pass
	func get_surface(_id: int) -> Dictionary: return {"type":"plain"}
	func on_jump_started(_id: int) -> void: pass
	func _damage_enemy(enemy: Dictionary, damage: int) -> void:
		enemy.hp = int(enemy.hp) - damage
		if int(enemy.hp) <= 0: _defeat(enemy)
	func _defeat(enemy: Dictionary) -> void:
		enemy.available = false
		enemy.node.visible = false
		enemy.body.collision_layer = 0

var host: Host
var player: CharacterBody3D
var advanced: RefCounted
var checks: int = 0
var failures: int = 0
var seen_effects: Dictionary = {}
var seen_deliveries: Dictionary = {}

func _initialize() -> void: call_deferred("run")
func verify(value: bool, message: String) -> void:
	checks += 1
	if not value:
		failures += 1
		push_error(message)

func frames(count: int) -> void:
	for i in count: await physics_frame
	await process_frame

func reset_fixture() -> void:
	host.paused = false
	host.growth_active = true
	host.growth_level = 1000
	host.virtual_move = Vector2.ZERO
	player.growth_powers.reset_stage()
	player.teleport(Vector3(0,0.07,0))
	player.facing = Vector3.BACK
	player.ground_id = 0
	player.health = 2
	player.shield = false
	for enemy in host.records.monsters:
		enemy.available = true
		enemy.hp = 10000
		enemy.node.visible = true
		enemy.node.position = Vector3(3,0,6)
		enemy.body.collision_layer = 1
	await frames(10)

func box(where: Vector3, size_value: Vector3) -> StaticBody3D:
	var body := StaticBody3D.new()
	body.position = where
	body.collision_layer = 1
	var shape := BoxShape3D.new()
	shape.size = size_value
	var collision := CollisionShape3D.new()
	collision.shape = shape
	body.add_child(collision)
	host.add_child(body)
	return body

func run() -> void:
	host = Host.new()
	root.add_child(host)
	host.world = World.new()
	host.world.label_font = load("res://assets/fonts/NotoSansSC.ttf")
	host.add_child(host.world)
	host.level = {"mode":"challenge","spawn":{"x":0,"y":0,"z":0},"platforms":[{"id":0,"x":0,"y":0,"z":0,"w":80,"d":80,"type":"plain"},{"id":1,"x":0,"y":0,"z":16,"w":8,"d":8,"type":"plain"}],"beans":[],"monsters":[{"id":1,"x":3,"y":0,"z":6,"hp":10000,"enemyName":"测试怪","speed":0}],"hazards":[],"gadgetPickups":[],"portals":[],"grappleAnchors":[],"bounds":{"minX":-40,"maxX":40,"minZ":-40,"maxZ":40}}
	host.records = host.world.build(host.level)
	player = Player.new()
	host.add_child(player)
	player.setup(host)
	advanced = player.growth_powers.advanced
	await reset_fixture()
	verify(player.is_on_floor(), "Production capsule stands on real fixture floor")
	host.growth_level = 20
	verify(not player.action("power_0021"), "Future recipe cannot bypass the stage lock")
	host.growth_level = 1000
	verify(not player.action("power_1001"), "Out-of-catalog command is rejected")
	verify(player.action("power_0021"), "Real player dispatches the first advanced recipe")
	verify(host.noted.has("power_0021") and advanced.remaining("power_0021") == 2, "Successful cast records practice and spends exactly one use")
	verify(advanced.job_count() == 1, "Paired ability queues a genuinely delayed secondary")
	verify(not "forward_impulse" in advanced.last_effects, "Secondary is not applied in the primary frame")
	advanced.tick(0.36)
	verify("forward_impulse" in advanced.last_effects, "Secondary actually executes after 0.35 game seconds")
	player.teleport(Vector3(0,0.07,0))
	verify(advanced.remaining("power_0021") == 2, "Teleport cancels motion without refunding a cast")
	verify(player.action("power_0021") and player.action("power_0021"), "Remaining per-stage uses work")
	verify(not player.action("power_0021"), "Fourth use is rejected")
	await reset_fixture()
	advanced._effect("forward_impulse", player.position, Vector3.BACK)
	await frames(15)
	verify(player.position.z > 3.0, "Forward impulse causes actual CharacterBody movement")
	await reset_fixture()
	advanced._effect("sidestep", player.position, Vector3.BACK)
	await frames(12)
	verify(absf(player.position.x) > 1.3, "Sidestep moves sideways through the native controller")
	await reset_fixture()
	var wall := box(Vector3(0,1.5,2.8), Vector3(10,3,0.5))
	await frames(2)
	advanced._effect("forward_impulse", player.position, Vector3.BACK)
	await frames(25)
	verify(player.position.z < 2.2, "Impulse still collides with an actual wall")
	wall.queue_free()
	await frames(2)
	await reset_fixture()
	player.teleport(Vector3(0,4,0))
	advanced._effect("hover", player.position, Vector3.BACK)
	await frames(24)
	verify(player.position.y > 3.9, "Hover genuinely suspends falling")
	await reset_fixture()
	player.teleport(Vector3(0,6,0))
	player.velocity.y = -8
	advanced._effect("slowfall", player.position, Vector3.BACK)
	await frames(24)
	verify(player.velocity.y >= -2.01 and player.position.y > 5.1, "Slowfall changes gravity and limits descent")
	await reset_fixture()
	advanced._effect("air_jump", player.position, Vector3.BACK)
	await frames(10)
	verify(player.position.y > 1.0, "Air-step actually launches the capsule")
	await reset_fixture()
	advanced._effect("blink", player.position, Vector3.BACK)
	verify(player.position.z > 15.9, "Blink arrives on a validated forward platform")
	await reset_fixture()
	advanced.tick(0.7)
	player.teleport(Vector3(7,0.07,0))
	advanced._effect("rewind", player.position, Vector3.BACK)
	verify(absf(player.position.x) < 0.2, "Rewind uses the captured safe position")
	await reset_fixture()
	advanced._effect("shield", player.position, Vector3.BACK)
	verify(player.shield, "Shield has a real protection flag")
	player.health = 1
	advanced._effect("heal", player.position, Vector3.BACK)
	verify(player.health == 2, "Healing updates actual player health")
	advanced._effect("anchor", player.position, Vector3.BACK)
	verify(host.checkpoint.distance_to(Vector3(0,0.05,0)) < 0.01, "Anchor updates respawn to the permanent platform centre")
	var anchor_before: Vector3 = host.checkpoint
	player.ground_id = 2000001
	verify(not advanced._record_anchor() and host.checkpoint == anchor_before, "Temporary constructs cannot become permanent respawn points")
	player.ground_id = 98765
	verify(not advanced._record_anchor() and host.checkpoint == anchor_before, "Stale or missing ground cannot overwrite a safe checkpoint")
	player.ground_id = 0
	advanced._effect("freeze", player.position, Vector3.BACK)
	verify(player.growth_powers.freeze_remaining >= 3.5, "Freeze feeds the existing world freeze mechanism")
	advanced._effect("slow_enemies", player.position, Vector3.BACK)
	verify(is_equal_approx(advanced.enemy_speed_multiplier,0.4), "Slow field changes the main-loop speed factor")
	for effect in ["repel","pull","launch_enemies"]:
		await reset_fixture()
		var enemy: Dictionary = host.records.monsters[0]
		var before: Vector3 = enemy.node.position
		advanced._effect(effect, player.position, Vector3.BACK)
		verify(advanced.enemy_motion(enemy,0.12), effect + " controls a visible enemy")
		verify(enemy.node.position.distance_to(before) > 0.3, effect + " changes real enemy position")
	for effect in ["shock","chain_lightning"]:
		await reset_fixture()
		var enemy: Dictionary = host.records.monsters[0]
		var hp: int = enemy.hp
		advanced._effect(effect, player.position, Vector3.BACK)
		verify(int(enemy.hp) < hp, effect + " deals actual damage")
	await reset_fixture()
	var enemy: Dictionary = host.records.monsters[0]
	wall = box(Vector3(1.5,1.2,3.0), Vector3(8,2.4,0.5))
	await frames(2)
	var enemy_hp: int = enemy.hp
	advanced._effect("shock", player.position, Vector3.BACK)
	verify(int(enemy.hp) == enemy_hp, "Enemy damage does not cross an opaque wall")
	wall.queue_free()
	await frames(2)
	await reset_fixture()
	advanced._effect("shrink", player.position, Vector3.BACK)
	var appearance: Node3D = player.get_node("EggAppearance")
	verify(appearance.scale.x < 0.6, "Mini form really scales the capsule and appearance")
	var roof := box(Vector3(0,1.1,0),Vector3(5,0.2,5))
	await frames(2)
	advanced.tick(7.1)
	verify(appearance.scale.x < 0.6, "Mini expiry does not expand into a low ceiling")
	roof.queue_free()
	await frames(2)
	advanced.tick(0.5)
	verify(is_equal_approx(appearance.scale.x,1.0), "Mini form safely restores once space is clear")
	await reset_fixture()
	roof = box(Vector3(0,1.6,0),Vector3(5,0.2,5))
	await frames(2)
	advanced._effect("giant", player.position, Vector3.BACK)
	verify(appearance.scale.x < 1.1, "Giant form cannot expand into a ceiling")
	roof.queue_free()
	await frames(2)
	advanced.tick(0.8)
	verify(appearance.scale.x > 1.3 and advanced.attack_range_bonus > 0, "A giant field grows safely when space opens")
	for effect in ["bridge","stairs","wall","bounce_pad","lift"]:
		await reset_fixture()
		verify(advanced._effect(effect, player.position, Vector3.BACK), effect + " constructs successfully")
		verify(advanced.object_count() > 0, effect + " produces a world object")
		var body: Node = advanced._objects[0].node
		verify(body is StaticBody3D and body.collision_layer == 1, effect + " has an actual collidable body")
		if effect == "lift":
			var initial_y: float = body.position.y
			advanced.tick(1.0)
			verify(body.position.y > initial_y + 2.0, "Lift physically raises its collider")
	await reset_fixture()
	advanced._effect("wind_field",player.position,Vector3.BACK)
	advanced.tick(0.1)
	verify(advanced.wind_velocity.length() > 4.0, "Wind field has a real movement force")
	advanced._effect("magnet",player.position,Vector3.BACK)
	verify(advanced.magnet_radius == 8.0, "Advanced magnet exposes the larger collection radius")
	host.world._bean({"id":"trap","x":2,"y":0.7,"z":3,"value":-10,"radius":0.6})
	advanced._effect("bean_convert",player.position,Vector3.BACK)
	verify(int(host.records.beans.back().data.value) == 5 and host.records.beans.back().data.effect == "normal", "Trap conversion replaces the actual bean and score value")
	var bean_count: int = host.records.beans.size()
	advanced._effect("bean_seed",player.position,Vector3.BACK)
	verify(host.records.beans.size() == bean_count + 4, "Seeding creates four genuinely collectable positive beans")
	await reset_fixture()
	advanced._effect("hover",player.position,Vector3.BACK)
	var duration: float = advanced.hover_remaining
	host.paused = true
	advanced.tick(5)
	verify(advanced.hover_remaining == duration, "Paused ability durations do not elapse")
	host.paused = false
	for n in range(21,1001):
		player.growth_powers.reset_stage()
		player.teleport(Vector3(0,0.07,0))
		player.ground_id = 0
		player.health = 2
		player.shield = false
		var spec: Dictionary = Catalog.spec(n)
		verify(player.action(str(spec.command)), "Executable recipe %d dispatches" % n)
		verify(advanced.remaining(str(spec.command)) == 2, "Recipe %d owns an independent use counter" % n)
		verify(advanced.object_count() <= 40 and advanced.job_count() <= 64, "Recipe %d stays within object/job bounds" % n)
		advanced.tick(0.36)
		for effect in advanced.last_effects: seen_effects[effect] = true
		seen_deliveries[str(spec.delivery)] = true
		if n % 4 == 0: await frames(1)
	verify(seen_effects.size() == 28, "All 28 real effect handlers were reached by catalog recipes")
	verify(seen_deliveries.size() == 9, "All nine release dispatch modes are executable")
	await reset_fixture()
	for i in 100: advanced._effect("bridge",player.position,Vector3.BACK)
	verify(advanced.object_count() <= 40, "Repeated construction never exceeds the object cap")
	for i in 100: advanced._schedule("shield",player.position,Vector3.BACK,3)
	verify(advanced.job_count() == 64, "Delayed effects enforce the schedule cap")
	advanced.tick(20)
	verify(advanced.object_count() <= 40 and advanced.job_count() == 0, "Expired constructs and scheduled work are bounded and cleaned")
	host.growth_active = false
	player.growth_powers.tick(0.1)
	verify(advanced.object_count() == 0 and advanced.job_count() == 0 and advanced.attack_range_bonus == 0 and advanced.magnet_radius == 0, "Leaving the campaign removes all advanced effects")
	print("GODOT_GROWTH_ADVANCED ", JSON.stringify({"checks":checks,"failures":failures,"recipesExecuted":980,"effectHandlers":seen_effects.size(),"deliveryModes":seen_deliveries.size(),"physics":"real production CharacterBody3D, colliders and enemy/bean records"}))
	advanced = null
	host.queue_free()
	await process_frame
	quit(0 if failures == 0 else 1)
