extends Node3D

const Sim = preload("res://scripts/race_sim.gd")
const Art = preload("res://scripts/park_art.gd")
const SURFACES := {"start": "9096ed", "aqua": "59cdd8", "bridge": "ffa369", "pink": "f798b6", "ice": "90ddf7", "finish": "72d5b9"}
const HUES := ["ff736d", "ffd060", "5fc9f1", "ae8af2", "ff91c2"]
const INK := Color("423962")
const IVORY := Color("fff8e0")
var bars: Array[Node3D] = []


func build(font: Font) -> void:
	var art := Art.new()
	for tile in Sim.TRACK:
		var start: float = tile[0]
		var depth: float = tile[1] - start
		var cx: float = tile[2]
		var half_width: float = tile[3]
		var at := Vector3(cx, 0, start + depth * 0.5)
		var color := Color(SURFACES[tile[4]])
		art.add("box", at + Vector3.DOWN * 0.81, Vector3(half_width * 2, 1.26, depth), color.darkened(0.29))
		art.add("box", at + Vector3.DOWN * 0.09, Vector3(half_width * 2, 0.18, depth), color)
		var count := ceili(depth / 1.45)
		for side in [-1, 1]:
			for i in count:
				var p := Vector3(cx + side * (half_width - 0.24), -0.08, start + (i + 0.5) * depth / count)
				art.add("box", p, Vector3(0.48, 0.225, depth / count), IVORY if i % 2 == 0 else color.darkened(0.22))
			art.add("box", at + Vector3(side * (half_width - 0.73), 0.012, 0), Vector3(0.075, 0.012, depth), IVORY)
		if tile[4] == "ice":
			for i in 32:
				var p := Vector3(cx + sin(i * 5.6) * (half_width - 1.8), 0.035, start + 1 + fmod(i * 4.36, depth - 2))
				art.add("box", p, Vector3(0.11, 0.022, 2.15), Color("e4f9ff"), Vector3(0, 0.67, 0))
		elif tile[4] != "bridge":
			for i in range(2, floori(depth), 4):
				art.add("box", Vector3(cx, 0.013, start + i), Vector3(0.18, 0.02, 1.8), color.lightened(0.44))
		if tile[4] == "bridge":
			for j in 5:
				var p := at + Vector3(0, 0.02, (j-2) * depth / 5.0)
				for side in [-1, 1]:
					art.add("box", p + Vector3(0.75 * side, 0, 0), Vector3(0.24, 0.012, 1.87), IVORY, Vector3(0, -side * 1.03, 0))
	for pad in Sim.PADS:
		art.add("box", Vector3(pad.x, 0.045, pad.y), Vector3(pad.z, 0.07, 8), Color("fcca35"))
		for stride in 4:
			for s in [-1, 1]:
				art.add("box", Vector3(pad.x + s * pad.z * 0.18, 0.09, pad.y + stride * 1.83 - 2.7), Vector3(0.42, 0.018, pad.z * 0.46), IVORY, Vector3(0, -s * 1.05, 0))
	for i in Sim.BARS.size():
		var data: Vector3 = Sim.BARS[i]
		var pivot := Node3D.new()
		add_child(pivot)
		pivot.position = Vector3(data.x, 0.57, data.y)
		var bar := Art.new()
		bar.add("pole", Vector3.ZERO, Vector3(0.28, 2 * data.z, 0.28), Color("ff4672"), Vector3(0, 0, PI * 0.5))
		bar.add("ball", Vector3.ZERO, Vector3.ONE * 0.6, Color("6747ad"))
		for s in [-1, 1]:
			for n in 4:
				bar.add("pole", Vector3(s * (0.25 + n * 0.21) * data.z, 0, 0), Vector3(0.29, 0.5, 0.29), IVORY, Vector3(0, 0, PI * 0.5))
			bar.add("ball", Vector3(s * data.z, 0, 0), Vector3.ONE * 0.43, Color("ff4662"))
		bar.bake(pivot)
		bars.append(pivot)
	for i in range(1, Sim.CHECKS.size()):
		var marker: Vector2 = Sim.CHECKS[i]
		var tile: Array = Sim.TRACK[Sim.section(marker.y)]
		for side in [-1, 1]:
			var at := Vector3(tile[2] + side * (tile[3] + 0.48), 0, marker.y)
			art.add("pole", at + Vector3.UP * 1.28, Vector3(0.092, 3.3, 0.092), INK)
			art.add("ball", at + Vector3.UP * 3, Vector3.ONE * 0.21, IVORY)
			art.add("box", at + Vector3(0.74 * side, 2.25, 0), Vector3(1.42, 0.88, 0.12), Color("00d796"))
			art.add("box", at + Vector3(0.74 * side, 2.25, -0.075), Vector3(0.84, 0.23, 0.04), IVORY)
		art.add("box", Vector3(tile[2], 0.028, marker.y), Vector3(tile[3] * 2, 0.032, 0.28), Color("81ffbc"))
	for goal in [false, true]:
		var z := Sim.FINISH if goal else 4.0
		var w := 12 if goal else 19
		for row in 2:
			for j in range(-w, w):
				art.add("box", Vector3(j + 0.5, 0.025, z + row - 0.5), Vector3(1, 0.028, 1), IVORY if (j + row) % 2 else INK)
		for side in [-1, 1]:
			var x: float = (w + 0.6) * side
			art.add("pole", Vector3(x, 3.2, z), Vector3(0.64, 8, 0.64), Color("7146bd"))
			for row in 5:
				art.add("pole", Vector3(x, row * 1.58, z), Vector3(0.67, 0.6, 0.67), IVORY)
			art.add("ball", Vector3(x, 7, z), Vector3.ONE * 1.02, Color("ffd44e"))
		if goal:
			art.add("box", Vector3(0, 7, z), Vector3(w * 2 + 1.6, 1.4, 0.88), Color("6d45b0"))
			art.add("box", Vector3(0, 7, z), Vector3(9.5, 2.7, 1.1), Color("493273"))
			var banner := Label3D.new()
			banner.font = font
			banner.text = "终 点   FINISH"
			banner.position = Vector3(0, 7, z - 0.58)
			banner.rotation.y = PI
			banner.font_size = 96
			banner.pixel_size = 0.015
			banner.modulate = Color("fff3ac")
			add_child(banner)
	for i in 24:
		for side in [-1, 1]:
			var at := Vector3(side * (24 + 8 * sin(i * 1.45)), -8, -30 + i * 12)
			var c := Color(HUES[(i + 2 + side) % 5])
			if i % 4 != 1:
				art.add("disk", at, Vector3(6.6, 5, 6.6), Color("f6c78a"))
				art.add("disk", at + Vector3.UP * 2.36, Vector3(6.5, 0.43, 6.5), Color("62ce97"))
				art.palm(at + Vector3.UP * 2.5, 1.4 + 0.27 * sin(i))
			if i % 2:
				art.balloon(at + Vector3(side * 9, 14 + sin(i) * 6, 0), 2.8 + sin(i), c)
			if i % 3 == 1:
				art.cloud(at + Vector3(side * 40, 21, 0), 5)
	for i in 5:
		art.add("ring", Vector3(0, -8, 267), Vector3.ONE * (32 - i * 2), Color(HUES[i]), Vector3(PI * 0.5, 0, 0))
	art.add("box", Vector3(0, -8.6, 100), Vector3(1500, 0.5, 1600), Color("44b8d4"))
	art.bake(self)


func animate(t: float) -> void:
	for i in bars.size(): bars[i].rotation.y = Sim.bar_angle(i, t)
