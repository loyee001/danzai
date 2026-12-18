extends Node
## A low-resolution second camera sees only our 3D world. No screen capture,
## browser permissions, microphone, account UI or advertising frames involved.

const Reel = preload("res://scripts/moment_buffer.gd")
var reel := Reel.new()
var stage := ""
var unavailable := false
var _view: SubViewport
var _camera: Camera3D
var _badge: Label
var _clock := 0.0
var _requested := -1
var _waiting := false
var _force_sample := false


func setup(font: Font, directory: String) -> void:
	reel.setup(directory)
	if DisplayServer.get_name() == "headless": return
	_view = SubViewport.new()
	_view.name = "ReplayCamera"
	_view.size = Reel.RESOLUTION
	_view.render_target_update_mode = SubViewport.UPDATE_DISABLED
	_view.gui_disable_input = true
	_view.world_3d = get_viewport().world_3d
	add_child(_view)
	_camera = Camera3D.new()
	_view.add_child(_camera)
	_camera.current = true
	# macOS can skip draws while the window is covered. A single subscription
	# collects only the latest requested tick when rendering resumes.
	RenderingServer.frame_post_draw.connect(_receive)
	var plate := PanelContainer.new()
	var style := StyleBoxFlat.new()
	style.bg_color = Color("#362c50ea")
	style.set_corner_radius_all(13)
	style.content_margin_left = 10
	style.content_margin_right = 14
	style.content_margin_top = 7
	style.content_margin_bottom = 7
	plate.add_theme_stylebox_override("panel", style)
	plate.position = Vector2(16, 15)
	_view.add_child(plate)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 9)
	plate.add_child(row)
	var icon := TextureRect.new()
	icon.texture = preload("res://assets/icon.svg")
	icon.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	icon.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	icon.custom_minimum_size = Vector2(32, 32)
	row.add_child(icon)
	_badge = Label.new()
	_badge.add_theme_font_override("font", font)
	_badge.add_theme_font_size_override("font_size", 18)
	_badge.add_theme_color_override("font_color", Color("#fffaf1"))
	row.add_child(_badge)


func new_round() -> void:
	_waiting = false
	reel.boundary()
	_clock = 0.0
	_requested = -1
	_force_sample = false


func mark(kind: String, title: String) -> void:
	if unavailable or not reel.enabled: return
	reel.mark(kind, title, stage)
	_force_sample = true


func sample(game: Node, dt: float) -> void:
	if not _view or not reel.enabled or unavailable or game.ad_active or game.replay_active: return
	# A stage clear pauses physics immediately. Record its camera settling
	# without the results dialog. All other pauses suspend the capture clock.
	if game.paused and not _force_sample and not (game.completed and not reel.pending.is_empty() and game.hud.modal_kind == "complete"):
		return
	var badge := stage
	if game.mode == "arena":
		badge += "    %d / %d" % [int(game.score), int(game.level.get("requiredScore", 1))]
	elif game.mode == "island":
		badge += "    %d / 500 米" % floori(game.player.position.y)
	elif game.completed:
		badge += "    已通关"
	else:
		badge += "    %02d:%02d" % [int(game.elapsed) / 60, int(game.elapsed) % 60]
	sample_camera(game.camera, dt, badge)


func sample_camera(source: Camera3D, dt: float, badge: String) -> void:
	if not _view or not reel.enabled or unavailable: return
	_clock += dt
	var tick := floori(_clock * Reel.FPS)
	if _force_sample: tick = maxi(tick, _requested + 1)
	if tick <= _requested: return
	_requested = tick
	_force_sample = false
	_camera.global_transform = source.global_transform
	_camera.fov = source.fov
	_camera.far = source.far
	_badge.text = badge
	_view.render_target_update_mode = SubViewport.UPDATE_ONCE
	_waiting = true


func _receive() -> void:
	if not _waiting or not reel.enabled or not is_inside_tree(): return
	_waiting = false
	var image := _view.get_texture().get_image()
	if image == null or image.is_empty():
		unavailable = true
		return
	var data := image.save_jpg_to_buffer(0.87)
	if data.is_empty():
		unavailable = true
		return
	reel.capture(_requested, data)
