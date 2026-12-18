extends ColorRect

signal closed(watched: bool)

const CLIP := "res://assets/reward-dz101.ogv"
# Theora can report an unknown length. This is only for the time display.
const CLIP_SECONDS := 887.0 / 30.0

var player := VideoStreamPlayer.new()
var close_button := Button.new()
var sound_button := Button.new()
var remaining := Label.new()
var progress := ProgressBar.new()
var toolbar := HBoxContainer.new()
var duration: float = CLIP_SECONDS


func _ready() -> void:
	color = Color("#18152a")
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_STOP
	add_child(toolbar)
	toolbar.add_theme_constant_override("separation", 18)
	var title := Label.new()
	title.text = "模拟广告"
	title.add_theme_font_size_override("font_size", 21)
	toolbar.add_child(title)
	var hint := Label.new()
	hint.text = "看完刷新地图补给，返回后走近拾取"
	hint.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	hint.add_theme_color_override("font_color", Color("#d6cfeb"))
	toolbar.add_child(hint)
	remaining.add_theme_font_size_override("font_size", 18)
	remaining.add_theme_color_override("font_color", Color("#ffe093"))
	toolbar.add_child(remaining)
	sound_button.text = "静音"
	sound_button.toggle_mode = true
	sound_button.toggled.connect(_mute)
	close_button.text = "提前关闭  ×"
	close_button.pressed.connect(cancel)
	for button: Button in [sound_button, close_button]:
		button.focus_mode = Control.FOCUS_NONE
		button.custom_minimum_size = Vector2(104 if button == sound_button else 128, 42)
		button.add_theme_stylebox_override("normal", _style(Color("#403859"), 15))
		button.add_theme_stylebox_override("hover", _style(Color("#5a5076"), 15))
		button.add_theme_stylebox_override("pressed", _style(Color("#514468"), 15))
		toolbar.add_child(button)
	player.expand = true
	player.mouse_filter = Control.MOUSE_FILTER_IGNORE
	player.finished.connect(_finished)
	add_child(player)
	progress.show_percentage = false
	progress.step = 0.0
	progress.add_theme_stylebox_override("background", _style(Color("#413b59"), 3))
	progress.add_theme_stylebox_override("fill", _style(Color("#ffd57e"), 3))
	add_child(progress)
	resized.connect(_layout)
	_layout()


func _style(tint: Color, radius: int) -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = tint
	style.set_corner_radius_all(radius)
	return style


func _layout() -> void:
	var width := minf(size.x - 40, (size.y - 104) * 16.0 / 9.0)
	var video_size := Vector2(width, width * 9.0 / 16.0).floor()
	player.size = video_size
	player.position = ((size - video_size) / 2.0 + Vector2(0, 20)).floor()
	toolbar.position = player.position - Vector2(0, 56)
	toolbar.size = Vector2(video_size.x, 42)
	progress.position = player.position + Vector2(0, video_size.y + 12)
	progress.size = Vector2(video_size.x, 6)


func start() -> bool:
	if not ResourceLoader.exists(CLIP): return false
	player.stream = load(CLIP) as VideoStream
	if player.stream == null: return false
	if player.get_stream_length() > 0:
		duration = player.get_stream_length()
	progress.max_value = duration
	player.play()
	return player.is_playing()


func _process(_dt: float) -> void:
	progress.value = player.stream_position
	remaining.text = "剩余 %d 秒" % maxi(1, ceili(duration - progress.value))


func _mute(muted: bool) -> void:
	player.volume = 0.0 if muted else 1.0
	sound_button.text = "打开声音" if muted else "静音"


func _input(event: InputEvent) -> void:
	if event is InputEventKey:
		get_viewport().set_input_as_handled()
		if event.is_action_pressed("ui_cancel"): cancel()


func cancel() -> void:
	player.stop()
	closed.emit(false)


func _finished() -> void:
	# A broken stream can end immediately. It must not refresh supplies.
	closed.emit(progress.value >= duration - 0.5)
