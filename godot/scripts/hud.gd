extends CanvasLayer
## The in-game interface is native Godot Controls, including touch input.

const Data = preload("res://scripts/course_data.gd")
const ITEM_KEYS: Array[String] = ["jetpack", "crate", "grapple", "fish"]
const ITEM_NAMES: Array[String] = ["喷气背包", "垫脚箱", "钩爪", "咸鱼打击"]
const ITEM_SHORTCUTS: Array[String] = ["Z", "X", "C", "G"]
const WEAPONS: Array[String] = ["玩具锤", "泡泡发射器", "能量剑"]
const WEATHER_NAMES: Array[String] = ["晴天", "细雨", "飘雪", "阴天", "微风"]
var game: Node
var font: Font
var root_ui: Control
var header: PanelContainer
var title_label: Label
var progress_label: Label
var status_label: Label
var timer_label: Label
var bag_panel: PanelContainer
var item_buttons: Dictionary = {}
var weapon_buttons: Array[Button] = []
var reset_button: Button
var weather_button: Button
var avatar_button: Button
var pause_button: Button
var ad_button: Button
var notice: Label
var notice_until: int = 0
var instructions: Label
var direction_panel: Control
var action_panel: HBoxContainer
var modal: ColorRect
var modal_panel: PanelContainer
var modal_kind: String = ""
var level_input: SpinBox
var code_input: LineEdit
var modal_was_paused: bool = false
var modal_level_key: String = ""
var _directions: Dictionary = {}


func setup(owner_game: Node) -> void:
	game = owner_game
	var readable_font := FontVariation.new()
	readable_font.base_font = load("res://assets/fonts/NotoSansSC.ttf") as Font
	readable_font.variation_opentype = {"wght": 550.0}
	readable_font.variation_embolden = 0.55
	font = readable_font
	_build()
	get_viewport().size_changed.connect(_layout)
	_layout()


func _build() -> void:
	layer = 10
	root_ui = Control.new()
	root_ui.set_anchors_and_offsets_preset(Control.PRESET_TOP_LEFT)
	root_ui.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var theme: Theme = Theme.new()
	theme.default_font = font
	theme.default_font_size = 16
	root_ui.theme = theme
	add_child(root_ui)
	var brand_icon := TextureRect.new()
	brand_icon.texture = load("res://assets/icon.svg")
	brand_icon.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	brand_icon.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	brand_icon.position = Vector2(24, 18)
	brand_icon.size = Vector2(48, 48)
	brand_icon.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root_ui.add_child(brand_icon)
	var brand: Label = _label("蛋仔吃豆岛", 24, Color("#493864"))
	brand.position = Vector2(84, 18)
	root_ui.add_child(brand)
	var sub: Label = _label("BEAN ADVENTURE", 11, Color("#647c91"))
	sub.position = Vector2(85, 55)
	root_ui.add_child(sub)
	var menu: HBoxContainer = HBoxContainer.new()
	menu.name = "TopMenu"
	menu.alignment = BoxContainer.ALIGNMENT_END
	menu.add_theme_constant_override("separation", 7)
	root_ui.add_child(menu)
	menu.add_child(_button("闯关大厅", _open_levels))
	menu.add_child(_button("地图码", _open_map))
	weather_button = _button("晴天", func() -> void: game.set_weather())
	menu.add_child(weather_button)
	menu.add_child(_button("操作说明", _open_help))
	pause_button = _button("暂停", _toggle_pause)
	menu.add_child(pause_button)
	header = _panel(Color("#fff5e5"), 20)
	root_ui.add_child(header)
	var header_box: VBoxContainer = VBoxContainer.new()
	header_box.add_theme_constant_override("separation", 2)
	header.add_child(header_box)
	title_label = _label("闯关模式", 22, Color("#634873"))
	title_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	header_box.add_child(title_label)
	progress_label = _label("", 17, Color("#6e546c"))
	progress_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	header_box.add_child(progress_label)
	status_label = _label("♥ ♥ ♥", 15, Color("#c7658a"))
	status_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	header_box.add_child(status_label)
	timer_label = _label("00:00", 22, Color("#536477"))
	timer_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	root_ui.add_child(timer_label)
	bag_panel = _panel(Color(1, 1, 1, 0.92), 18)
	root_ui.add_child(bag_panel)
	var bag: VBoxContainer = VBoxContainer.new()
	bag.add_theme_constant_override("separation", 8)
	bag_panel.add_child(bag)
	bag.add_child(_label("探险背包", 18, Color("#634873")))
	var grid: GridContainer = GridContainer.new()
	grid.columns = 2
	grid.add_theme_constant_override("h_separation", 7)
	grid.add_theme_constant_override("v_separation", 7)
	bag.add_child(grid)
	for i: int in range(4):
		var kind: String = ITEM_KEYS[i]
		var button: Button = _button(ITEM_NAMES[i], func() -> void: game.action(kind))
		button.custom_minimum_size = Vector2(104, 57)
		button.tooltip_text = "走近发光道具拾取，按 %s 使用%s" % [ITEM_SHORTCUTS[i], ITEM_NAMES[i]]
		item_buttons[kind] = button
		grid.add_child(button)
	reset_button = _button("复位  R + U + O", func() -> void: game.reset_player())
	bag.add_child(reset_button)
	avatar_button = _button("换形象", _cycle_avatar)
	bag.add_child(avatar_button)
	ad_button = _button("补给 · 模拟广告", func() -> void: game.start_ad())
	ad_button.tooltip_text = "本地模拟广告，无广告平台。看满 6 秒后地图补给恢复，仍需亲自拾取。"
	bag.add_child(ad_button)
	var weapon_row: HBoxContainer = HBoxContainer.new()
	weapon_row.name = "WeaponRow"
	weapon_row.add_theme_constant_override("separation", 5)
	root_ui.add_child(weapon_row)
	for i: int in range(3):
		var selected: int = i
		var button: Button = _button("%d %s" % [i + 1, WEAPONS[i]], func() -> void: game.weapon = selected)
		button.add_theme_font_size_override("font_size", 13)
		weapon_row.add_child(button)
		weapon_buttons.append(button)
	instructions = _label("WASD / 方向键 行走　 Space 跳跃　 Shift 翻滚　 E 飞扑\nF / J 攻击 · 长按每 0.3 秒一发　 Q 换武器　 R + U + O 复位", 13, Color("#536477"))
	instructions.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	root_ui.add_child(instructions)
	direction_panel = Control.new()
	direction_panel.name = "TouchDirections"
	direction_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root_ui.add_child(direction_panel)
	_direction_button("↑", Vector2(57, 0), Vector2(0, 1))
	_direction_button("←", Vector2(0, 55), Vector2(-1, 0))
	_direction_button("↓", Vector2(57, 55), Vector2(0, -1))
	_direction_button("→", Vector2(114, 55), Vector2(1, 0))
	action_panel = HBoxContainer.new()
	action_panel.add_theme_constant_override("separation", 8)
	root_ui.add_child(action_panel)
	for spec: Array in [["攻击\nF / J", "attack"], ["翻滚\nShift", "roll"], ["飞扑\nE", "dive"], ["跳跃\nSpace", "jump"]]:
		var command: String = str(spec[1])
		var button: Button = _button(str(spec[0]), Callable())
		button.custom_minimum_size = Vector2(78, 70)
		if command == "attack":
			button.button_down.connect(func() -> void:
				game.virtual_fire = true
				game.action("attack"))
			button.button_up.connect(func() -> void: game.virtual_fire = false)
		else:
			button.button_down.connect(func() -> void: game.action(command))
		action_panel.add_child(button)
	notice = _label("", 17, Color("#ffffff"))
	notice.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	notice.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	var notice_style: StyleBoxFlat = _style(Color(0.27, 0.31, 0.4, 0.9), 18)
	notice_style.content_margin_left = 18
	notice_style.content_margin_right = 18
	notice_style.content_margin_top = 9
	notice_style.content_margin_bottom = 9
	notice.add_theme_stylebox_override("normal", notice_style)
	notice.mouse_filter = Control.MOUSE_FILTER_IGNORE
	notice.visible = false
	root_ui.add_child(notice)
	modal = ColorRect.new()
	modal.color = Color(0.16, 0.2, 0.3, 0.4)
	modal.set_anchors_and_offsets_preset(Control.PRESET_TOP_LEFT)
	modal.visible = false
	root_ui.add_child(modal)
	modal_panel = _panel(Color("#fffdf8"), 24)
	modal.add_child(modal_panel)


func _layout() -> void:
	if root_ui == null:
		return
	var viewport_size: Vector2 = get_viewport().get_visible_rect().size
	# Keep a comfortable logical canvas, including on short landscape phones.
	var scale_factor: float = minf(viewport_size.x / 1280.0, viewport_size.y / 720.0)
	root_ui.scale = Vector2.ONE * scale_factor
	root_ui.size = viewport_size / maxf(scale_factor, 0.001)
	var width: float = root_ui.size.x
	var height: float = root_ui.size.y
	var menu: HBoxContainer = root_ui.get_node("TopMenu") as HBoxContainer
	menu.position = Vector2(width - 550, 20)
	menu.size = Vector2(526, 42)
	header.position = Vector2(width * 0.5 - 230, 83)
	header.size = Vector2(460, 163)
	timer_label.position = Vector2(width * 0.5 - 100, 252)
	timer_label.size = Vector2(200, 38)
	bag_panel.position = Vector2(22, 144)
	bag_panel.size = Vector2(245, 330)
	var weapons: HBoxContainer = root_ui.get_node("WeaponRow") as HBoxContainer
	weapons.position = Vector2(22, 484)
	weapons.size = Vector2(380, 38)
	direction_panel.position = Vector2(28, height - 132)
	direction_panel.size = Vector2(170, 110)
	action_panel.position = Vector2(width - 370, height - 100)
	action_panel.size = Vector2(346, 70)
	instructions.position = Vector2(width * 0.5 - 285, height - 62)
	instructions.size = Vector2(570, 52)
	notice.position = Vector2(width * 0.5 - 290, 300)
	notice.size = Vector2(580, 54)
	modal.size = root_ui.size
	modal_panel.position = Vector2(width * 0.5 - 310, height * 0.5 - 260)
	modal_panel.size = Vector2(620, 520)


func refresh(owner_game: Node) -> void:
	if root_ui == null or owner_game.level.is_empty():
		return
	var challenge_mode: bool = str(owner_game.mode) == "challenge"
	var number: int = int(owner_game.challenge_number if challenge_mode else owner_game.map_number)
	var level_name: String = str(owner_game.level.get("name", owner_game.level.get("title", "吃豆乐园")))
	if challenge_mode:
		level_name = str(owner_game.level.get("challenge", {}).get("name", "闯关"))
	title_label.text = "第 %d / 1000 关 · %s" % [number, level_name]
	if challenge_mode:
		var target: int = str(owner_game.level.get("challenge", {}).get("distanceMm", "0")).to_int()
		var traveled: int = mini(target, int(owner_game.traveled_mm))
		progress_label.text = "全程 %s\n已完成 %s\n剩余 %s" % [Data.distance_text(target), Data.distance_text(traveled), Data.distance_text(maxi(0, target - traveled))]
	else:
		progress_label.text = "吃豆积分  %d / %d\n地图码 DZ-%03d" % [int(owner_game.score), int(owner_game.level.get("requiredScore", 1)), number]
	var hp: int = clampi(int(owner_game.player.health), 0, 3)
	status_label.text = "♥".repeat(hp) + "♡".repeat(3 - hp) + ("  ◇ 护盾已装备" if owner_game.player.shield else "  ◇ 未装备护盾") + ("  ✓ 已通关" if owner_game.completed else "")
	var seconds: int = int(owner_game.elapsed)
	timer_label.text = "%02d:%02d  ·  跌落 %d" % [seconds / 60, seconds % 60, int(owner_game.falls)]
	for i: int in range(4):
		var button: Button = item_buttons[ITEM_KEYS[i]] as Button
		button.text = "%s  %s\n× %d" % [ITEM_SHORTCUTS[i], ITEM_NAMES[i], int(owner_game.inventory.get(ITEM_KEYS[i], 0))]
		button.modulate = Color.WHITE if int(owner_game.inventory.get(ITEM_KEYS[i], 0)) > 0 else Color(0.79, 0.81, 0.86)
	reset_button.text = "复位 · %.1f 秒" % float(owner_game.reset_cooldown) if float(owner_game.reset_cooldown) > 0 else "复位  R + U + O"
	reset_button.disabled = float(owner_game.reset_cooldown) > 0 or bool(owner_game.paused)
	weather_button.text = WEATHER_NAMES[posmod(int(owner_game.weather), WEATHER_NAMES.size())]
	var avatar_name: String = "蛋仔"
	var avatars: Array = owner_game.catalog.get("avatars", [])
	if not avatars.is_empty(): avatar_name = str(avatars[posmod(int(owner_game.avatar), avatars.size())].get("name", "蛋仔"))
	avatar_button.text = "换形象 · " + avatar_name
	ad_button.text = "模拟广告  %.1f / 6 秒" % (6.0 - float(owner_game.ad_remaining)) if float(owner_game.ad_remaining) > 0 else "补给 · 模拟广告"
	ad_button.disabled = float(owner_game.ad_remaining) > 0 or bool(owner_game.paused)
	pause_button.text = "继续" if bool(owner_game.paused) else "暂停"
	for i: int in range(weapon_buttons.size()):
		weapon_buttons[i].modulate = Color("#f7d598") if int(owner_game.weapon) == i else Color.WHITE
	notice.visible = Time.get_ticks_msec() < notice_until
	var new_key: String = str(owner_game.mode) + ":" + str(number)
	if not modal_level_key.is_empty() and modal_level_key != new_key:
		_hide_modal()
	modal_level_key = new_key
	if bool(owner_game.paused) and modal_kind.is_empty():
		if bool(owner_game.completed) and challenge_mode: _open_complete()
		else: _open_pause()
	elif not bool(owner_game.paused) and modal_kind in ["pause", "complete"]:
		_hide_modal()


func toast(message: String) -> void:
	if notice == null: return
	notice.text = message
	notice_until = Time.get_ticks_msec() + 3300
	notice.visible = true
	root_ui.move_child(notice, -1)


func _direction_button(text: String, where: Vector2, direction: Vector2) -> void:
	var button: Button = _button(text, Callable())
	button.position = where
	button.size = Vector2(52, 50)
	direction_panel.add_child(button)
	button.button_down.connect(func() -> void:
		_directions[text] = direction
		_update_virtual_move())
	button.button_up.connect(func() -> void:
		_directions.erase(text)
		_update_virtual_move())


func _update_virtual_move() -> void:
	var value: Vector2 = Vector2.ZERO
	for direction: Vector2 in _directions.values(): value += direction
	game.virtual_move = game.screen_move(value.limit_length(1.0))


func _toggle_pause() -> void:
	game.virtual_move = Vector2.ZERO
	game.virtual_fire = false
	game.paused = not bool(game.paused)
	if not bool(game.paused): _hide_modal()


func _cycle_avatar() -> void:
	game.avatar = (int(game.avatar) + 1) % 8
	game.player.set_avatar(int(game.avatar))
	game._save()


func _begin_modal(kind: String, heading: String) -> VBoxContainer:
	modal_was_paused = bool(game.paused)
	game.paused = true
	game.virtual_move = Vector2.ZERO
	game.virtual_fire = false
	_directions.clear()
	for child: Node in modal_panel.get_children():
		modal_panel.remove_child(child)
		child.queue_free()
	modal_kind = kind
	modal.visible = true
	var body: VBoxContainer = VBoxContainer.new()
	body.add_theme_constant_override("separation", 14)
	modal_panel.add_child(body)
	var title: Label = _label(heading, 27, Color("#59416d"))
	body.add_child(title)
	return body


func _hide_modal() -> void:
	modal.visible = false
	modal_kind = ""
	level_input = null
	code_input = null


func _close_modal() -> void:
	game.paused = modal_was_paused
	_hide_modal()


func _open_levels() -> void:
	var body: VBoxContainer = _begin_modal("levels", "1000 关 · 闯关大厅")
	body.add_child(_wrapped("从第 1 关开始，也可以输入想挑战的关卡。走进地图里的闯关传送门，同样能进入对应关卡。"))
	level_input = SpinBox.new()
	level_input.min_value = 1
	level_input.max_value = 1000
	level_input.step = 1
	level_input.value = int(game.challenge_number)
	level_input.custom_minimum_size = Vector2(0, 50)
	body.add_child(level_input)
	var preview: Label = _wrapped("")
	body.add_child(preview)
	var update_preview: Callable = func(_value: float) -> void:
		var index: int = int(level_input.value) - 1
		var entries: Array = game.catalog.get("challenges", [])
		if index >= 0 and index < entries.size():
			var spec: Dictionary = entries[index]
			preview.text = "第 %d 关 · %s\n全程 %s" % [index + 1, str(spec.get("name", "")), Data.distance_text(str(spec.get("distanceMm", "0")).to_int())]
	level_input.value_changed.connect(update_preview)
	update_preview.call(level_input.value)
	var row: HBoxContainer = HBoxContainer.new()
	body.add_child(row)
	row.add_child(_button("前 10 关", func() -> void: level_input.value = maxf(1, level_input.value - 10)))
	row.add_child(_button("后 10 关", func() -> void: level_input.value = minf(1000, level_input.value + 10)))
	body.add_child(_button("进入闯关", func() -> void:
		var selected: int = int(level_input.value)
		_hide_modal()
		game.paused = false
		game.load_challenge(selected)))
	body.add_child(_button("返回游戏", _close_modal))


func _open_map() -> void:
	var body: VBoxContainer = _begin_modal("map", "地图码 · 吃豆乐园")
	body.add_child(_wrapped("1000 张吃豆地图，输入 DZ-001 至 DZ-1000。不同地图有不同的积分目标。"))
	code_input = LineEdit.new()
	code_input.placeholder_text = "例如 DZ-101"
	code_input.text = "DZ-%03d" % int(game.map_number)
	code_input.custom_minimum_size = Vector2(0, 52)
	body.add_child(code_input)
	code_input.text_submitted.connect(func(_text: String) -> void: _enter_map())
	body.add_child(_button("开始吃豆", _enter_map))
	body.add_child(_button("返回游戏", _close_modal))
	code_input.grab_focus()
	code_input.select_all()


func _enter_map() -> void:
	if code_input == null: return
	var text: String = code_input.text.strip_edges().to_upper()
	var pattern: RegEx = RegEx.new()
	pattern.compile("^DZ-([0-9]{3,4})$")
	var match_value: RegExMatch = pattern.search(text)
	if match_value == null:
		toast("请输入 DZ-001 至 DZ-1000")
		return
	var number: int = match_value.get_string(1).to_int()
	if number < 1 or number > 1000:
		toast("地图码范围为 DZ-001 至 DZ-1000")
		return
	_hide_modal()
	game.paused = false
	game.load_map(number)


func _open_help() -> void:
	var body: VBoxContainer = _begin_modal("help", "怎么玩 · 操作说明")
	var scroll: ScrollContainer = ScrollContainer.new()
	scroll.custom_minimum_size = Vector2(0, 340)
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	body.add_child(scroll)
	var content: Label = _wrapped("行走：WASD、方向键，或屏幕左下方向键。\n跳跃：Space；翻滚：Shift；飞扑：E，也可按右下按钮。\n\n攻击：F / J 或攻击按钮。点按一发，长按每 0.3 秒一发。1 / 2 / 3 选择玩具锤、泡泡发射器、能量剑，Q 循环切换。敌人有 100 档，泡泡命中数从 1 发到 1000 发。\n\n道具需要先在地图上拾取：\nZ 喷气背包：持续 5 秒，帮助升高；X 垫脚箱：放在前方，空中也能在脚下垫箱；C 钩爪：面朝 30 米内抓点，抛钩锁定后拉向那里；G 咸鱼打击：击退近处敌人。\n\n复位：同时按住 R、U、O，或点击复位按钮，间隔 10 秒。跌落后在检查点继续。Esc 暂停，M 全图视角。\n\n吃豆模式：达到当前地图积分目标即可通关，3 秒后自动进入下一张地图。豆子有 1 / 5 / 10 分；100、500 分豆从第 101 张地图出现，1000 分豆从第 501 张地图出现。留意负分豆与乘零豆。正分豆吃掉后 30 秒刷新。\n\n闯关模式：走过平台、避开岩浆和机关，进入金色终点门完成当前路段或整关。蓝色出口返回草坪。裂纹地板踩上 3 秒变红、5 秒消失、9 秒恢复。\n\n护盾：拾取蓝色护盾可抵挡一次伤害，用完消失；地图盾牌 100 秒刷新。\n\n补给广告：这是明确标注的本地模拟，未接入广告平台。保持页面可见观看 6 秒后，道具在地图原处刷新，仍需走近拾取。离开页面会取消观看。通关奖励同样需要亲自拾取。")
	content.custom_minimum_size.x = 535
	scroll.add_child(content)
	body.add_child(_button("知道了 · 返回", _close_modal))


func _open_pause() -> void:
	var body: VBoxContainer = _begin_modal("pause", "休息一下，蛋仔等你")
	body.add_child(_wrapped("游戏已暂停，计时、复位倒计时和机关都已停止。"))
	body.add_child(_button("继续游戏", func() -> void:
		game.paused = false
		_hide_modal()))
	body.add_child(_button("操作说明", _open_help))
	body.add_child(_button("从当前路段起点重来", func() -> void:
		_hide_modal()
		game.paused = false
		if str(game.mode) == "challenge": game.load_challenge(int(game.challenge_number), int(game.completed_mm), true)
		else: game.load_map(int(game.map_number))))
	body.add_child(_button("返回草坪", func() -> void:
		_hide_modal()
		game.paused = false
		game.load_map(int(game.map_number))))


func _open_complete() -> void:
	var body: VBoxContainer = _begin_modal("complete", "通关啦！")
	body.add_child(_wrapped("第 %d 关挑战完成\n用时 %02d:%02d · 跌落 %d 次\n奖励道具已经出现在终点附近，走近即可领取。" % [int(game.challenge_number), int(game.elapsed) / 60, int(game.elapsed) % 60, int(game.falls)]))
	body.add_child(_button("继续领取奖励 · 留在终点", func() -> void:
		game.paused = false
		_hide_modal()))
	if int(game.challenge_number) < 1000:
		body.add_child(_button("下一关", func() -> void:
			var selected: int = int(game.challenge_number) + 1
			_hide_modal()
			game.paused = false
			game.load_challenge(selected)))
	body.add_child(_button("返回草坪", func() -> void:
		_hide_modal()
		game.paused = false
		game.load_map(int(game.map_number))))


func _label(text: String, size: int, color: Color) -> Label:
	var label: Label = Label.new()
	label.text = text
	label.add_theme_font_size_override("font_size", size)
	label.add_theme_color_override("font_color", color)
	label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return label


func _wrapped(text: String) -> Label:
	var label: Label = _label(text, 17, Color("#667087"))
	label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	return label


func _button(text: String, callback: Callable) -> Button:
	var button: Button = Button.new()
	button.text = text
	button.focus_mode = Control.FOCUS_NONE
	button.custom_minimum_size = Vector2(0, 40)
	button.add_theme_color_override("font_color", Color("#57486b"))
	button.add_theme_color_override("font_hover_color", Color("#57486b"))
	button.add_theme_stylebox_override("normal", _style(Color(1, 1, 1, 0.9), 12))
	button.add_theme_stylebox_override("hover", _style(Color("#f6e9ff"), 12))
	button.add_theme_stylebox_override("pressed", _style(Color("#e4d2f7"), 12))
	button.add_theme_stylebox_override("disabled", _style(Color(0.94, 0.94, 0.97, 0.7), 12))
	if callback.is_valid(): button.pressed.connect(callback)
	return button


func _panel(color: Color, radius: int) -> PanelContainer:
	var panel: PanelContainer = PanelContainer.new()
	var style: StyleBoxFlat = _style(color, radius)
	style.content_margin_left = 18
	style.content_margin_right = 18
	style.content_margin_top = 14
	style.content_margin_bottom = 14
	style.shadow_color = Color(0.25, 0.25, 0.4, 0.1)
	style.shadow_size = 5
	panel.add_theme_stylebox_override("panel", style)
	return panel


func _style(color: Color, radius: int) -> StyleBoxFlat:
	var style: StyleBoxFlat = StyleBoxFlat.new()
	style.bg_color = color
	style.set_corner_radius_all(radius)
	style.border_color = Color(1, 1, 1, 0.65)
	style.set_border_width_all(1)
	style.content_margin_left = 12
	style.content_margin_right = 12
	style.content_margin_top = 6
	style.content_margin_bottom = 6
	return style
