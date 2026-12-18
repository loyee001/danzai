extends SceneTree
## Inspect all finite courses and physically walk the movement-only opener.

const Growth = preload("res://scripts/growth_courses.gd")
const World = preload("res://scripts/world_builder.gd")
const Player = preload("res://scripts/egg_player.gd")
const Data = preload("res://scripts/course_data.gd")

class WalkHost:
	extends Node3D
	var paused: bool = false
	var mode: String = "challenge"
	var weather: int = 0
	var scene_time: float = 0
	var virtual_move: Vector2 = Vector2.ZERO
	var records: Dictionary = {}
	var inventory: Dictionary = {"jetpack":0,"crate":0,"grapple":0,"fish":0}
	func get_surface(id: int) -> Dictionary:
		return records.get("platforms", {}).get(id, {}).get("data", {})
	func on_jump_started(_id: int) -> void:
		pass
	func toast(_text: String) -> void:
		pass

var checks: int = 0
var failures: Array[String] = []

func _initialize() -> void:
	call_deferred("_run")

func verify(condition: bool, message: String) -> void:
	checks += 1
	if not condition:
		failures.append(message)
		push_error(message)

func frames(count: int) -> void:
	for i in count: await physics_frame
	await process_frame

func covers(platform: Dictionary, p: Vector3, margin: float = 0) -> bool:
	return absf(float(platform.x) - p.x) <= float(platform.w) * 0.5 - margin and absf(float(platform.z) - p.z) <= float(platform.d) * 0.5 - margin and absf(float(platform.y) - p.y) < 0.1

func _run() -> void:
	verify(Growth.COUNT == 1000, "Exactly one thousand cumulative stages")
	verify(Growth.STAGES.size() == 20, "Original twenty physical-key lessons remain intact")
	var commands: Array[String] = []
	var keys: Array[String] = []
	var signatures: Dictionary = {}
	var names: Dictionary = {}
	var geometries: Dictionary = {}
	var sampled_families: Dictionary = {}
	var sampled_deliveries: Dictionary = {}
	var host := WalkHost.new()
	root.add_child(host)
	var world := World.new()
	host.add_child(world)
	for n in range(1, Growth.COUNT + 1):
		var stage: Dictionary = Growth.spec(n)
		verify(not commands.has(str(stage.command)), "Stage %d adds a distinct ability" % n)
		if n <= 20: verify(not keys.has(str(stage.key)), "Stage %d adds a distinct physical key" % n)
		else: verify(str(stage.key) == "Q / 技能面板", "Later skills remain accessible without impossible keyboard requirements %d" % n)
		commands.append(str(stage.command))
		keys.append(str(stage.key))
		verify(Growth.unlock_level(str(stage.command)) == n, "Every skill has exactly one unlock level %d" % n)
		verify(int(stage.unlockLevel) == n, "Metadata level matches %d" % n)
		verify(not signatures.has(str(stage.signature)), "Unique functional effect/delivery signature %d" % n)
		verify(not names.has(str(stage.name)), "Unique descriptive ability name %d" % n)
		signatures[str(stage.signature)] = true
		names[str(stage.name)] = true
		if n <= 21 or n in [50,100,500,999,1000]:
			var allowed: Array[String] = Growth.unlocked(n)
			verify(allowed.size() == n and allowed == commands, "Exactly one retained ability added at %d" % n)
		var data: Dictionary = Growth.course(n)
		verify(str(data.id) == "growth-%02d" % n, "Growth ID has separate namespace %d" % n)
		verify(data.chunk.isLast and str(data.chunk.startDistanceMm) == "0", "Finite, non-streamed course %d" % n)
		verify(str(data.challenge.distanceMm).to_int() > 10000 and str(data.challenge.distanceMm).to_int() <= 280000, "Finite substantial distance %d" % n)
		verify(data.routeWaypoints.size() == data.platforms.size() and data.routeSegments.size() == data.platforms.size() - 1, "Route ledger matches every surface %d" % n)
		verify(data.get("signs", []).is_empty() and not data.has("tricks"), "No route spoilers or skip-to-finish tricks %d" % n)
		verify(not data.has("inventory"), "No automatic initial item bag %d" % n)
		var start: Dictionary = data.platforms[0]
		var end: Dictionary = data.platforms.back()
		verify(covers(start, Data.point(data.spawn), 1.0), "Safe movement-only spawn %d" % n)
		verify(covers(end, Data.point(data.finishPortal), 1.6), "Gate remains on a safe final platform %d" % n)
		verify(Data.point(data.finishPortal).distance_to(Data.point(data.spawn)) > 15, "No instant finish at load %d" % n)
		for p in data.platforms:
			verify(float(p.w) >= 4 and float(p.d) >= 8, "Stable native landing footprint %d/%d" % [n, int(p.id)])
			verify(is_finite(float(p.x)) and is_finite(float(p.y)) and is_finite(float(p.z)), "Finite native world coordinate %d/%d" % [n, int(p.id)])
		for pickup in data.gadgetPickups:
			verify(Growth.unlock_level(str(pickup.gadget)) <= n, "Supplies never reveal a still-locked tool %d" % n)
			verify(covers(data.platforms[int(pickup.platformId)], Data.point(pickup), 0.5), "Supply is physically reachable on source %d" % n)
		for segment in data.routeSegments:
			if not segment.has("requiredGadget"): continue
			var amount: int = 0
			for pickup in data.gadgetPickups:
				if str(pickup.id) in segment.pickupIds and str(pickup.gadget) == str(segment.requiredGadget): amount += int(pickup.amount)
			verify(amount >= int(segment.requiredAmount), "Required source supply is sufficient %d" % n)
			verify(bool(data.platforms[int(segment.from)].checkpoint), "Required supply can replenish from a real checkpoint %d" % n)
		var geometry: String = JSON.stringify(data.platforms)
		verify(not geometries.has(geometry), "Every course has its own geometry %d" % n)
		geometries[geometry] = true
		if n > 20:
			verify(data.growthLesson.primary == stage.primary and data.growthLesson.delivery == stage.delivery, "Lesson corresponds to its real new effect %d" % n)
			verify(data.monsters.size() > 0 and data.beans.size() >= 2, "New effects have actual training targets %d" % n)
			verify(data.monsters[0].training and float(data.monsters[0].trainingRespawnSeconds) == 10, "Practice target replenishes instead of permanently blocking learning %d" % n)
			verify(Data.point(data.monsters[0]).distance_to(Data.point(data.spawn)) >= 7.0, "Enemy cannot damage a still-loading spawn %d" % n)
			for bean in data.beans:
				verify(Data.point(bean).distance_to(Data.point(data.spawn)) >= 4.0, "Beans stay outside initial pickup radius %d" % n)
			if data.has("growthGoal"): verify(int(data.growthGoal.minScore) <= int(data.totalScore), "Score objective has sufficient natural beans %d" % n)
		var build_sample: bool = n <= 48 or n in [500,999,1000]
		if n > 20 and not sampled_deliveries.has(str(stage.delivery)): build_sample = true
		if build_sample:
			host.records = world.build(data)
			verify(host.records.platforms.size() == data.platforms.size(), "Sampled surfaces build as native colliders %d" % n)
			verify(host.records.portals.size() == 1 and str(host.records.portals[0].kind) == "finish", "Only actual final gate can end sampled course %d" % n)
			verify(host.records.gadgets.size() == data.gadgetPickups.size(), "Sampled item supply is a world object %d" % n)
			if n > 20:
				sampled_families[str(stage.primary)] = true
				sampled_deliveries[str(stage.delivery)] = true
			await frames(1)
	verify(signatures.size() == 1000 and names.size() == 1000, "All 1000 cards are unique rather than renamed duplicates")
	verify(sampled_families.size() == 28 and sampled_deliveries.size() == 9, "Native build samples cover all 28 effect families and all nine deliveries")
	for command in ["power_0000","power_0020","power_1001","power_21","power_+021","power_099x","nothing"]:
		verify(Growth.unlock_level(command) == 0, "Malformed or out-of-range skill never unlocks: " + command)
	var first: Dictionary = Growth.course(1)
	for key in ["gadgetPickups","shieldPickups","monsters","hazards","beans","walls"]:
		verify(first[key].is_empty(), "Movement-only first course has no " + key)
	for z in range(25):
		var supported: bool = false
		for p in first.platforms:
			if covers(p, Vector3(0, 0, z)): supported = true
		verify(supported, "First course remains continuous ground at %dm" % z)
	verify(Growth.unlocked(1) == ["move"], "First level excludes jumping and all special actions")
	verify(Growth.spec(2).command == "jump", "Only clearing the opener unlocks jumping")
	verify(float(Growth.course(5).platforms[1].y) > 4.0, "Crate lesson cannot be cleared by normal jump height")
	verify(float(Growth.course(6).platforms[1].z) > 20 and float(Growth.course(6).platforms[1].y) > 2.2, "Grapple lesson crosses a genuinely unreachable normal ledge")
	verify(float(Growth.course(7).platforms[1].y) > 8, "Jetpack lesson really has a high climb")
	verify(float(Growth.course(11).platforms[1].y) > 4, "Super-jump lesson needs more than normal jump height")
	verify(float(Growth.course(15).platforms[1].y) == 9, "Anti-gravity lesson has a nine-metre ascent")
	verify(Growth.course(16).growthGoal.minScore == 30 and Growth.course(16).totalScore == 30, "Magnet stage has a collectible score objective")
	verify(Growth.course(18).platforms.size() >= 5, "Space lesson has successive destinations rather than one finish skip")
	var data_copy: Dictionary = Growth.spec(1)
	data_copy.name = "changed"
	verify(Growth.spec(1).name != "changed", "Spec callers cannot mutate canonical definitions")
	# Stand a real capsule on all three contiguous native floor colliders. Only
	# ordinary analogue movement is applied; no jump, velocity or completion edits.
	host.records = world.build(first)
	var player := Player.new()
	host.add_child(player)
	player.setup(host)
	player.teleport(Data.point(first.spawn) + Vector3.UP * 0.03)
	await frames(4)
	verify(player.is_on_floor(), "Native opener capsule settles on the actual ground")
	host.virtual_move = Vector2(0, 0.7)
	var minimum_y: float = player.position.y
	var reached: bool = false
	for i in range(360):
		await frames(1)
		minimum_y = minf(minimum_y, player.position.y)
		if player.position.z >= 23.1:
			reached = true
			break
	host.virtual_move = Vector2.ZERO
	verify(reached, "Real walking reaches the opener's final gate without any unlocked action")
	verify(minimum_y > -0.02, "Movement-only traversal never falls through a hidden gap")
	verify(player.jump_buffer <= 0 and player.roll_remaining <= 0 and player.jetpack_remaining <= 0, "No jump, roll or flight was used during first-course traversal")
	print("GODOT_GROWTH_COURSES " + JSON.stringify({"checks":checks,"failures":failures.size(),"catalog":1000,"nativeBuildFamilies":sampled_families.size(),"nativeBuildDeliveries":sampled_deliveries.size(),"physicalTraversal":"movement-only first course","otherCourses":"all data; representative native collider audit"}))
	host.queue_free()
	await process_frame
	quit(0 if failures.is_empty() else 1)
