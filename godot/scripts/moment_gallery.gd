extends ColorRect
## A native Godot gallery, shared by the web build and the desktop game.
## It has no reference to the player's body, rewards or progression.

signal closed
const Reel = preload("res://scripts/moment_buffer.gd")
const Recorder = preload("res://scripts/moment_recorder.gd")
const Cut = preload("res://scripts/moment_cut.gd")
const Movie = preload("res://scripts/moment_movie.gd")
const INK := Color("#302542")
const VIOLET := Color("#6941d7")
const SOFT := Color("#eeeafc")
const NAVY := Color("#282042")
const LEMON := Color("#ffdf65")
const MILK := Color("#fffdf9")
const MUTE := Color("#686181")

var recorder: Recorder
var cuts: Array[Cut] = []
var selected := 0
var funny := true
var muted := false
var slow := false
var playing := false
var playhead := 0.0
var exporting := false
var _poster := true
var _shown := -1
var _narrow := false
var _screen_texture: ImageTexture
var _audio := AudioStreamPlayer.new()
var _paper := Panel.new()
var _style_tabs := Panel.new()
var _sub := Label.new()
var _original: Button
var _fun: Button
var _back: Button
var _player := Panel.new()
var _picture := TextureRect.new()
var _play: Button
var _timeline := HSlider.new()
var _time := Label.new()
var _speed: Button
var _sound: Button
var _export: Button
var _capture: Button
var _info := Label.new()
var _cards: Array[Button] = []
var _empty := Label.new()


func setup(source: Recorder) -> void:
	recorder = source
	color = Color("#1a1238b5")
	mouse_filter = Control.MOUSE_FILTER_STOP
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	for entry in recorder.reel.clips: cuts.append(Cut.new(entry))
	_build()
	resized.connect(_layout)
	_layout()
	_update_capture()
	if not cuts.is_empty(): select(0, false)


func _build() -> void:
	add_child(_audio)
	_audio.volume_db = -3.0
	var shell := _box(MILK, 28, INK, 3)
	shell.shadow_color = Color("#271c4aaa")
	shell.shadow_size = 2
	shell.shadow_offset = Vector2(0, 8)
	_paper.add_theme_stylebox_override("panel", shell)
	add_child(_paper)
	var icon := TextureRect.new()
	icon.texture = preload("res://assets/moments/clapper.svg")
	icon.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_place(_paper, icon, 24, 17, 58, 58)
	var heading := Label.new()
	_label(heading, "名场面回放", 29, INK)
	_place(_paper, heading, 92, 9, 320, 42)
	_label(_sub, "精彩瞬间", 17, MUTE)
	_sub.clip_text = true
	_sub.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	_place(_paper, _sub, 93, 49, 440, 31)
	_style_tabs.add_theme_stylebox_override("panel", _box(SOFT, 18))
	_paper.add_child(_style_tabs)
	_style_tabs.size = Vector2(202, 54)
	_original = _button("原片", func() -> void: set_funny(false))
	_fun = _button("搞笑版", func() -> void: set_funny(true))
	_place(_style_tabs, _original, 5, 5, 95, 44)
	_place(_style_tabs, _fun, 102, 5, 95, 44)
	_back = _button("返回", _close)
	_place(_paper, _back, 0, 22, 110, 48)
	_player.add_theme_stylebox_override("panel", _box(NAVY, 17))
	_paper.add_child(_player)
	_picture.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_picture.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	_picture.mouse_filter = Control.MOUSE_FILTER_STOP
	_picture.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	_picture.gui_input.connect(_picture_input)
	_place(_player, _picture, 0, 0, 768, 432)
	_play = _button("播放", toggle_play, LEMON, NAVY)
	_place(_player, _play, 14, 442, 100, 44)
	_timeline.focus_mode = Control.FOCUS_NONE
	_timeline.step = 0.001
	_timeline.scrollable = false
	_timeline.add_theme_stylebox_override("slider", _bar(Color("#60567e")))
	_timeline.add_theme_stylebox_override("grabber_area", _bar(LEMON))
	_timeline.add_theme_stylebox_override("grabber_area_highlight", _bar(LEMON))
	_timeline.value_changed.connect(seek)
	_place(_player, _timeline, 129, 442, 242, 44)
	_label(_time, "", 16, MILK)
	_time.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_place(_player, _time, 375, 441, 127, 44)
	_speed = _button("0.25× 慢放", toggle_slow, Color("#4a3e6b"), MILK)
	_sound = _button("静音", toggle_mute, Color("#4a3e6b"), MILK)
	_place(_player, _speed, 507, 442, 131, 44)
	_place(_player, _sound, 648, 442, 105, 44)
	_capture = _button("自动记录", _toggle_capture)
	_capture.add_theme_font_size_override("font_size", 17)
	_place(_paper, _capture, 22, 606, 168, 46)
	_label(_info, "", 16, MUTE)
	_info.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_place(_paper, _info, 205, 596, 600, 64)
	_export = _button("导出视频", export_video, VIOLET, Color.WHITE)
	_place(_paper, _export, 0, 0, 226, 50)
	for index in cuts.size():
		var card := _button("", select.bind(index))
		card.name = "Moment%d" % index
		card.clip_contents = true
		var thumb := TextureRect.new()
		thumb.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		thumb.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
		thumb.mouse_filter = Control.MOUSE_FILTER_IGNORE
		_place(card, thumb, 3, 3, 220, 116)
		var title := Label.new()
		_label(title, cuts[index].clip.title, 17, INK)
		title.mouse_filter = Control.MOUSE_FILTER_IGNORE
		title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		title.clip_text = true
		title.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
		_place(card, title, 3, 119, 220, 38)
		_cards.append(card)
		_paper.add_child(card)
	var empty := cuts.is_empty()
	_empty.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_label(_empty, "还没有名场面\n\n吃到乘零豆、摔碎或冲过终点后，来这里回看吧！", 23, INK)
	_place(_paper, _empty, 0, 98, 0, 198)
	_empty.visible = empty
	_style_tabs.visible = not empty
	_export.visible = not empty
	_player.visible = not empty


func _layout() -> void:
	if not is_instance_valid(_back) or size.x <= 0 or size.y <= 0: return
	_narrow = size.x / size.y < 1.27
	var width := 812.0 if _narrow else 1056.0
	var height := 386.0 if cuts.is_empty() else (876.0 if _narrow else 674.0)
	var factor := minf((size.x - 32) / width, (size.y - 30) / height)
	_paper.size = Vector2(width, height)
	_paper.scale = Vector2.ONE * maxf(factor, 0.01)
	_paper.position = ((size - _paper.size * factor) * 0.5).floor()
	_back.position.x = width - 134
	_style_tabs.position = Vector2(width - 354, 19)
	_sub.size.x = width - 455
	_player.position = Vector2(22, 94)
	_player.size = Vector2(768, 496)
	_capture.position.y = height - 66
	_export.position = Vector2(width - 248, height - 68)
	_info.position.y = height - 75
	_info.size.x = width - 461 if not cuts.is_empty() else width - 240
	_empty.size.x = width
	for i in _cards.size():
		var card := _cards[i]
		card.position = Vector2(22 + i * 260, 605) if _narrow else Vector2(808, 94 + i * 170)
		card.size = Vector2(248, 183) if _narrow else Vector2(226, 156)
		var thumb := card.get_child(0) as TextureRect
		thumb.size = Vector2(card.size.x - 6, card.size.y - 42)
		var title := card.get_child(1) as Label
		title.position.y = card.size.y - 39
		title.size.x = thumb.size.x


func _update_capture() -> void:
	var on := recorder.reel.enabled
	_capture.text = "自动记录 · 开" if on else "自动记录 · 关"
	_paint(_capture, SOFT if on else Color("#eeeeef"), VIOLET if on else MUTE)
	_capture.disabled = recorder.unavailable
	if recorder.unavailable:
		_info.text = "当前设备无法录制游戏画面"
	elif not recorder.reel.storage_ok:
		_info.text = "本机存储不可用，新片段仅本次游戏可看"
	elif not on:
		_info.text = "已暂停记录，保留已有片段"
	else:
		_info.text = "只在本机保留最近 3 段  ·  最长 7 秒"


func _toggle_capture() -> void:
	if exporting: return
	recorder.reel.set_recording(not recorder.reel.enabled)
	_update_capture()


func select(index: int, autoplay := true) -> void:
	if exporting or index < 0 or index >= cuts.size(): return
	hold()
	selected = index
	playhead = 0
	_poster = true
	var cut := cuts[index]
	_timeline.max_value = cut.seconds
	_audio.stream = cut.soundtrack
	_sub.text = "%s  ·  %s" % [cut.clip.stage, cut.clip.title]
	_update_capture()
	_refresh_cards()
	_show_frame(true)
	if autoplay: toggle_play()


func _refresh_cards() -> void:
	_paint(_fun, VIOLET if funny else SOFT, MILK if funny else MUTE)
	_paint(_original, SOFT if funny else VIOLET, MUTE if funny else MILK)
	for i in _cards.size():
		var card := _cards[i]
		var active := i == selected
		var border := VIOLET if active else Color("#dcd5e9")
		var surface := _box(VIOLET if active else MILK, 13, border, 2)
		for state in ["normal", "pressed", "hover", "disabled"]:
			card.add_theme_stylebox_override(state, surface)
		var title := card.get_child(1) as Label
		title.add_theme_color_override("font_color", MILK if active else INK)
		title.text = ("✓  " if active else "") + str(cuts[i].clip.title)
		var thumb := card.get_child(0) as TextureRect
		var preview := cuts[i].image_at(cuts[i].poster, funny)
		if preview:
			preview.resize(256, 144, Image.INTERPOLATE_BILINEAR)
			thumb.texture = ImageTexture.create_from_image(preview)
	_sound.disabled = not funny
	_sound.text = ("开声音" if muted else "静音") if funny else "无配乐"


func _show_frame(force := false) -> void:
	var cut := cuts[selected]
	var i := cut.poster if _poster else mini(floori(playhead * Reel.FPS), cut.clip.frames.size() - 1)
	if force or _shown != i:
		var image := cut.image_at(i, funny)
		if image:
			if _screen_texture == null:
				_screen_texture = ImageTexture.create_from_image(image)
				_picture.texture = _screen_texture
			else: _screen_texture.update(image)
		else:
			_picture.texture = null
			_screen_texture = null
			_info.text = "这个片段无法读取"
		_shown = i
	_timeline.set_value_no_signal(playhead)
	var factor := 4 if slow else 1
	_time.text = "0:%02d / 0:%02d" % [floori(playhead * factor), ceili(cut.seconds * factor)]
	_play.text = "暂停" if playing else ("重播" if playhead >= cut.seconds else ("播放" if playhead <= 0 else "继续"))


func _sync_audio() -> void:
	_audio.stop()
	if playing and funny and not muted and playhead < cuts[selected].seconds:
		_audio.pitch_scale = 0.25 if slow else 1.0
		_audio.play(playhead)


func set_funny(value: bool) -> void:
	if exporting or cuts.is_empty() or value == funny: return
	funny = value
	_refresh_cards()
	_show_frame(true)
	_sync_audio()
	_update_capture()


func toggle_mute() -> void:
	if exporting or not funny: return
	muted = not muted
	_sound.text = "开声音" if muted else "静音"
	_sync_audio()
	_update_capture()


func toggle_slow() -> void:
	if exporting or cuts.is_empty(): return
	slow = not slow
	_speed.text = "恢复 1×" if slow else "0.25× 慢放"
	_paint(_speed, LEMON if slow else Color("#4a3e6b"), NAVY if slow else MILK)
	_sync_audio()
	_show_frame()
	_update_capture()


func toggle_play() -> void:
	if exporting or cuts.is_empty(): return
	if playing:
		hold()
		return
	_poster = false
	if playhead >= cuts[selected].seconds: playhead = 0.0
	playing = true
	_show_frame()
	_sync_audio()


func hold() -> void:
	playing = false
	_audio.stop()
	if not cuts.is_empty(): _play.text = "继续" if playhead > 0.0 else "播放"


func seek(seconds: float) -> void:
	if exporting or cuts.is_empty(): return
	_poster = false
	playhead = clampf(seconds, 0, cuts[selected].seconds)
	if playhead >= cuts[selected].seconds: playing = false
	_show_frame()
	_sync_audio()


func _process(dt: float) -> void:
	if not playing: return
	playhead += dt * (0.25 if slow else 1.0)
	if playhead >= cuts[selected].seconds:
		playhead = cuts[selected].seconds
		hold()
	_show_frame()


func _picture_input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT: toggle_play()


func _input(event: InputEvent) -> void:
	if not event is InputEventKey: return
	get_viewport().set_input_as_handled()
	if not event.pressed: return
	match event.keycode:
		KEY_ESCAPE:
			if not event.echo: _close()
		KEY_SPACE:
			if not event.echo: toggle_play()
		KEY_LEFT: seek(playhead - 1.0)
		KEY_RIGHT: seek(playhead + 1.0)


func _close() -> void:
	hold()
	closed.emit()


func export_video() -> void:
	if cuts.is_empty() or exporting: return
	hold()
	_set_exporting(true)
	var cut := cuts[selected]
	var pictures: Array[PackedByteArray] = []
	for index in cut.clip.frames.size():
		if index % 6 == 0:
			_info.text = "正在制作视频  %d%%" % (index * 100 / cut.clip.frames.size())
			await get_tree().process_frame
			if not is_inside_tree() or is_queued_for_deletion(): return
		pictures.append(cut.export_frame(index, funny))
	var pcm := cut.soundtrack.data if funny and not muted else PackedByteArray()
	var movie := Movie.encode(pictures, pcm, slow)
	if movie.is_empty():
		_info.text = "视频制作失败，请换一个片段重试"
	else:
		var name_tag := "搞笑版" if funny else "原片"
		if slow: name_tag += "-慢放"
		var filename := "名场面-%s-%s-%d.mov" % [str(cut.clip.title).validate_filename(), name_tag, int(Time.get_unix_time_from_system())]
		if OS.has_feature("web"):
			JavaScriptBridge.download_buffer(movie, filename, "video/quicktime")
			_info.text = "已发起下载 · " + name_tag + "（MOV）"
		else:
			var path := OS.get_system_dir(OS.SYSTEM_DIR_DOWNLOADS).path_join(filename)
			var suffix := 1
			var base := path.get_basename()
			while FileAccess.file_exists(path):
				path = "%s-%d.mov" % [base, suffix]
				suffix += 1
			filename = path.get_file()
			var file := FileAccess.open(path, FileAccess.WRITE)
			if file and file.store_buffer(movie):
				file.close()
				_info.text = "已保存到下载文件夹 · " + filename
			else: _info.text = "保存失败，请检查下载文件夹权限和剩余空间"
	_set_exporting(false)


func _set_exporting(busy: bool) -> void:
	exporting = busy
	for button: Button in [_play, _speed, _sound, _original, _fun, _capture, _export]:
		button.disabled = busy
	for card in _cards: card.disabled = busy
	_timeline.editable = not busy
	_export.text = "制作中…" if busy else "导出视频"
	_sound.disabled = busy or not funny
	_capture.disabled = busy or recorder.unavailable


func _place(parent: Control, node: Control, x: float, y: float, w: float, h: float) -> void:
	parent.add_child(node)
	node.position = Vector2(x, y)
	node.size = Vector2(w, h)


func _label(label: Label, value: String, font_size: int, tint: Color) -> void:
	label.text = value
	label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	label.add_theme_font_size_override("font_size", font_size)
	label.add_theme_color_override("font_color", tint)
	label.mouse_filter = Control.MOUSE_FILTER_IGNORE


func _button(value: String, callback: Callable, bg := SOFT, ink := INK) -> Button:
	var button := Button.new()
	button.text = value
	button.focus_mode = Control.FOCUS_NONE
	button.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	button.add_theme_font_size_override("font_size", 18)
	button.pressed.connect(callback)
	_paint(button, bg, ink)
	return button


func _paint(button: Button, bg: Color, ink: Color) -> void:
	for state in ["normal", "hover", "pressed", "disabled", "focus"]:
		var tint := bg.lightened(0.08) if state == "hover" else (bg.darkened(0.08) if state == "pressed" else bg)
		button.add_theme_stylebox_override(state, _box(tint, 14))
	for state in ["font_color", "font_pressed_color", "font_hover_color", "font_focus_color", "font_hover_pressed_color"]:
		button.add_theme_color_override(state, ink)
	button.add_theme_color_override("font_disabled_color", ink.lerp(bg, 0.36))


func _bar(bg: Color) -> StyleBoxFlat:
	var bar := _box(bg, 5)
	bar.content_margin_top = 4
	bar.content_margin_bottom = 4
	return bar


func _box(bg: Color, radius: int, edge := Color.TRANSPARENT, border := 0) -> StyleBoxFlat:
	var box := StyleBoxFlat.new()
	box.bg_color = bg
	box.set_corner_radius_all(radius)
	box.set_border_width_all(border)
	box.border_color = edge
	return box
