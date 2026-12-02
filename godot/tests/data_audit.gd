extends SceneTree
## Standalone resource-contract audit; run with --headless --script.
## This validates imported resources, not player traversal or rendering.

var checks: int = 0
var failures: Array[String] = []
var max_json_bytes: int = 32 * 1024 * 1024
var archive: ZIPReader

func _initialize() -> void:
	if FileAccess.file_exists("res://data/scenes.zip"):
		archive = ZIPReader.new()
		if archive.open("res://data/scenes.zip") != OK:
			verify(false, "Scene archive cannot open")
			archive = null
	call_deferred("_archive_smoke" if OS.get_cmdline_user_args().has("--archive-only") else "_run")

func verify(condition: bool, message: String) -> void:
	checks += 1
	if not condition:
		failures.append(message)
		push_error(message)

func read_plain(file_path: String) -> Dictionary:
	if not FileAccess.file_exists(file_path):
		verify(false, "Missing resource: " + file_path)
		return {}
	var decoded = JSON.parse_string(FileAccess.get_file_as_string(file_path))
	if not decoded is Dictionary:
		verify(false, "Invalid JSON: " + file_path)
		return {}
	return decoded

func read_scene(file_path: String) -> Dictionary:
	var bytes: PackedByteArray = scene_bytes(file_path)
	if bytes.is_empty():
		verify(false, "Missing scene: " + file_path)
		return {}
	var raw: PackedByteArray = bytes.decompress_dynamic(max_json_bytes, FileAccess.COMPRESSION_GZIP)
	if raw.is_empty():
		verify(false, "Invalid gzip: " + file_path)
		return {}
	var decoded = JSON.parse_string(raw.get_string_from_utf8())
	if not decoded is Dictionary:
		verify(false, "Invalid scene JSON: " + file_path)
		return {}
	return decoded

func scene_bytes(file_path: String) -> PackedByteArray:
	var entry: String = file_path.trim_prefix("res://data/")
	if archive != null and archive.file_exists(entry):
		return archive.read_file(entry)
	if FileAccess.file_exists(file_path):
		return FileAccess.get_file_as_bytes(file_path)
	return PackedByteArray()

func bytes_hash(bytes: PackedByteArray) -> String:
	var context: HashingContext = HashingContext.new()
	context.start(HashingContext.HASH_SHA256)
	context.update(bytes)
	return context.finish().hex_encode()

func _archive_smoke() -> void:
	var manifest: Dictionary = read_plain("res://data/manifest.json")
	var packed: Dictionary = manifest.get("sceneArchive", {})
	verify(archive != null, "ZIPReader opens the portable scene archive")
	if archive == null:
		_finish({"mode": "archive-smoke"})
		return
	verify(archive.get_files().size() == 2000, "Archive has exactly 2000 scene entries")
	verify(FileAccess.get_sha256("res://data/scenes.zip") == str(packed.get("sha256", "")), "Whole archive SHA256")
	var hashes: Dictionary = {}
	for entry in manifest.get("files", []):
		hashes[str(entry.path)] = str(entry.sha256)
	var samples: Array[String] = ["maps/0001.json.gz", "maps/0101.json.gz", "maps/0501.json.gz", "challenges/0017.json.gz", "challenges/0989.json.gz", "challenges/0990.json.gz", "challenges/1000.json.gz"]
	for sample in samples:
		verify(bytes_hash(scene_bytes("res://data/" + sample)) == hashes.get(sample, ""), "Archive sample hash " + sample)
		verify(not read_scene("res://data/" + sample).is_empty(), "Native gzip JSON read " + sample)
	_finish({"mode": "archive-smoke", "entries": 2000, "samples": samples.size()})

func _run() -> void:
	var catalog: Dictionary = read_plain("res://data/catalog.json")
	var manifest: Dictionary = read_plain("res://data/manifest.json")
	verify(manifest.get("complete", false), "Full export must be complete, not --quick")
	verify(int(manifest.get("mapCount", 0)) == 1000, "1000 eating maps")
	verify(int(manifest.get("challengeCount", 0)) == 1000, "1000 obstacle courses")
	verify(archive != null, "ZIPReader opened the portable scene archive")
	var packed: Dictionary = manifest.get("sceneArchive", {})
	verify(int(packed.get("entries", 0)) == 2000, "Archive contains 2000 scene entries")
	verify(FileAccess.get_sha256("res://data/scenes.zip") == str(packed.get("sha256", "")), "Whole scene archive SHA256")
	var challenges: Array = catalog.get("challenges", [])
	verify(challenges.size() == 1000, "1000 challenge definitions")
	verify(catalog.get("avatars", []).size() == 8, "8 egg avatars")
	verify(catalog.get("enemyTypes", []).size() == 100, "100 enemy types")
	verify(catalog.get("gadgets", {}).size() == 4, "4 consumable gadget types")
	verify(catalog.get("weapons", {}).size() == 3, "3 weapons")
	verify(float(catalog.get("attackRepeatSeconds", 0.0)) == 0.3, "0.3-second held fire")
	verify(int(catalog.get("resetCooldownSeconds", 0)) == 10, "10-second manual reset")
	verify(int(catalog.get("beanRefreshSeconds", 0)) == 30, "30-second positive bean refresh")
	verify(int(catalog.get("shieldRefreshSeconds", 0)) == 100, "100-second shield refresh")
	for key in catalog.get("gadgets", {}):
		verify(int(catalog.gadgets[key].get("initial", -1)) == 0, "Gadgets start empty: " + key)
		verify(int(catalog.gadgets[key].get("max", -1)) == 9, "Gadget cap: " + key)
	for key in catalog.get("weapons", {}):
		verify(float(catalog.weapons[key].get("cooldown", -1.0)) == 0.0, "Weapon has no cooldown: " + key)
	if challenges.size() != 1000:
		_finish({})
		return
	verify(str(challenges[0].get("distanceMm", "")) == "1000", "First course is exactly one metre")
	verify(str(challenges[999].get("distanceMm", "")) == "1000000000000000000", "Last course has exact signed-64-bit-safe mm string")
	verify(str(challenges[999].distanceMm).to_int() == 1000000000000000000, "Godot parses final mm ledger exactly")
	var enemy_types: Array = catalog.get("enemyTypes", [])
	if enemy_types.size() == 100:
		verify(int(enemy_types[0].get("hitsToDefeat", 0)) == 1, "First enemy takes one bubble")
		verify(int(enemy_types[99].get("hitsToDefeat", 0)) == 1000, "Last enemy takes one thousand bubbles")
	var trick_flags: Array[int] = []
	var jumps: int = 0
	var fakes: int = 0
	var previous_distance: int = 0
	var largest_scene_platforms: int = 0
	for number in range(1, 1001):
		var eating: Dictionary = read_scene("res://data/maps/%04d.json.gz" % number)
		var course: Dictionary = read_scene("res://data/challenges/%04d.json.gz" % number)
		if eating.is_empty() or course.is_empty():
			continue
		verify(int(eating.get("id", 0)) == number, "Map identity %d" % number)
		verify(int(eating.get("requiredScore", 0)) == number + 11, "Per-map score threshold %d" % number)
		verify(not eating.has("grid") and not course.has("grid"), "No legacy renderer grid %d" % number)
		verify(eating.get("gadgetPickups", []).size() > 0, "Discoverable world tools %d" % number)
		verify(eating.get("shieldPickups", []).size() > 0, "World shield pickup %d" % number)
		verify(eating.get("challengePortals", []).size() == 3, "Three marked challenge entrances %d" % number)
		var positive_values: Array[int] = []
		var has_negative: bool = false
		var has_zero: bool = false
		for bean in eating.get("beans", []):
			var value: int = int(bean.get("value", 0))
			if value > 0 and not positive_values.has(value):
				positive_values.append(value)
			if value < 0:
				has_negative = true
			if bean.get("effect", "") == "zero":
				has_zero = true
		verify(has_negative and has_zero, "Penalty and zero beans %d" % number)
		verify(positive_values.has(1) and positive_values.has(5) and positive_values.has(10), "Basic score values %d" % number)
		verify(positive_values.has(100) == (number > 100), "100-point gate %d" % number)
		verify(positive_values.has(500) == (number > 100), "500-point gate %d" % number)
		verify(positive_values.has(1000) == (number > 500), "1000-point gate %d" % number)
		var definition: Dictionary = course.get("challenge", {})
		verify(int(definition.get("number", 0)) == number, "Challenge identity %d" % number)
		verify(typeof(definition.get("distanceMm")) == TYPE_STRING, "Exact distance string %d" % number)
		var distance_mm: int = str(definition.get("distanceMm", "0")).to_int()
		verify(distance_mm > previous_distance, "Strictly increasing distance %d" % number)
		previous_distance = distance_mm
		var chunk: Dictionary = course.get("chunk", {})
		verify(str(chunk.get("startDistanceMm", "")) == "0", "Initial chunk progress %d" % number)
		verify(str(chunk.get("lengthMm", "0")).to_int() == mini(550000, distance_mm), "Bounded local chunk %d" % number)
		var platforms: Array = course.get("platforms", [])
		largest_scene_platforms = maxi(largest_scene_platforms, platforms.size())
		verify(platforms.size() < 100, "Course memory bounded %d" % number)
		verify(course.get("signs", []).is_empty(), "No hidden-route spoiler signs %d" % number)
		var tricks: Dictionary = course.get("tricks", {})
		var jump: bool = tricks.has("jumpToFinish")
		var fake: bool = tricks.has("fakeCheckpoint")
		trick_flags.append(1 if jump or fake else 0)
		jumps += 1 if jump else 0
		fakes += 1 if fake else 0
		verify(not (jump and fake), "One trick kind per selected course %d" % number)
		if number >= 990:
			verify(not jump, "No jump-to-finish at 990+ %d" % number)
		if jump or fake:
			var spec: Dictionary = tricks.jumpToFinish if jump else tricks.fakeCheckpoint
			var pad_found: bool = false
			for platform in platforms:
				if int(platform.id) == int(spec.platformId):
					pad_found = true
					verify(bool(platform.get("optional", false)), "Trick remains optional %d" % number)
					verify(platform.get("type", "") == ("plain" if jump else "checkpoint"), "Ordinary surface visual %d" % number)
					verify(not platform.has("label") and not platform.has("name"), "No secret pad label %d" % number)
			verify(pad_found, "Actual physical trick pad %d" % number)
	verify(trick_flags.size() == 1000, "All course resources loaded")
	verify(jumps == 199 and fakes == 301, "500 trick courses: 199 jump and 301 fake")
	if trick_flags.size() == 1000:
		for start in range(991):
			var selected: int = 0
			for offset in range(10):
				selected += trick_flags[start + offset]
			verify(selected == 5, "Five per sliding ten-course window %d" % (start + 1))
	verify(manifest.get("files", []).size() == 2000, "2000 hash manifest entries")
	for entry in manifest.get("files", []):
		var file_path: String = "res://data/" + str(entry.path)
		verify(bytes_hash(scene_bytes(file_path)) == str(entry.sha256), "Resource hash: " + str(entry.path))
	_finish({"maps": 1000, "challenges": 1000, "jump_tricks": jumps, "fake_checkpoints": fakes, "sliding_windows": 991, "largest_course_platform_count": largest_scene_platforms})

func _finish(metrics: Dictionary) -> void:
	metrics["checks"] = checks
	metrics["failures"] = failures.size()
	print("GODOT_DATA_AUDIT " + JSON.stringify(metrics))
	if not failures.is_empty():
		print("Data audit failed; see errors above.")
	if archive != null:
		archive.close()
	quit(0 if failures.is_empty() else 1)
