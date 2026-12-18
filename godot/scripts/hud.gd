extends CanvasLayer
## The in-game interface is native Godot Controls, including touch input.

const Data = preload("res://scripts/course_data.gd")
const Growth = preload("res://scripts/growth_courses.gd")
const ITEM_KEYS: Array[String] = ["jetpack", "crate", "grapple", "fish"]
const ITEM_NAMES: Array[String] = ["喷气背包", "垫脚箱", "钩爪", "咸鱼打击"]
const ITEM_SHORTCUTS: Array[String] = ["Z", "X", "C", "G"]
const WEAPONS: Array[String] = ["玩具锤", "泡泡发射器", "能量剑"]
const WEATHER_NAMES: Array[String] = ["晴天", "细雨", "飘雪", "阴天", "微风"]
const GROWTH_LEVEL_PAGE_SIZE: int = 20
const GROWTH_SKILL_PAGE_SIZE: int = 12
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
var arena_replay: Button
var island_entry: Button
var flight_keys := VBoxContainer.new()
var member_button: Button
var ad_button: Button
var notice: Label
var notice_until: int = 0
var notice_below: bool = false
var instructions: Label
var direction_panel: Control
var action_panel: HBoxContainer
var action_buttons: Dictionary = {}
var growth_entry: Button
var growth_panel: PanelContainer
var growth_info_scroll: ScrollContainer
var growth_new_key: Label
var growth_intro_label: Label
var growth_description: Label
var growth_known_label: Label
var growth_status: Label
var growth_skill_scroll: ScrollContainer
var growth_skill_buttons: Dictionary = {}
var growth_seen_level: int = 0
var growth_advanced_controls: VBoxContainer
var growth_selected_button: Button
var growth_library_button: Button
var growth_quick_bar: HBoxContainer
var growth_quick_buttons: Array[Button] = []
var growth_quick_signature: String = ""
var growth_level_page: int = 0
var growth_level_locator: int = 1
var growth_level_grid: GridContainer
var growth_level_jump: SpinBox
var growth_skill_page: int = 0
var growth_skill_search: String = ""
var growth_skill_slot: int = 0
var growth_skill_matches: Array[int] = []
var growth_skill_search_box: LineEdit
var growth_skill_grid: GridContainer
var growth_skill_page_label: Label
var growth_skill_previous: Button
var growth_skill_next: Button
var growth_skill_selection_label: Label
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
	var race_entry := _button("人机蛋比赛", func() -> void: game.open_race())
	race_entry.name = "Race"
	race_entry.position = Vector2(249, 20)
	race_entry.size = Vector2(156, 44)
	race_entry.add_theme_stylebox_override("normal", _style(Color("#ffe175"), 14))
	root_ui.add_child(race_entry)
	island_entry = _button("蛋仔岛屿", func() -> void:
		if game.mode == "island": game.load_map(int(game.map_number))
		else: game.load_island())
	island_entry.name = "Island"
	island_entry.position = Vector2(420, 20)
	island_entry.size = Vector2(150, 44)
	island_entry.add_theme_stylebox_override("normal", _style(Color("#a7f5de"), 14))
	root_ui.add_child(island_entry)
	flight_keys.name = "Flight"
	flight_keys.add_theme_constant_override("separation", 12)
	for axis in [1, -1]:
		var flight_button := _button("升空  Q" if axis > 0 else "下降  B", Callable())
		flight_button.add_theme_stylebox_override("normal", _style(Color("#a7f5de") if axis > 0 else Color("#fff4cc"), 16))
		flight_button.custom_minimum_size = Vector2(156, 58)
		flight_button.button_down.connect(func() -> void: game.island.axis = axis)
		flight_button.button_up.connect(func() -> void:
			if game.island.axis == axis: game.island.axis = 0)
		flight_keys.add_child(flight_button)
	flight_keys.hide()
	root_ui.add_child(flight_keys)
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
	member_button = _button("会员中心", func() -> void: game.open_member_center())
	menu.add_child(member_button)
	pause_button = _button("暂停", _toggle_pause)
	menu.add_child(pause_button)
	arena_replay = _replay_button()
	arena_replay.hide()
	root_ui.add_child(arena_replay)
	growth_entry = _button("按键叠叠乐 · 1000关", _open_growth_levels)
	growth_entry.add_theme_stylebox_override("normal", _style(Color("#e8ddff"), 12))
	root_ui.add_child(growth_entry)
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
	ad_button.tooltip_text = "看完约 30 秒的本地视频，普通道具会在原处刷新。提前关闭不补充。"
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
		action_buttons[command] = button
	_build_growth_ui()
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
	menu.position = Vector2(width - 660, 20)
	menu.size = Vector2(636, 42)
	arena_replay.position = Vector2(width - 206, 82)
	arena_replay.size = Vector2(182, 44)
	flight_keys.position = Vector2(width - 185, height - 300)
	growth_entry.position = Vector2(22, 86)
	growth_entry.size = Vector2(245, 42)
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
	growth_panel.position = Vector2(width - 288, 144)
	growth_panel.size = Vector2(266, 370)
	growth_skill_scroll.position = Vector2(285, height - 157)
	growth_skill_scroll.size = Vector2(width - 570, 54)
	growth_quick_bar.position = Vector2(285, height - 201)
	growth_quick_bar.size = Vector2(width - 570, 38)
	notice.size = Vector2(580, 54)
	modal.size = root_ui.size
	modal_panel.position = Vector2(width * 0.5 - 310, height * 0.5 - 260)
	modal_panel.size = Vector2(620, 520)
	_position_notice()


func show_overlay(overlay: Control) -> void:
	_directions.clear()
	root_ui.hide()
	add_child(overlay)


func refresh(owner_game: Node) -> void:
	if root_ui == null or owner_game.level.is_empty() or owner_game.ad_active or owner_game.replay_active:
		return
	var challenge_mode: bool = str(owner_game.mode) == "challenge"
	var number: int = int(owner_game.challenge_number if challenge_mode else owner_game.map_number)
	var level_name: String = str(owner_game.level.get("name", owner_game.level.get("title", "吃豆乐园")))
	if challenge_mode:
		level_name = str(owner_game.level.get("challenge", {}).get("name", "闯关"))
	title_label.text = "第 %d / 1000 关 · %s" % [number, level_name]
	if owner_game.is_custom: title_label.text = "工坊试玩 · " + level_name
	var growth_mode: bool = bool(owner_game.get("growth_active"))
	if growth_mode:
		number = int(owner_game.growth_level)
		title_label.text = "按键叠叠乐 · 第 %d / %d 关" % [number, Growth.COUNT]
	if challenge_mode:
		var target: int = str(owner_game.level.get("challenge", {}).get("distanceMm", "0")).to_int()
		var traveled: int = mini(target, int(owner_game.traveled_mm))
		progress_label.text = "全程 %s\n已完成 %s\n剩余 %s" % [Data.distance_text(target), Data.distance_text(traveled), Data.distance_text(maxi(0, target - traveled))]
	else:
		progress_label.text = "吃豆积分  %d / %d\n地图码 DZ-%03d" % [int(owner_game.score), int(owner_game.level.get("requiredScore", 1)), number]
	var hp: int = clampi(int(owner_game.player.health), 0, 3)
	status_label.text = "♥".repeat(hp) + "♡".repeat(3 - hp) + ("  ◇ 护盾已装备" if owner_game.player.shield else "  ◇ 未装备护盾") + ("  ✓ 已通关" if owner_game.completed else "")
	if growth_mode:
		var goal: int = int(owner_game.level.get("growthGoal", {}).get("minScore", 0))
		if goal > 0: status_label.text += "  ·  收豆 %d / %d" % [int(owner_game.score), goal]
	var seconds: int = int(owner_game.elapsed)
	timer_label.text = "%02d:%02d  ·  跌落 %d" % [seconds / 60, seconds % 60, int(owner_game.falls)]
	for i: int in range(4):
		var button: Button = item_buttons[ITEM_KEYS[i]] as Button
		button.text = "%s  %s\n× %d" % [ITEM_SHORTCUTS[i], ITEM_NAMES[i], int(owner_game.inventory.get(ITEM_KEYS[i], 0))]
		button.modulate = Color.WHITE if int(owner_game.inventory.get(ITEM_KEYS[i], 0)) > 0 else Color(0.79, 0.81, 0.86)
	reset_button.text = "复位 · %.1f 秒" % float(owner_game.reset_cooldown) if float(owner_game.reset_cooldown) > 0 else "复位  R + U + O"
	reset_button.disabled = float(owner_game.reset_cooldown) > 0 or bool(owner_game.paused)
	weather_button.text = WEATHER_NAMES[posmod(int(owner_game.weather), WEATHER_NAMES.size())]
	var avatar_name: String = owner_game.avatar_name()
	avatar_button.text = "换形象 · " + avatar_name
	member_button.text = owner_game.membership.badge()
	ad_button.disabled = bool(owner_game.paused) or bool(owner_game.transitioning)
	pause_button.text = "继续" if bool(owner_game.paused) else "暂停"
	arena_replay.visible = not challenge_mode and owner_game.completed and not owner_game.paused
	for i: int in range(weapon_buttons.size()):
		weapon_buttons[i].modulate = Color("#f7d598") if int(owner_game.weapon) == i else Color.WHITE
	_refresh_growth_ui(growth_mode)
	var is_island: bool = owner_game.mode == "island"
	flight_keys.visible = is_island
	island_entry.text = "返回草坪" if is_island else "蛋仔岛屿"
	header.position = Vector2(root_ui.size.x * 0.5 - (154 if is_island else 230), 83)
	header.size = Vector2(308, 94) if is_island else Vector2(460, 163)
	timer_label.visible = not is_island
	status_label.visible = not is_island
	if is_island:
		title_label.text = "蛋仔岛屿"
		var surface: String = owner_game.get_surface(owner_game.player.ground_id).get("type", "plain")
		var state := str({"ice": "冰面滑行", "boost": "加速带", "bounce": "弹跳垫"}.get(surface, "海岛草坪"))
		var height: float = clampf(owner_game.player.position.y, 0, 500)
		if height >= 499.99: state = "空气墙 · 已到顶"
		elif height > 0.25: state = "自由飞行" if owner_game.island.flying else "在空中"
		progress_label.text = "高度 %d / 500 米  ·  %s" % [floori(height), state]
		ad_button.hide()
		instructions.text = "按住 Q 升空　 B 下降　 松开悬停　 WASD 移动\n道具 12 秒后再生　 1 / 2 / 3 选择武器"
		if owner_game.paused: owner_game.island.axis = 0
	notice.visible = Time.get_ticks_msec() < notice_until
	var new_key: String = ("growth" if growth_mode else str(owner_game.mode)) + ":" + str(number)
	if not modal_level_key.is_empty() and modal_level_key != new_key:
		_hide_modal()
	modal_level_key = new_key
	if bool(owner_game.paused) and modal_kind.is_empty():
		if bool(owner_game.completed) and challenge_mode: _open_complete()
		else: _open_pause()
	elif not bool(owner_game.paused) and modal_kind in ["pause", "complete"]:
		_hide_modal()
	_position_notice()


func toast(message: String, below: bool = false) -> void:
	if notice == null: return
	notice_below = below
	notice.text = message
	notice.max_lines_visible = 2
	notice.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	# This free-standing Control grows for wrapped text but does not shrink itself.
	# Reset it for every new notice so a previous long description cannot linger.
	notice.size = Vector2(580, 54)
	notice_until = Time.get_ticks_msec() + 3300
	notice.visible = true
	_position_notice()
	root_ui.move_child(notice, -1)


func _position_notice() -> void:
	if notice == null or root_ui == null: return
	var y: float = root_ui.size.y - 174 if notice_below else 300.0
	if game.mode == "island": y = 193
	if modal != null and modal.visible: y = root_ui.size.y - 65
	notice.position = Vector2(root_ui.size.x * 0.5 - 290, y)


func _build_growth_ui() -> void:
	growth_panel = _panel(Color(0.98, 0.96, 1, 0.94), 18)
	growth_panel.visible = false
	growth_panel.clip_contents = true
	root_ui.add_child(growth_panel)
	growth_info_scroll = ScrollContainer.new()
	growth_info_scroll.name = "GrowthExplanationScroll"
	growth_info_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	growth_info_scroll.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_AUTO
	growth_info_scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	growth_info_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	growth_info_scroll.custom_minimum_size = Vector2(230, 0)
	growth_panel.add_child(growth_info_scroll)
	var box := VBoxContainer.new()
	box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	box.add_theme_constant_override("separation", 7)
	growth_info_scroll.add_child(box)
	growth_intro_label = _label("本关新增一个键", 15, Color("#8c71ab"))
	box.add_child(growth_intro_label)
	growth_new_key = _label("WASD · 移动", 21, Color("#674493"))
	growth_new_key.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	box.add_child(growth_new_key)
	growth_description = _wrapped("")
	growth_description.add_theme_font_size_override("font_size", 14)
	box.add_child(growth_description)
	growth_advanced_controls = VBoxContainer.new()
	growth_advanced_controls.add_theme_constant_override("separation", 5)
	growth_advanced_controls.visible = false
	box.add_child(growth_advanced_controls)
	growth_library_button = _button("技能库 · Tab", _open_growth_skills)
	growth_advanced_controls.add_child(growth_library_button)
	growth_selected_button = _button("Q · 释放选中能力", func() -> void: game.growth_cast_selected())
	growth_selected_button.clip_text = true
	growth_selected_button.add_theme_font_size_override("font_size", 14)
	growth_advanced_controls.add_child(growth_selected_button)
	box.add_child(_label("已解锁 · 前面的能力会保留", 13, Color("#83718f")))
	growth_known_label = _wrapped("")
	growth_known_label.add_theme_font_size_override("font_size", 12)
	box.add_child(growth_known_label)
	growth_status = _wrapped("")
	growth_status.add_theme_font_size_override("font_size", 13)
	growth_status.add_theme_color_override("font_color", Color("#607e84"))
	box.add_child(growth_status)
	growth_skill_scroll = ScrollContainer.new()
	growth_skill_scroll.name = "UnlockedGrowthSkills"
	growth_skill_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_AUTO
	growth_skill_scroll.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	growth_skill_scroll.visible = false
	root_ui.add_child(growth_skill_scroll)
	var skills := HBoxContainer.new()
	skills.add_theme_constant_override("separation", 6)
	growth_skill_scroll.add_child(skills)
	for index: int in range(9, 20):
		var spec: Dictionary = Growth.spec(index + 1)
		var command: String = str(spec.command)
		var button: Button = _button("%s · %s" % [spec.key, spec.name], func() -> void: game.action(command))
		button.custom_minimum_size = Vector2(118, 43)
		button.add_theme_font_size_override("font_size", 14)
		button.tooltip_text = str(spec.description)
		growth_skill_buttons[command] = button
		skills.add_child(button)
	growth_quick_bar = HBoxContainer.new()
	growth_quick_bar.name = "GrowthQuickSlots"
	growth_quick_bar.add_theme_constant_override("separation", 6)
	growth_quick_bar.visible = false
	root_ui.add_child(growth_quick_bar)
	for slot: int in range(8):
		var button: Button = _button("%d · 空槽" % (slot + 1), func() -> void: game.growth_cast_slot(slot))
		button.custom_minimum_size = Vector2(82, 38)
		button.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		button.clip_text = true
		button.add_theme_font_size_override("font_size", 12)
		growth_quick_buttons.append(button)
		growth_quick_bar.add_child(button)


func _refresh_growth_ui(active: bool) -> void:
	growth_panel.visible = active
	growth_skill_scroll.visible = active and int(game.get("growth_level")) >= 10
	growth_advanced_controls.visible = active and int(game.get("growth_level")) >= 21
	growth_quick_bar.visible = active and int(game.get("growth_level")) >= 21
	bag_panel.visible = not active or int(game.get("growth_level")) >= 5
	avatar_button.visible = not active
	ad_button.visible = not active
	reset_button.visible = not active
	root_ui.get_node("WeaponRow").visible = not active
	for command: String in action_buttons:
		var button: Button = action_buttons[command]
		button.visible = not active or game.growth_allows(command)
		button.disabled = active and not game.growth_allows(command)
		if command == "attack": button.text = "攻击\nF" if active else "攻击\nF / J"
	for kind: String in item_buttons:
		var button: Button = item_buttons[kind]
		button.visible = not active or game.growth_allows(kind)
		button.disabled = active and not game.growth_allows(kind)
	if not active:
		instructions.text = "WASD / 方向键 行走　 Space 跳跃　 Shift 翻滚　 E 飞扑\nF / J 攻击 · 长按每 0.3 秒一发　 Q 换武器　 R + U + O 复位"
		growth_seen_level = 0
		growth_quick_signature = ""
		return
	var spec: Dictionary = game.growth_spec()
	growth_intro_label.text = "本关新增一种能力" if int(game.growth_level) >= 21 else "本关新增一个键"
	growth_new_key.text = "%s · %s" % [spec.get("key", "WASD"), spec.get("name", "移动")]
	growth_description.text = str(spec.get("description", ""))
	var keys: PackedStringArray = []
	for index: int in range(clampi(int(game.growth_level), 1, 20)):
		var unlocked: Dictionary = Growth.spec(index + 1)
		keys.append("移动" if index == 0 else str(unlocked.key))
	growth_known_label.text = "　".join(keys)
	if int(game.growth_level) >= 21:
		growth_known_label.text = "已解锁 %d 种能力 · 旧能力全部保留\nQ 施放选中能力 · Tab 查找/装配\n数字 1–8 或下方快捷格直接使用" % int(game.growth_level)
		_refresh_growth_quick_slots()
	var used: Dictionary = game.get("growth_used_commands") if game.get("growth_used_commands") is Dictionary else {}
	var practiced: bool = int(game.growth_level) == 1 or used.has(str(spec.get("command", "move")))
	growth_status.text = ("✓ 本关新能力已体验" if practiced else "先成功试用本关新能力，再进终点") + "\n" + game.growth_skill_status()
	for command: String in growth_skill_buttons:
		var button: Button = growth_skill_buttons[command]
		button.visible = game.growth_allows(command)
		button.disabled = bool(game.paused)
	instructions.text = "WASD / 方向键移动 · 只开放已解锁能力\n点右侧查看新键 · 触摸技能带可左右滑动" if int(game.growth_level) > 1 else "第1关只有移动 · WASD / 方向键，或左下方向按钮\n走进金色终点门，下一关才会解锁跳跃"
	if int(game.growth_level) >= 21:
		instructions.text = "Q 使用当前能力 · Tab 打开技能库 · 1–8 快捷施放\n新能力可装配到下方快捷格，前面所有能力保留"
	if growth_seen_level != int(game.growth_level):
		growth_seen_level = int(game.growth_level)
		toast("第 %d 关 · 新增 %s %s" % [growth_seen_level, spec.get("key", ""), spec.get("name", "")])


func _refresh_growth_quick_slots() -> void:
	var selected: String = str(game.get("growth_selected"))
	var signature: String = "%d|%s|%s" % [int(game.growth_level), selected, str(game.get("growth_slots"))]
	if signature != growth_quick_signature:
		growth_quick_signature = signature
		var selected_spec: Dictionary = Growth.spec(Growth.unlock_level(selected)) if game.growth_allows(selected) and Growth.unlock_level(selected) >= 2 else {}
		growth_selected_button.text = "Q · %s" % str(selected_spec.get("name", "先从技能库选能力"))
		growth_selected_button.tooltip_text = str(selected_spec.get("description", ""))
		for slot: int in range(8):
			var info: Dictionary = game.growth_quick_spec(slot)
			var button: Button = growth_quick_buttons[slot]
			button.text = "%d · %s" % [slot + 1, str(info.get("name", "空槽"))]
			button.tooltip_text = str(info.get("description", "在技能库选择能力，装入这个快捷格"))
	for slot: int in range(8):
		growth_quick_buttons[slot].disabled = bool(game.paused) or game.growth_quick_spec(slot).is_empty()
	growth_selected_button.disabled = bool(game.paused) or not game.growth_allows(selected) or Growth.unlock_level(selected) < 2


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
	game.cycle_avatar()


func _replay_button() -> Button:
	var button := _button("名场面回放", game.open_gallery)
	button.name = "OpenReplays"
	button.custom_minimum_size = Vector2(152, 44)
	button.add_theme_stylebox_override("normal", _style(Color("#eaddff"), 14))
	button.add_theme_color_override("font_color", Color("#583bb3"))
	button.tooltip_text = "回看本机最近 3 段，切换原片、搞笑版或慢放，导出视频"
	return button


func _begin_modal(kind: String, heading: String) -> VBoxContainer:
	if not modal.visible: modal_was_paused = bool(game.paused)
	game.paused = true
	game.virtual_move = Vector2.ZERO
	game.virtual_fire = false
	_directions.clear()
	for child: Node in modal_panel.get_children():
		modal_panel.remove_child(child)
		child.queue_free()
	modal_kind = kind
	modal.visible = true
	_position_notice()
	var body: VBoxContainer = VBoxContainer.new()
	body.add_theme_constant_override("separation", 14)
	modal_panel.add_child(body)
	var title: Label = _label(heading, 27, Color("#59416d"))
	if kind in ["pause", "complete"]:
		var top := HBoxContainer.new()
		title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		top.add_child(title)
		top.add_child(_replay_button())
		body.add_child(top)
	else:
		body.add_child(title)
	return body


func _hide_modal() -> void:
	modal.visible = false
	modal_kind = ""
	_position_notice()
	level_input = null
	code_input = null


func _close_modal() -> void:
	game.paused = modal_was_paused
	_hide_modal()


func _open_levels() -> void:
	var body: VBoxContainer = _begin_modal("levels", "1000 关 · 闯关大厅")
	body.add_theme_constant_override("separation", 8)
	body.add_child(_button("按键叠叠乐 · 每过一关多一种能力", _open_growth_levels))
	body.add_child(_wrapped("普通闯关共1000关，也可以输入关卡直接挑战。"))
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


func _open_growth_levels() -> void:
	var selected: int = int(game.growth_level) if bool(game.get("growth_active")) else int(game.growth_best)
	growth_level_locator = selected
	growth_level_page = (selected - 1) / GROWTH_LEVEL_PAGE_SIZE
	_render_growth_levels()


func _locate_growth_level() -> void:
	if growth_level_jump == null: return
	var typed: String = growth_level_jump.get_line_edit().text.strip_edges()
	if not typed.is_valid_int():
		toast("请输入 1 至 %d 的关卡编号" % Growth.COUNT)
		return
	growth_level_locator = clampi(typed.to_int(), 1, Growth.COUNT)
	growth_level_jump.value = growth_level_locator
	growth_level_page = (growth_level_locator - 1) / GROWTH_LEVEL_PAGE_SIZE
	_render_growth_levels()


func _render_growth_levels() -> void:
	var total_pages: int = ceili(float(Growth.COUNT) / GROWTH_LEVEL_PAGE_SIZE)
	growth_level_page = clampi(growth_level_page, 0, total_pages - 1)
	var body: VBoxContainer = _begin_modal("growth_levels", "按键叠叠乐 · 1000关")
	body.add_theme_constant_override("separation", 6)
	body.add_child(_label("已解锁至第 %d / %d 关 · 每关新能力 · 全部免费" % [int(game.growth_best), Growth.COUNT], 14, Color("#8a6d98")))
	var locate := HBoxContainer.new()
	locate.add_theme_constant_override("separation", 6)
	body.add_child(locate)
	locate.add_child(_label("关卡编号", 14, Color("#716180")))
	growth_level_jump = SpinBox.new()
	growth_level_jump.min_value = 1
	growth_level_jump.max_value = Growth.COUNT
	growth_level_jump.step = 1
	var page_start: int = growth_level_page * GROWTH_LEVEL_PAGE_SIZE + 1
	if growth_level_locator < page_start or growth_level_locator >= page_start + GROWTH_LEVEL_PAGE_SIZE:
		growth_level_locator = page_start
	growth_level_jump.value = growth_level_locator
	growth_level_jump.custom_minimum_size = Vector2(150, 36)
	locate.add_child(growth_level_jump)
	locate.add_child(_button("定位", _locate_growth_level))
	locate.add_child(_button("回到当前关", func() -> void:
		growth_level_locator = int(game.growth_level)
		growth_level_page = (int(game.growth_level) - 1) / GROWTH_LEVEL_PAGE_SIZE
		_render_growth_levels()))
	var scroll := ScrollContainer.new()
	scroll.custom_minimum_size = Vector2(0, 195)
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	body.add_child(scroll)
	growth_level_grid = GridContainer.new()
	growth_level_grid.name = "GrowthLevelPage"
	growth_level_grid.columns = 5
	growth_level_grid.add_theme_constant_override("h_separation", 5)
	growth_level_grid.add_theme_constant_override("v_separation", 5)
	scroll.add_child(growth_level_grid)
	var start: int = growth_level_page * GROWTH_LEVEL_PAGE_SIZE + 1
	for number: int in range(start, mini(Growth.COUNT + 1, start + GROWTH_LEVEL_PAGE_SIZE)):
		var spec: Dictionary = Growth.spec(number)
		var short_name: String = str(spec.key).get_slice("/", 0).strip_edges()
		if number > 20:
			short_name = str(spec.name).split("·")[-1].get_slice("与", 0).get_slice("＋", 0).left(3)
		var label: String = "%04d %s" % [number, short_name]
		var button: Button = _button(label, func() -> void:
			_hide_modal()
			game.paused = false
			game.load_growth(number))
		button.name = "GrowthLevel%d" % number
		button.custom_minimum_size = Vector2(103, 43)
		button.clip_text = true
		button.add_theme_font_size_override("font_size", 12)
		button.disabled = number > int(game.growth_best)
		button.tooltip_text = "第%d关 · %s\n%s" % [number, str(spec.name), str(spec.description)]
		if button.disabled:
			button.modulate = Color(0.76, 0.74, 0.8)
			button.tooltip_text += "\n先通过第%d关" % (number - 1)
		elif bool(game.get("growth_active")) and number == int(game.growth_level):
			button.add_theme_stylebox_override("normal", _style(Color("#e4d5ff"), 12))
		growth_level_grid.add_child(button)
	var pagination := HBoxContainer.new()
	pagination.alignment = BoxContainer.ALIGNMENT_CENTER
	pagination.add_theme_constant_override("separation", 8)
	body.add_child(pagination)
	var previous: Button = _button("上一页", func() -> void:
		growth_level_page -= 1
		_render_growth_levels())
	previous.disabled = growth_level_page <= 0
	pagination.add_child(previous)
	pagination.add_child(_label("%d–%d / %d  ·  第%d/%d页" % [start, mini(start + GROWTH_LEVEL_PAGE_SIZE - 1, Growth.COUNT), Growth.COUNT, growth_level_page + 1, total_pages], 13, Color("#82738e")))
	var next: Button = _button("下一页", func() -> void:
		growth_level_page += 1
		_render_growth_levels())
	next.disabled = growth_level_page >= total_pages - 1
	pagination.add_child(next)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 8)
	body.add_child(row)
	row.add_child(_button("普通1000关", _open_levels))
	row.add_child(_button("返回游戏", _close_modal))


func _open_growth_skills() -> void:
	if not bool(game.get("growth_active")) or int(game.growth_level) < 21:
		toast("第21关起开放技能库；现在先使用本关已解锁的按键")
		return
	var body: VBoxContainer = _begin_modal("growth_skills", "技能库 · 已解锁能力会一直保留")
	body.add_theme_constant_override("separation", 6)
	var search_row := HBoxContainer.new()
	search_row.add_theme_constant_override("separation", 6)
	body.add_child(search_row)
	growth_skill_search_box = LineEdit.new()
	growth_skill_search_box.name = "GrowthSkillSearch"
	growth_skill_search_box.placeholder_text = "输入能力名或关卡编号，如 1000"
	growth_skill_search_box.text = growth_skill_search
	growth_skill_search_box.custom_minimum_size = Vector2(330, 36)
	growth_skill_search_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	search_row.add_child(growth_skill_search_box)
	search_row.add_child(_button("查找", func() -> void: _filter_growth_skills(growth_skill_search_box.text)))
	search_row.add_child(_button("本关能力", func() -> void:
		growth_skill_search_box.text = str(game.growth_level)
		_filter_growth_skills(growth_skill_search_box.text)))
	growth_skill_search_box.text_submitted.connect(_filter_growth_skills)
	var slot_row := HBoxContainer.new()
	slot_row.add_theme_constant_override("separation", 8)
	body.add_child(slot_row)
	slot_row.add_child(_label("装配到", 14, Color("#81718e")))
	var slot_choice := OptionButton.new()
	slot_choice.name = "GrowthSlotChoice"
	slot_choice.custom_minimum_size = Vector2(130, 34)
	for i in range(8): slot_choice.add_item("快捷槽 %d" % (i + 1), i)
	slot_choice.selected = growth_skill_slot
	slot_choice.item_selected.connect(func(index: int) -> void:
		growth_skill_slot = index
		_render_growth_skill_results())
	slot_row.add_child(slot_choice)
	growth_skill_selection_label = _label("", 13, Color("#8a6d98"))
	growth_skill_selection_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	growth_skill_selection_label.clip_text = true
	slot_row.add_child(growth_skill_selection_label)
	var scroll := ScrollContainer.new()
	scroll.name = "GrowthSkillResultScroll"
	scroll.custom_minimum_size = Vector2(0, 220)
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	body.add_child(scroll)
	growth_skill_grid = GridContainer.new()
	growth_skill_grid.name = "GrowthSkillCards"
	growth_skill_grid.columns = 2
	growth_skill_grid.add_theme_constant_override("h_separation", 8)
	growth_skill_grid.add_theme_constant_override("v_separation", 8)
	growth_skill_grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll.add_child(growth_skill_grid)
	var pager := HBoxContainer.new()
	pager.alignment = BoxContainer.ALIGNMENT_CENTER
	pager.add_theme_constant_override("separation", 8)
	body.add_child(pager)
	growth_skill_previous = _button("上一页", func() -> void:
		growth_skill_page -= 1
		_render_growth_skill_results())
	pager.add_child(growth_skill_previous)
	growth_skill_page_label = _label("", 13, Color("#82738e"))
	pager.add_child(growth_skill_page_label)
	growth_skill_next = _button("下一页", func() -> void:
		growth_skill_page += 1
		_render_growth_skill_results())
	pager.add_child(growth_skill_next)
	var footer := HBoxContainer.new()
	footer.add_theme_constant_override("separation", 8)
	body.add_child(footer)
	footer.add_child(_button("返回游戏", _close_modal))
	footer.add_child(_button("返回并使用选中能力 · Q", func() -> void:
		_hide_modal()
		game.paused = false
		game.growth_cast_selected()))
	_filter_growth_skills(growth_skill_search, false)
	if growth_skill_search.is_empty():
		growth_skill_page = (int(game.growth_level) - 2) / GROWTH_SKILL_PAGE_SIZE
		_render_growth_skill_results()


func _filter_growth_skills(query: String, reset_page: bool = true) -> void:
	growth_skill_search = query.strip_edges()
	if reset_page: growth_skill_page = 0
	growth_skill_matches.clear()
	var exact: int = growth_skill_search.to_int() if growth_skill_search.is_valid_int() else -1
	for number: int in range(2, Growth.COUNT + 1):
		if exact >= 0:
			if number == exact: growth_skill_matches.append(number)
			continue
		var spec: Dictionary = Growth.spec(number)
		if growth_skill_search.is_empty() or growth_skill_search.to_lower() in (str(spec.name) + " " + str(spec.description)).to_lower(): growth_skill_matches.append(number)
	_render_growth_skill_results()


func _render_growth_skill_results() -> void:
	if modal_kind != "growth_skills" or not is_instance_valid(growth_skill_grid): return
	for child in growth_skill_grid.get_children():
		growth_skill_grid.remove_child(child)
		child.queue_free()
	var pages: int = maxi(1, ceili(float(growth_skill_matches.size()) / GROWTH_SKILL_PAGE_SIZE))
	growth_skill_page = clampi(growth_skill_page, 0, pages - 1)
	var start: int = growth_skill_page * GROWTH_SKILL_PAGE_SIZE
	var selected: String = str(game.get("growth_selected"))
	for index: int in range(start, mini(start + GROWTH_SKILL_PAGE_SIZE, growth_skill_matches.size())):
		var number: int = growth_skill_matches[index]
		var spec: Dictionary = Growth.spec(number)
		var command: String = str(spec.command)
		var allowed: bool = game.growth_allows(command)
		var card := _panel(Color("#f1eaff") if selected == command else Color("#ffffff"), 12)
		card.name = "GrowthSkill%d" % number
		card.custom_minimum_size = Vector2(260, 0)
		card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		growth_skill_grid.add_child(card)
		var content := VBoxContainer.new()
		content.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		content.add_theme_constant_override("separation", 5)
		card.add_child(content)
		var title := _wrapped("%04d · %s" % [number, str(spec.name)])
		title.add_theme_font_size_override("font_size", 15)
		content.add_child(title)
		var detail := _wrapped(str(spec.description))
		detail.add_theme_font_size_override("font_size", 12)
		detail.max_lines_visible = 3
		detail.tooltip_text = str(spec.description)
		content.add_child(detail)
		if not allowed: content.add_child(_label("第 %d 关解锁 · 现在仅可预览" % number, 12, Color("#a295ad")))
		var row := HBoxContainer.new()
		row.add_theme_constant_override("separation", 5)
		content.add_child(row)
		var choose: Button = _button("已选中" if selected == command else "选中 · Q", func() -> void:
			if game.growth_select(command):
				growth_quick_signature = ""
				_render_growth_skill_results())
		choose.name = "SelectSkill%d" % number
		choose.disabled = not allowed
		choose.add_theme_font_size_override("font_size", 12)
		row.add_child(choose)
		var bind: Button = _button("装入槽 %d" % (growth_skill_slot + 1), func() -> void:
			if game.growth_bind_slot(growth_skill_slot, command):
				growth_quick_signature = ""
				toast("已装入快捷槽 %d · 回到游戏按数字键使用" % (growth_skill_slot + 1))
				_render_growth_skill_results())
		bind.name = "BindSkill%d" % number
		bind.disabled = not allowed
		bind.add_theme_font_size_override("font_size", 12)
		row.add_child(bind)
	growth_skill_page_label.text = "%d项 · 第%d/%d页" % [growth_skill_matches.size(), growth_skill_page + 1, pages]
	growth_skill_previous.disabled = growth_skill_page <= 0
	growth_skill_next.disabled = growth_skill_page >= pages - 1
	var selected_level: int = Growth.unlock_level(selected)
	growth_skill_selection_label.text = "已选：%s" % str(Growth.spec(selected_level).name) if selected_level >= 2 and game.growth_allows(selected) else "先选择一个已解锁能力"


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
	var help_text: String = "行走：WASD、方向键，或屏幕左下方向键。\n跳跃：Space；翻滚：Shift；飞扑：E，也可按右下按钮。\n\n攻击：F / J 或攻击按钮。点按一发，长按每 0.3 秒一发。1 / 2 / 3 选择玩具锤、泡泡发射器、能量剑，Q 循环切换。敌人有 100 档，泡泡命中数从 1 发到 1000 发。\n\n道具需要先在地图上拾取：\nZ 喷气背包：持续 5 秒，帮助升高；X 垫脚箱：放在前方，空中也能在脚下垫箱；C 钩爪：面朝 30 米内抓点，抛钩锁定后拉向那里；G 咸鱼打击：击退近处敌人。\n\n复位：同时按住 R、U、O，或点击复位按钮，间隔 10 秒。跌落后在检查点继续。Esc 暂停，M 全图视角。\n\n吃豆模式：达到当前地图积分目标即可通关，3 秒后自动进入下一张地图。豆子有 1 / 5 / 10 分；100、500 分豆从第 101 张地图出现，1000 分豆从第 501 张地图出现。留意负分豆与乘零豆。正分豆吃掉后 30 秒刷新。\n\n闯关模式：走过平台、避开岩浆和机关，进入金色终点门完成当前路段或整关。蓝色出口返回草坪。裂纹地板踩上 3 秒变红、5 秒消失、9 秒恢复。\n\n护盾：拾取蓝色护盾可抵挡一次伤害，用完消失；地图盾牌 100 秒刷新。\n\n补给广告：看完约 30 秒的本地模拟广告，普通道具会在原处刷新，需走近拾取。可以静音，提前关闭、按 Esc 或切出页面会取消本次补给。通关奖励仍需亲自拾取。"
	if bool(game.get("growth_active")):
		help_text = "按键叠叠乐：第1关只有移动，其他动作尚未解锁。每次通关只增加一种新玩法，重玩旧关时仍只开放该关及之前的能力。\n\n当前可用：\n"
		for index: int in range(clampi(int(game.growth_level), 1, 20)):
			var spec: Dictionary = Growth.spec(index + 1)
			help_text += "%s · %s\n%s\n\n" % [spec.key, spec.name, spec.description]
		if int(game.growth_level) >= 21:
			var current: Dictionary = game.growth_spec()
			help_text += "第21关以后：每过一关解锁一张新能力。按 Tab 或右侧「技能库」搜索名称/编号；选中能力后按 Q 使用，也可以把它装进 1–8 快捷格，再按数字或点格子施放。只有当前关及以前的能力可以选中、装配和使用。\n\n本关新能力：%s\n%s\n\n" % [current.name, current.description]
		help_text += "先成功试用本关新能力，再进入金色终点门。\n垫脚箱、钩爪、喷气背包和咸鱼仍需先走近实体道具拾取。\n新增技能也可点屏幕技能带，左右滑动查找已解锁按钮。\nEsc暂停；卡住时可同时按R、U、O安全复位，间隔10秒。\n本模式的奖励是解锁下一关的新按键，不发放普通闯关的背包奖励。"
	help_text += "\n\n小心摔碎！从 8 米以上高速落地，或飞扑、翻滚时头朝下重重撞地，蛋壳会摔碎。弹跳垫能缓冲。喷气背包用完后，第一次落到平台上不会摔碎，也不计跌落。摔碎后自动回存档点，保留积分。"
	help_text += "\n\n名场面回放\n暂停或通关后点「名场面回放」。游戏会在本机保留最近 3 段，最长每段 7 秒。可切换原片、搞笑版和四分之一速，或关闭自动记录。回放时空格播放或暂停，方向键快退快进，Esc 返回。"
	help_text += "\n\n蛋仔岛屿\n按住 Q 或「升空」升高，按 B 下降，松开即可悬停。岛边有保护，最高 500 米，落地不会摔碎。黄箭头加速，蓝冰面会打滑。普通道具 12 秒后补充，护盾 100 秒后刷新。离岛后恢复原背包，岛上道具只在岛内使用。"
	help_text += "\n\n人机蛋比赛\n2 到 500 人同场，单人开赛时其余名额由人机补齐。按 F 推人，Shift 翻滚，空格跳过断口或横杆。落水后回检查点。选择 2 人可与一个人机对决，也可建房和同一服务器的好友同场比赛。"
	var content: Label = _wrapped(help_text)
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
	body.add_child(_button("重新分布岛上道具" if game.mode == "island" else "从当前路段起点重来", func() -> void:
		_hide_modal()
		game.paused = false
		if bool(game.get("growth_active")): game.load_growth(int(game.growth_level))
		elif game.mode == "island": game.load_island()
		elif game.is_custom: game.retry_custom()
		elif str(game.mode) == "challenge":
			game.moments.new_round()
			game.load_challenge(int(game.challenge_number), int(game.completed_mm), true)
		else: game.load_map(int(game.map_number))))
	body.add_child(_button("返回草坪", func() -> void:
		_hide_modal()
		game.paused = false
		game.load_map(int(game.map_number))))


func _open_complete() -> void:
	var body: VBoxContainer = _begin_modal("complete", "通关啦！")
	if bool(game.get("growth_active")):
		var current: int = int(game.growth_level)
		body.add_child(_wrapped("按键叠叠乐 · 第%d关完成\n用时%02d:%02d · 跌落%d次" % [current, int(game.elapsed) / 60, int(game.elapsed) % 60, int(game.falls)]))
		if current < Growth.COUNT:
			var next: Dictionary = Growth.spec(current + 1)
			body.add_child(_wrapped("下一关新增 %s · %s\n%s\n前面解锁的能力继续保留。" % [next.key, next.name, next.description]))
			body.add_child(_button("进入第%d关 · 解锁%s" % [current + 1, next.name], func() -> void:
				_hide_modal()
				game.paused = false
				game.load_growth(current + 1)))
		else:
			body.add_child(_wrapped("1000关全部完成！\n你已经从只会移动，解锁了全部1000种操作与能力。"))
		body.add_child(_button("选择已解锁关卡", _open_growth_levels))
		body.add_child(_button("重玩本关", func() -> void:
			_hide_modal()
			game.paused = false
			game.load_growth(current)))
		body.add_child(_button("返回普通闯关", func() -> void:
			_hide_modal()
			game.paused = false
			game.load_challenge(1)))
		return
	if game.is_custom:
		body.add_child(_wrapped("工坊试玩完成！\n自建关卡不计入正式成绩，也不发放正式通关奖励。"))
		body.add_child(_button("继续试玩", func() -> void:
			game.paused = false
			_hide_modal()))
		body.add_child(_button("返回草坪", func() -> void:
			_hide_modal()
			game.load_map(int(game.map_number))))
		return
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
