extends CanvasLayer
## Screen-space controls are independent of frame rate and participant count.
const Sim = preload("res://scripts/race_sim.gd")
const INK := Color("34264e")
const DARK := Color("2e2155f2")
const PURPLE := Color("6942db")
const GOLD := Color("ffe169")
const MINT := Color("7cebd7")
const PAPER := Color("fffdf7")
var match_game: Node
var root := Control.new()
var play := Control.new()
var center := CenterContainer.new()
var status := Label.new()
var count := Label.new()
var rank := Label.new()
var position_text := Label.new()
var roster_text := Label.new()
var heading := Label.new()
var message := Label.new()
var bar := ProgressBar.new()
var pad := Control.new()
var actions := HBoxContainer.new()
var options := HBoxContainer.new()
var meter := VBoxContainer.new()
var mobile_direction := Vector2.ZERO
var _holds := {}
var capacity: SpinBox
var code: LineEdit
var problem: Label
var _message_until := 0.0
var _clock := 0.0
var _card: PanelContainer


func setup(parent_game: Node, ui_theme: Theme) -> void:
	layer = 15
	match_game = parent_game
	root.theme = ui_theme
	add_child(root)
	root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(play)
	play.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_box(play, "standings", Vector2(22,20), Vector2(248,87), DARK)
	_label(play, rank, 30, GOLD, Vector2(25,22), Vector2(242,45))
	_label(play, roster_text, 15, PAPER, Vector2(25,69), Vector2(242,27))
	play.add_child(meter)
	meter.add_theme_constant_override("separation", 5)
	meter.add_child(heading)
	_style_label(heading, 20, PAPER)
	heading.add_theme_color_override("font_outline_color", INK)
	heading.add_theme_constant_override("outline_size", 8)
	meter.add_child(bar)
	bar.show_percentage = false
	bar.max_value = Sim.FINISH
	bar.custom_minimum_size = Vector2(0, 12)
	bar.add_theme_stylebox_override("background", _shape(DARK, 8, 0))
	bar.add_theme_stylebox_override("fill", _shape(GOLD, 8, 0))
	meter.add_child(position_text)
	_style_label(position_text, 17, PAPER)
	position_text.add_theme_color_override("font_outline_color", INK)
	position_text.add_theme_constant_override("outline_size", 7)
	play.add_child(options)
	options.add_theme_constant_override("separation", 10)
	options.add_child(_button("菜单  Esc", parent_game.toggle_pause, PAPER, INK, 120, 46))
	options.add_child(_button("退出比赛", parent_game.exit_race, DARK, PAPER, 105, 46))
	_label(play, count, 92, GOLD, Vector2.ZERO, Vector2(480, 153))
	count.add_theme_constant_override("outline_size", 18)
	count.add_theme_color_override("font_outline_color", INK)
	count.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_label(play, status, 16, PAPER, Vector2.ZERO, Vector2(650, 44))
	status.add_theme_color_override("font_outline_color", INK)
	status.add_theme_constant_override("outline_size", 7)
	status.text = "WASD / 方向键  移动       空格  跳跃       Shift  翻滚       F  推开对手"
	play.add_child(pad)
	pad.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_direction("↑", Vector2(64, 0), Vector2.DOWN)
	_direction("↓", Vector2(64, 62), Vector2.UP)
	_direction("←", Vector2(0, 62), Vector2.RIGHT)
	_direction("→", Vector2(128, 62), Vector2.LEFT)
	play.add_child(actions)
	actions.add_theme_constant_override("separation", 9)
	for opt in [["翻滚", "Shift", Sim.ROLL, PAPER], ["跳跃", "空格", Sim.JUMP, MINT], ["推人", "F", Sim.SHOVE, GOLD]]:
		var button := _button(opt[0] + "\n" + opt[1], Callable(), opt[3], INK, 87, 78)
		button.button_down.connect(parent_game.act.bind(opt[2]))
		actions.add_child(button)
	_label(play, message, 22, GOLD, Vector2.ZERO, Vector2(620, 55))
	message.add_theme_constant_override("outline_size", 9)
	message.add_theme_color_override("font_outline_color", INK)
	root.add_child(center)
	center.mouse_filter = Control.MOUSE_FILTER_STOP
	get_viewport().size_changed.connect(_layout)
	_layout()


func _layout() -> void:
	var size := get_viewport().get_visible_rect().size
	var factor := maxf(0.01, minf(size.x / 1280, size.y / 720))
	root.scale = Vector2.ONE * factor
	root.size = size / factor
	play.size = root.size
	center.size = root.size
	pad.position = Vector2(29, root.size.y - 150)
	actions.position = Vector2(root.size.x - 311, root.size.y - 111)
	options.position = Vector2(root.size.x - 262, 25)
	meter.position = Vector2(root.size.x * 0.5 - 228, 18)
	meter.size = Vector2(456, 92)
	status.position = Vector2(root.size.x * 0.5 - 325, root.size.y - 68)
	count.position = Vector2(root.size.x * 0.5 - 240, root.size.y * 0.165)
	message.position = Vector2(root.size.x * 0.5 - 310, 135)


func _shape(tone: Color, rounding := 16, padding := 9) -> StyleBoxFlat:
	var box := StyleBoxFlat.new()
	box.bg_color = tone
	box.set_corner_radius_all(rounding)
	box.set_content_margin_all(padding)
	return box


func _box(node: Control, title: String, at: Vector2, dims: Vector2, tint: Color) -> void:
	var b := Panel.new()
	b.name = title
	b.position = at
	b.size = dims
	b.add_theme_stylebox_override("panel", _shape(tint, 20))
	node.add_child(b)


func _button(label: String, callback: Callable, color: Color = PURPLE, ink: Color = PAPER, w := 112, h := 48) -> Button:
	var b := Button.new()
	b.focus_mode = Control.FOCUS_NONE
	b.text = label
	b.custom_minimum_size = Vector2(w, h)
	b.add_theme_font_size_override("font_size", 17)
	for state in ["normal","hover","pressed","focus"]:
		var shape := _shape(color.lightened(0.11) if state == "hover" else color.darkened(0.13) if state == "pressed" else color, 14, 6)
		if state != "pressed":
			shape.shadow_color = Color("33204830")
			shape.shadow_offset = Vector2(0, 3)
			shape.shadow_size = 2
		b.add_theme_stylebox_override(state, shape)
	for key in ["font_color", "font_hover_color", "font_pressed_color", "font_focus_color"]:
		b.add_theme_color_override(key, ink)
	if callback.is_valid(): b.pressed.connect(callback)
	return b


func _style_label(label: Label, size: int, ink: Color) -> void:
	label.add_theme_color_override("font_color", ink)
	label.add_theme_font_size_override("font_size", size)
	label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER


func _label(node: Control, label: Label, size: int, ink: Color, at: Vector2, dims: Vector2) -> void:
	_style_label(label, size, ink)
	label.position = at
	label.size = dims
	node.add_child(label)


func _direction(title: String, at: Vector2, vector: Vector2) -> void:
	var button := _button(title, Callable(), PAPER, INK, 58, 56)
	button.add_theme_font_size_override("font_size", 26)
	button.position = at
	pad.add_child(button)
	button.button_down.connect(func():
		_holds[title] = vector
		_move())
	button.button_up.connect(func():
		_holds.erase(title)
		_move())


func _move() -> void:
	mobile_direction = Vector2.ZERO
	for v: Vector2 in _holds.values(): mobile_direction += v


func clear_move() -> void:
	_holds.clear()
	_move()


func _paper(title: String) -> VBoxContainer:
	clear_move()
	play.hide()
	center.show()
	if _card:
		center.remove_child(_card)
		_card.queue_free()
	_card = PanelContainer.new()
	var background := _shape(Color("fffdf8fb"), 30, 29)
	background.shadow_color = Color("26164845")
	background.shadow_size = 19
	_card.add_theme_stylebox_override("panel", background)
	_card.custom_minimum_size = Vector2(574, 0)
	center.add_child(_card)
	var col := VBoxContainer.new()
	col.add_theme_constant_override("separation", 13)
	_card.add_child(col)
	_note(col, title, 31, INK)
	return col


func _note(parent: Control, text: String, size := 17, ink := INK) -> Label:
	var label := Label.new()
	label.text = text
	_style_label(label, size, ink)
	parent.add_child(label)
	return label


func _row(parent: Control) -> HBoxContainer:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 11)
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	parent.add_child(row)
	return row


func _field(entry: LineEdit) -> void:
	entry.add_theme_color_override("font_color", INK)
	entry.add_theme_color_override("caret_color", PURPLE)
	entry.add_theme_color_override("font_placeholder_color", Color("72628a"))
	entry.add_theme_stylebox_override("normal", _shape(Color("f0ebfe"), 12))
	var border := _shape(Color("fcfaff"), 12)
	border.set_border_width_all(2)
	border.border_color = PURPLE
	entry.add_theme_stylebox_override("focus", border)


func menu(total: int, error := "") -> void:
	var panel := _paper("人机蛋比赛")
	_note(panel, "彩虹海湾  ·  222 米同场竞速  ·  缺席位置由人机补齐", 17, Color("735697"))
	var quick := _row(panel)
	quick.add_child(_button("500 人大赛\n我和 499 个人机", match_game.start_solo.bind(500), PURPLE, PAPER, 249, 78))
	quick.add_child(_button("双人对决\n我和 1 个人机", match_game.start_solo.bind(2), GOLD, INK, 249, 78))
	var choice := _row(panel)
	_note(choice, "总人数")
	capacity = SpinBox.new()
	capacity.min_value = 2
	capacity.max_value = 500
	capacity.value = total
	capacity.custom_minimum_size = Vector2(100, 44)
	capacity.get_line_edit().alignment = HORIZONTAL_ALIGNMENT_CENTER
	_field(capacity.get_line_edit())
	choice.add_child(capacity)
	choice.add_child(_button("直接开跑", func(): match_game.start_solo(int(capacity.value)), MINT, INK, 150))
	choice.add_child(_button("创建房间", func(): match_game.create_room(int(capacity.value)), PURPLE, PAPER, 148))
	var room := _row(panel)
	code = LineEdit.new()
	_field(code)
	code.placeholder_text = "输入 6 位房间码"
	code.max_length = 6
	code.alignment = HORIZONTAL_ALIGNMENT_CENTER
	code.custom_minimum_size = Vector2(278, 46)
	code.virtual_keyboard_type = LineEdit.KEYBOARD_TYPE_NUMBER
	room.add_child(code)
	code.text_submitted.connect(match_game.join_room)
	room.add_child(_button("加入好友房间", func(): match_game.join_room(code.text), DARK, PAPER, 216))
	_note(panel, "跳过断口和旋转杆，在窄桥上把对手挤下海。\n空格跳跃，Shift 翻滚，靠近对手按 F 推人。", 16, Color("605378"))
	problem = _note(panel, error, 15, Color("c13459"))
	problem.visible = not error.is_empty()
	panel.add_child(_button("返回游乐园", match_game.exit_race, Color("ebe5fc"), INK))


func connecting() -> void:
	var panel := _paper("正在连接房间…")
	panel.add_child(_button("取消", match_game.show_menu))


func room(code_text: String, total: int, people: int, host: bool) -> void:
	var panel := _paper("房间码  " + code_text)
	_note(panel, "真人 %d  ·  人机 %d  ·  共 %d 个参赛位" % [people, total - people, total], 20)
	_note(panel, "同一服务器的好友可用房间码加入，开赛后锁定席位。\n离开比赛的客人由人机接手，房主退出会结束本场。", 16, Color("685588"))
	if host:
		panel.add_child(_button("开始比赛", match_game.begin_room, GOLD, INK))
	else: _note(panel, "等待房主开始…", 21, PURPLE)
	panel.add_child(_button("离开房间", match_game.show_menu, Color("ece4ff"), INK))


func playing() -> void:
	center.hide()
	play.show()


func pause_menu(online: bool) -> void:
	var panel := _paper("比赛菜单" if online else "比赛暂停")
	if online: _note(panel, "联机比赛仍在进行，菜单打开时停止移动。")
	panel.add_child(_button("继续比赛", match_game.toggle_pause, GOLD, INK))
	if not online:
		panel.add_child(_button("名场面回放", match_game.replay))
		panel.add_child(_button("重新开跑", match_game.retry, MINT, INK))
	panel.add_child(_button("选择人数", match_game.show_menu, Color("eae3ff"), INK))
	panel.add_child(_button("退出比赛", match_game.exit_race, Color("eae3ff"), INK))


func result(player: Sim.Runner, total: int, online: bool, host: bool) -> void:
	var panel := _paper("第 %d 名  /  %d" % [player.place, total])
	_note(panel, "冠军！" if player.place == 1 else "成功冲线！", 25, PURPLE)
	_note(panel, "用时 %.2f 秒   ·   击退 %d 次   ·   落水 %d 次" % [player.time, player.bumps, player.falls], 19)
	if not online or host:
		panel.add_child(_button("结束本场并回到房间" if online else "再比一次", match_game.retry, GOLD, INK))
	else: _note(panel, "等待房主返回房间，或自行离开。")
	panel.add_child(_button("名场面回放", match_game.replay))
	panel.add_child(_button("选择人数", match_game.show_menu, MINT, INK))
	panel.add_child(_button("返回游乐园", match_game.exit_race, Color("eee7ff"), INK))


func flash(text: String) -> void:
	message.text = text
	_message_until = _clock + 1.06


func refresh(sim: Sim, me: int, remaining: float, place: int, dt: float) -> void:
	_clock += dt
	var player := sim.runners[me]
	var total := sim.runners.size()
	var humans := sim.human_ids.size()
	rank.text = "第 %d / %d 名" % [place, total]
	roster_text.text = "真人 %d   ·   人机 %d" % [humans, total - humans]
	heading.text = "双人对决   /   彩虹海湾" if total == 2 else "%d 人大赛   /   彩虹海湾" % total
	bar.value = player.pos.z
	var distance := clampi(floori(player.pos.z), 0, int(Sim.FINISH))
	position_text.text = "%d / %d 米     %.1f 秒     击退 %d" % [distance, int(Sim.FINISH), sim.clock, player.bumps]
	if total == 2 and sim.clock > 0:
		var delta := player.pos.z - sim.runners[1 - me].pos.z
		position_text.text += "     %s %.1f 米" % ["领先" if delta >= 0 else "落后", absf(delta)]
	count.visible = remaining > 0 or sim.clock < 0.48
	count.text = str(ceili(remaining)) if remaining > 0 else "出发！"
	message.visible = _clock < _message_until and not count.visible
