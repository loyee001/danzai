class_name CourseData
extends RefCounted
static var archive: ZIPReader

static func read_json(path: String) -> Dictionary:
	var bytes: PackedByteArray
	if path.begins_with("res://data/") and path.ends_with(".json.gz") and FileAccess.file_exists("res://data/scenes.zip"):
		if archive == null:
			archive = ZIPReader.new()
			if archive.open("res://data/scenes.zip") != OK:
				return {}
		bytes = archive.read_file(path.trim_prefix("res://data/"))
	else:
		bytes = FileAccess.get_file_as_bytes(path)
	if path.ends_with(".gz"):
		bytes = bytes.decompress_dynamic(33554432, FileAccess.COMPRESSION_GZIP)
	var value: Variant = JSON.parse_string(bytes.get_string_from_utf8())
	return value if value is Dictionary else {}

static func point(data: Dictionary) -> Vector3:
	return Vector3(float(data.get("x", 0)), float(data.get("y", 0)), float(data.get("z", 0)))

static func distance_text(mm: int) -> String:
	var whole: String = str(mm / 1000)
	var grouped: String = ""
	for i in whole.length():
		if i > 0 and (whole.length() - i) % 3 == 0:
			grouped += ","
		grouped += whole[i]
	var remainder: int = mm % 1000
	if remainder > 0:
		var decimals: String = "%03d" % remainder
		while decimals.ends_with("0"):
			decimals = decimals.left(-1)
		grouped += "." + decimals
	return grouped + " 米"

static func challenge(number: int, completed_mm: int = 0) -> Dictionary:
	var data: Dictionary = read_json("res://data/challenges/%04d.json.gz" % number)
	if data.is_empty():
		return {}
	var target: int = str(data.challenge.distanceMm).to_int()
	var length_mm: int = mini(550000, target - completed_mm)
	if completed_mm > 0:
		for spec in data.get("tricks", {}).values():
			var hidden_id: int = int(spec.platformId)
			data.platforms = data.platforms.filter(func(p: Dictionary) -> bool: return int(p.id) != hidden_id)
		data.erase("tricks")
		var phase: float = float((completed_mm / 550000) % 97) * 0.37
		for p in data.platforms:
			p.phase = float(p.get("phase", 0)) + phase
		for h in data.get("hazards", []):
			h.phase = float(h.get("phase", 0)) + phase
		if length_mm < 550000:
			clip_tail(data, float(length_mm) / 1000.0)
	data.chunk = {"index": completed_mm / 550000, "startDistanceMm": str(completed_mm), "targetDistanceMm": str(target), "lengthMm": str(length_mm), "isLast": completed_mm + length_mm >= target}
	data.finishPortal.label = "第 %d 关终点" % number if data.chunk.isLast else "继续闯关 · 下一路段"
	return data

static func clip_tail(data: Dictionary, meters: float) -> void:
	var waypoints: Array = data.routeWaypoints
	var retained: Array = []
	# End on a safe walking deck; do not leave a half-required-tool crossing.
	for w in waypoints:
		if float(w.get("distance", 0)) <= maxf(0, meters - 1.0):
			retained.append(w)
	if retained.is_empty():
		retained.append(waypoints[0])
	var last: Dictionary = retained.back()
	var source: Dictionary = {}
	for p in data.platforms:
		if int(p.id) == int(last.platformId):
			source = p
			break
	var gap: float = maxf(0.001, meters - float(last.get("distance", 0)))
	var allowed: Array = retained.map(func(w: Dictionary) -> int: return int(w.platformId))
	data.platforms = data.platforms.filter(func(p: Dictionary) -> bool: return int(p.id) in allowed)
	source.type = "checkpoint"
	source.checkpoint = true
	source.amp = 0
	var endpoint: Dictionary = {"id": 900000, "x": source.x, "y": source.y, "z": float(source.z) + gap, "w": maxf(8, float(source.w)), "d": gap * 2 + 2, "type": "plain", "checkpoint": false, "walkingDeck": true}
	data.platforms.append(endpoint)
	data.routeSegments = data.routeSegments.filter(func(s: Dictionary) -> bool: return int(s.from) in allowed and int(s.to) in allowed)
	data.routeSegments.append({"from": source.id, "to": endpoint.id, "kind": "walk"})
	data.gadgetPickups = data.get("gadgetPickups", []).filter(func(p: Dictionary) -> bool: return int(p.get("platformId", -1)) in allowed)
	data.grappleAnchors = data.get("grappleAnchors", []).filter(func(p: Dictionary) -> bool: return int(p.get("platformId", -1)) in allowed)
	data.hazards = []
	data.portals = []
	last.x = source.x
	last.z = source.z
	last.y = source.y
	retained.append({"platformId": endpoint.id, "x": endpoint.x, "y": endpoint.y, "z": endpoint.z, "distance": meters})
	data.routeWaypoints = retained
	data.routeLength = meters
	var radius: float = 0.18 if meters <= 3 else 1.0
	data.finishPortal = {"x": endpoint.x, "y": endpoint.y, "z": float(endpoint.z) + radius, "radius": radius}
