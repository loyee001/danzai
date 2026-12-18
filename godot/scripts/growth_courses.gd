extends RefCounted
## A finite, separate campaign: one newly usable ability per clear.

const Catalog = preload("res://scripts/growth_catalog.gd")
const COUNT: int = Catalog.COUNT
# Kept for the original physical-key lessons; use COUNT/spec for the full catalog.
const STAGES: Array[Dictionary] = Catalog.BASE_STAGES

const COLORS: Array[String] = ["#bce7cc", "#bfe5f8", "#f1d89b", "#d4c5f3", "#edc6a0", "#b0e4eb", "#f7c7b3", "#bce3d0", "#e4c2dc", "#f4df8d", "#cdbdf2", "#b4e9ed", "#f3c1ac", "#b7d2f2", "#dac2ed", "#c0ead1", "#b7ddf4", "#c3b5ed", "#edbde1", "#f3d898"]

static func spec(number: int) -> Dictionary:
	return Catalog.spec(number)

static func unlock_level(command: String) -> int:
	return Catalog.unlock_level(command)

static func unlocked(number: int) -> Array[String]:
	var result: Array[String] = []
	for i in clampi(number, 1, COUNT): result.append(str(spec(i + 1).command))
	return result

static func _platform(id: int, x: float, y: float, z: float, w: float = 8.0, d: float = 8.0, kind: String = "plain") -> Dictionary:
	return {"id":id, "x":x, "y":y, "z":z, "w":w, "d":d, "type":kind, "checkpoint":kind == "checkpoint"}

static func _layout(number: int) -> Array:
	if number > 20: return _advanced_layout(number)
	# x, height, forward, width, depth, material. Centres form the route ledger.
	match number:
		1: return [[0,0,0,10,12,"checkpoint"],[0,0,12,10,14,"plain"],[0,0,24,10,12,"plain"]]
		2: return [[0,0,0,10,10,"checkpoint"],[0,0,12,8,10,"plain"],[0,0,24,8,10,"plain"],[0,0,36,10,10,"plain"]]
		3: return [[0,0,0,10,12,"checkpoint"],[0,0,16,7,18,"collapse"],[0,0,34,7,16,"plain"],[0,0,50,10,14,"plain"]]
		4: return [[0,0,0,10,12,"checkpoint"],[0,0,17,8,12,"plain"],[2,0.6,34,8,12,"plain"],[0,0.6,51,10,14,"checkpoint"]]
		5: return [[0,0,0,12,12,"checkpoint"],[0,4.8,13,12,12,"checkpoint"],[0,4.8,25,10,12,"plain"],[0,4.8,38,10,12,"plain"]]
		6: return [[0,0,0,12,12,"checkpoint"],[0,2.6,24,12,12,"checkpoint"],[0,2.6,37,10,12,"plain"],[0,3.1,50,10,12,"plain"]]
		7: return [[0,0,0,12,12,"checkpoint"],[0,8.5,15,14,14,"checkpoint"],[2,8.5,31,10,14,"plain"],[0,8.5,47,12,14,"plain"]]
		8: return [[0,0,0,8,12,"checkpoint"],[0,0,15,4,20,"plain"],[0,0,34,10,20,"checkpoint"],[0,0,50,10,14,"plain"]]
		9: return [[0,0,0,8,12,"checkpoint"],[0,0,16,4,22,"plain"],[0,0,36,10,20,"checkpoint"],[0,0,54,10,16,"plain"]]
		10: return [[0,0,0,10,14,"checkpoint"],[0,0,20,6,28,"collapse"],[0,0,46,8,22,"ice"],[0,0,66,12,20,"checkpoint"]]
		11: return [[0,0,0,12,12,"checkpoint"],[0,4.3,14,12,12,"checkpoint"],[0,4.3,29,8,12,"plain"],[0,4.3,44,12,16,"checkpoint"]]
		12: return [[0,8,0,12,14,"checkpoint"],[0,0,36,14,20,"checkpoint"],[0,0,55,10,16,"ice"],[0,0,73,12,16,"plain"]]
		13: return [[0,0,0,12,14,"checkpoint"],[0,0,27,14,14,"checkpoint"],[3,0,47,12,18,"plain"],[0,0,67,12,18,"plain"]]
		14: return [[0,0,0,12,14,"checkpoint"],[0,0,18,7,24,"plain"],[0,0,42,7,24,"plain"],[0,0,64,12,22,"checkpoint"]]
		15: return [[0,0,0,12,14,"checkpoint"],[0,9,16,14,14,"checkpoint"],[0,9,34,10,18,"plain"],[0,9,54,12,18,"checkpoint"]]
		16: return [[0,0,0,10,14,"checkpoint"],[0,0,19,6,26,"plain"],[0,0,44,6,24,"plain"],[0,0,65,12,22,"checkpoint"]]
		17: return [[0,0,0,10,14,"checkpoint"],[0,0,20,5,28,"plain"],[0,0,48,5,28,"plain"],[0,0,72,12,20,"checkpoint"]]
		18: return [[0,0,0,10,12,"checkpoint"],[0,0,17,8,8,"checkpoint"],[0,0,34,8,8,"checkpoint"],[0,0,51,10,10,"checkpoint"],[0,0,65,10,14,"plain"]]
		19: return [[0,0,0,10,12,"checkpoint"],[0,0.5,13,7,10,"plain"],[2,1,26,7,10,"plain"],[-2,1.5,39,7,10,"checkpoint"],[0,2,52,7,10,"plain"],[0,2,66,12,14,"plain"]]
		_: return [[0,0,0,12,14,"checkpoint"],[0,0,18,7,22,"plain"],[2,1.5,38,8,14,"checkpoint"],[-2,1.5,57,8,16,"ice"],[0,3,77,9,16,"checkpoint"],[0,3,99,12,20,"plain"]]

static func _supply(data: Dictionary, kind: String, source: int, target: int, amount: int) -> void:
	var p: Dictionary = data.platforms[source]
	var pickup_id: String = "growth-%d-%s-%d" % [int(data.challenge.number), kind, source]
	data.gadgetPickups.append({"id":pickup_id, "gadget":kind, "platformId":p.id, "x":float(p.x) - 1.8, "y":p.y, "z":float(p.z) + 2.0, "amount":amount, "baseAmount":amount})
	for segment in data.routeSegments:
		if int(segment.from) == source and int(segment.to) == target:
			segment.requiredGadget = kind
			segment.requiredAmount = amount
			segment.pickupIds = [pickup_id]
			break

static func _enemy(data: Dictionary, id: int, z: float, hp: int, x: float = 0, platform_id: int = 1) -> void:
	var p: Dictionary = data.platforms[platform_id]
	data.monsters.append({"id":id, "x":x, "y":p.y, "z":z, "tier":mini(100, hp), "hp":hp, "shieldHP":0, "enemyName":"巡路怪", "color":"#86bda1", "speed":0.65, "patrol":[{"x":x,"y":p.y,"z":z - 0.3},{"x":x,"y":p.y,"z":z + 0.3}]})

static func _corridor(data: Dictionary, start: float, end: float, half_width: float = 2.1) -> void:
	var length: float = end - start
	for side in [-1, 1]:
		data.walls.append({"x":float(side) * half_width,"y":0,"z":(start + end) * 0.5,"w":0.35,"h":3.6,"d":length})
	data.walls.append({"x":0,"y":1.75,"z":(start + end) * 0.5,"w":half_width * 2 + 0.4,"h":0.4,"d":length})

static func course(number: int) -> Dictionary:
	var n: int = clampi(number, 1, COUNT)
	var stage: Dictionary = spec(n)
	var platforms: Array = []
	for row in _layout(n):
		platforms.append(_platform(platforms.size(), row[0], row[1], row[2], row[3], row[4], row[5]))
	var route: Array = []
	var segments: Array = []
	var distance: float = 0
	for i in platforms.size():
		var p: Dictionary = platforms[i]
		if i > 0:
			var prior: Dictionary = platforms[i - 1]
			distance += Vector3(float(p.x) - float(prior.x), float(p.y) - float(prior.y), float(p.z) - float(prior.z)).length()
			segments.append({"from":i - 1,"to":i,"kind":"walk" if n == 1 else "jump"})
		route.append({"platformId":p.id,"x":p.x,"y":p.y,"z":p.z,"distance":distance})
	var spawn: Dictionary = {"x":platforms[0].x,"y":platforms[0].y,"z":platforms[0].z}
	var last: Dictionary = platforms.back()
	var target_mm: int = int(round(distance * 1000))
	var data: Dictionary = {"id":"growth-%02d" % n,"name":stage.name,"mode":"challenge","world":"按键叠叠乐","enemyTier":1,"challenge":{"id":"growth-%02d" % n,"number":n,"name":stage.name,"theme":"growth","color":COLORS[(n - 1) % COLORS.size()],"distanceMm":str(target_mm),"distanceMeters":distance,"instruction":stage.description},"growthStage":n,"growthUnlock":stage,"chunk":{"index":0,"startDistanceMm":"0","targetDistanceMm":str(target_mm),"lengthMm":str(target_mm),"isLast":true},"spawn":spawn,"spawnPlatform":0,"platforms":platforms,"routeWaypoints":route,"routeSegments":segments,"routeSections":[],"routeLength":distance,"finishPortal":{"x":last.x,"y":last.y,"z":last.z,"platformId":last.id,"radius":1.0,"label":"第 %d / %d 关终点" % [n, COUNT]},"bounds":{"minX":-26,"maxX":26,"minZ":-12,"maxZ":float(last.z) + 16},"arena":{"grassColor":COLORS[(n - 1) % COLORS.size()],"edgeColor":"#819baf"},"beans":[],"totalBeans":0,"totalScore":0,"requiredScore":1,"gadgetPickups":[],"shieldPickups":[],"monsters":[],"hazards":[],"portals":[],"challengePortals":[],"grappleAnchors":[],"walls":[],"signs":[],"optionalRoutes":[],"decoyRoutes":[],"shortcutRoutes":[],"lavaZones":[]}
	match n:
		5: _supply(data, "crate", 0, 1, 4)
		6:
			_supply(data, "grapple", 0, 1, 2)
			data.grappleAnchors.append({"x":platforms[1].x,"y":platforms[1].y,"z":platforms[1].z,"platformId":1})
		7: _supply(data, "jetpack", 0, 1, 2)
		8:
			_supply(data, "fish", 0, 1, 3)
			_corridor(data, 7, 24)
			_enemy(data, 8001, 15, 12)
		9:
			_corridor(data, 7, 26)
			_enemy(data, 9001, 13, 3)
			_enemy(data, 9002, 22, 4)
		14:
			for z in [17.0, 30.0, 46.0]:
				data.hazards.append({"type":"sweeper","x":0,"y":0,"z":z,"w":6.0,"speed":2.5,"phase":0.15})
		15:
			# A solid riser lets a player holding forward slide up the front
			# face. A thin floating slab used to trap them underneath at 7.05m.
			platforms[1]["riserHeight"] = float(platforms[1].y) - float(spawn.y)
			data["antigravityLandingY"] = platforms[1].y
		16:
			data["growthGoal"] = {"minScore":30}
			for i in range(6):
				data.beans.append({"id":"growth-bean-%d" % i,"x":4.7 if i % 2 == 0 else -4.7,"y":1.0,"z":13.0 + i * 7.0,"value":5,"radius":0.65})
			data.totalBeans = 6
			data.totalScore = 30
			data.requiredScore = 30
		17:
			_enemy(data, 17001, 20, 30)
			_enemy(data, 17002, 47, 40, 0, 2)
			data.hazards.append({"type":"sweeper","x":0,"y":0,"z":36,"w":4.3,"speed":1.8})
		20:
			for offset in [-2.0, 0.0, 2.0]:
				_enemy(data, 20000 + int(offset + 2), 18 + offset * 0.35, 4, offset)
			data.hazards.append({"type":"sweeper","x":0,"y":1.5,"z":57,"w":6.0,"speed":1.2})
	if n > 20: _advanced_details(data, n)
	return data


static func _advanced_layout(number: int) -> Array:
	var index: int = number - 21
	var family: int = index % Catalog.EFFECTS.size()
	var variant: int = int(index / Catalog.EFFECTS.size())
	var count: int = 7 + int(index / 140)
	var forward_length: float = 72.0 + float(index) * 0.17
	var spacing: float = forward_length / float(count - 1)
	var rows: Array = [[0.0,0.0,0.0,16.0,20.0,"checkpoint"]]
	for i in range(1, count):
		var t: float = float(i) / float(count - 1)
		var x: float = 0.0
		match family % 7:
			0: x = sin(t * PI * 2.0) * 2.5
			1: x = (1.0 if i % 2 == 0 else -1.0) * 1.5
			2: x = sin(t * PI) * 5.0
			3: x = (float(i % 3) - 1.0) * 2.0
			4: x = cos(t * PI * 2.0) * 2.0 - 2.0
			5: x = sin(t * PI * 3.0) * 3.0
			6: x = float((i + variant) % 4 - 2) * 1.2
		var height: float = floorf(float(i + family % 3) / 3.0) * (0.35 + float(variant % 3) * 0.12)
		var width: float = 8.0 + float((family + i) % 3) * 1.1
		var gap: float = 1.6 + float((family + variant + i) % 4) * 0.35
		var depth: float = maxf(8.0, spacing - gap)
		var kind: String = "plain"
		if i % 3 == 0 or i == count - 1:
			kind = "checkpoint"
		elif i > 1:
			match (family + i + variant) % 8:
				0: kind = "ice"
				1: kind = "collapse"
				2: kind = "conveyor"
				3: kind = "wind"
				4: kind = "boost"
				5: kind = "moving"
				_: kind = "plain"
		if i == count - 1:
			width = 14.0
			depth = maxf(14.0, depth)
		rows.append([x,height,float(i) * spacing,width,depth,kind])
	return rows

static func _advanced_details(data: Dictionary, number: int) -> void:
	var stage: Dictionary = data.growthUnlock
	var family: int = (number - 21) % Catalog.EFFECTS.size()
	var variant: int = int((number - 21) / Catalog.EFFECTS.size())
	data["growthLesson"] = {"primary":stage.primary,"secondary":stage.secondary,"delivery":stage.delivery,"layoutFamily":family % 7,"obstacleFamily":(family + variant) % 4}
	for p in data.platforms:
		if str(p.type) == "moving":
			p["axis"] = "x"
			p["amp"] = 0.65 + float(variant % 3) * 0.2
			p["speed"] = 0.55 + float(family % 4) * 0.08
			p["phase"] = float(p.id) * 0.2
		elif str(p.type) in ["conveyor","wind"]:
			p["axis"] = "x" if family % 2 == 0 else "z"
			p["dir"] = 1 if variant % 2 == 0 else -1
	# A wide, calm starting workshop contains relevant targets at safe distance.
	# Targets replenish for practice, so earlier abilities cannot soft-lock a new one.
	data.monsters.append({"id":number * 100 + 1,"x":-3.0,"y":0.0,"z":8.0,"tier":1,"hp":4,"shieldHP":0,"enemyName":"练习怪","color":"#9cb5db","speed":0.0,"patrol":[],"training":true,"trainingRespawnSeconds":10.0})
	data.beans.append({"id":"growth-%d-positive-start" % number,"x":4.5,"y":0.7,"z":5.5,"value":5,"radius":0.6})
	data.beans.append({"id":"growth-%d-negative-start" % number,"x":-5.0,"y":0.7,"z":5.0,"value":-5,"effect":"subtract","radius":0.6})
	for i in range(1, data.platforms.size() - 1):
		var p: Dictionary = data.platforms[i]
		if i % 2 == 1:
			data.beans.append({"id":"growth-%d-bean-%d" % [number,i],"x":p.x,"y":float(p.y) + 0.7,"z":p.z,"value":5,"radius":0.6})
		if i < 2: continue
		if i % 3 == 2:
			var obstacle: int = (family + variant + i) % 4
			var kind: String = ["sweeper","pusher","pendulum","gate"][obstacle]
			data.hazards.append({"type":kind,"x":p.x,"y":p.y,"z":float(p.z) + 1.7,"w":float(p.w) - 2.0,"speed":0.7 + float(variant % 4) * 0.18,"phase":float(family % 7) * 0.3,"range":1.0,"axis":"x"})
		elif i % 4 == 0:
			_enemy(data, number * 100 + i, float(p.z) + 1.0, 3 + family % 4, float(p.x) + float(p.w) * 0.28, i)
		if i % 4 == 1:
			var kinds: Array[String] = ["crate","grapple","jetpack","fish"]
			var kind: String = kinds[(family + i) % kinds.size()]
			data.gadgetPickups.append({"id":"growth-%d-extra-%d" % [number,i],"gadget":kind,"platformId":p.id,"x":float(p.x) - float(p.w) * 0.28,"y":p.y,"z":float(p.z) + 1.0,"amount":1,"baseAmount":1})
		data.grappleAnchors.append({"x":p.x,"y":p.y,"z":p.z,"platformId":p.id})
	data.totalBeans = data.beans.size()
	data.totalScore = 0
	for bean in data.beans:
		if int(bean.get("value", 0)) > 0: data.totalScore += int(bean.value)
	if str(stage.primary) == "magnet": data["growthGoal"] = {"minScore":10}
