extends SceneTree

const Main = preload("res://scripts/main.gd")

class IsolatedGame extends Main:
	func _load_save() -> void:
		pass
	func _save() -> void:
		pass
	func _save_local() -> void:
		pass

var checks: int = 0
var failures: int = 0

func verify(value: bool, message: String) -> void:
	checks += 1
	if not value:
		failures += 1
		push_error(message)

func _initialize() -> void:
	call_deferred("run")

func labels(node: Node) -> String:
	var result: String = node.text + "\n" if node is Label or node is Button else ""
	for child in node.get_children(): result += labels(child)
	return result

func run() -> void:
	var game = IsolatedGame.new()
	root.add_child(game)
	game.set_process(false)
	game.set_physics_process(false)
	game.player.set_physics_process(false)
	game.growth_best = 1000
	game.load_growth(1)
	game.hud.refresh(game)
	await process_frame
	verify(game.hud.growth_entry.visible, "The new campaign has a visible home entry")
	verify(game.hud.growth_panel.visible, "New ability panel appears in growth campaign")
	verify(not game.hud.bag_panel.visible, "First level does not show a tool inventory")
	verify(not game.hud.growth_skill_scroll.visible, "First level has no skill buttons")
	for command: String in ["jump", "roll", "dive", "attack"]:
		verify(not game.hud.action_buttons[command].visible, "First level hides locked " + command)
	verify("第1关只有移动" in game.hud.instructions.text, "First level explicitly explains movement only")
	game.hud._open_help()
	var text: String = labels(game.hud.modal_panel)
	verify(not "Space" in text, "Movement-only help does not advertise Space as usable")
	verify("当前可用" in text, "Growth help is specific to unlocked controls")
	game.hud._close_modal()
	game.load_growth(2)
	game.hud.refresh(game)
	verify(game.hud.action_buttons.jump.visible, "Second level adds a jump touch control")
	for command: String in ["roll", "dive", "attack"]:
		verify(not game.hud.action_buttons[command].visible, "Second level still hides " + command)
	game.load_growth(18)
	game.hud.refresh(game)
	for frame in 6: await process_frame
	verify(game.hud.growth_panel.size.y <= 400.0, "Growth explanation has a hard maximum displayed height")
	verify(game.hud.growth_panel.get_rect().end.y <= 544.0, "Growth explanation ends above the skill and action area")
	for command: String in ["jump", "roll", "dive", "attack"]:
		var action: Button = game.hud.action_buttons[command]
		verify(action.visible and not action.disabled, "Stage eighteen enables the " + command + " action")
		verify(not game.hud.growth_panel.get_global_rect().intersects(action.get_global_rect()), "Explanation never covers the " + command + " hit area")
	verify(not game.hud.growth_panel.get_global_rect().intersects(game.hud.growth_skill_scroll.get_global_rect()), "Explanation never covers the touch skill strip")
	game.load_growth(16)
	game.score = 17
	game.hud.refresh(game)
	verify("17 / 30" in game.hud.status_label.text, "Magnet level exposes its 30 point goal")
	game.load_growth(20)
	game.hud.refresh(game)
	await process_frame
	verify(game.hud.growth_skill_scroll.visible, "Late levels expose the touch skill strip")
	verify(game.hud.growth_skill_buttons.size() == 11, "All eleven invented powers have touch buttons")
	for command: String in game.hud.growth_skill_buttons:
		verify(game.hud.growth_skill_buttons[command].visible, "Final level exposes " + command)
	verify(game.hud.growth_known_label.get_line_count() <= 4, "The unlocked key summary stays compact at level twenty")
	game.growth_best = 3
	game.hud._open_growth_levels()
	await process_frame
	var grids: Array[Node] = game.hud.modal_panel.find_children("*", "GridContainer", true, false)
	verify(grids.size() == 1, "Growth selector has a single level grid")
	if not grids.is_empty():
		var grid: GridContainer = grids[0]
		verify(grid.get_child_count() == 20, "Only the current twenty-level page is built")
		var disabled: int = 0
		for button in grid.get_children():
			if button.disabled: disabled += 1
		verify(disabled == 17, "Future levels remain locked after three stages")
	game.hud.growth_level_jump.get_line_edit().text = "40"
	verify(int(game.hud.growth_level_jump.value) != 40, "Fixture leaves the locator text uncommitted")
	var locate_button: Button = null
	for button in game.hud.modal_panel.find_children("*", "Button", true, false):
		if button.text == "定位": locate_button = button
	verify(locate_button != null, "The locator has its real click control")
	if locate_button != null: locate_button.pressed.emit()
	verify(game.hud.growth_level_page == 1, "Clicking Locate commits typed 40 without requiring Return")
	verify(game.hud.growth_level_grid.has_node("GrowthLevel40"), "The located page actually contains stage 40")
	verify(int(game.hud.growth_level_jump.value) == 40, "The locator retains the typed destination after rebuilding the page")
	verify(game.hud.growth_level_grid.get_node("GrowthLevel40").disabled, "Locating a future page cannot unlock its stages")
	game.hud._close_modal()
	game.growth_best = 1000
	game.growth_level = 1
	game.hud._open_complete()
	game.hud.toast("通关测试提示")
	for frame in 3: await process_frame
	verify(game.hud.notice.position.y == game.hud.root_ui.size.y - 65, "Toast moves to the bottom while a modal is open")
	text = labels(game.hud.modal_panel)
	verify("进入第2关" in text, "Completion offers exactly the next stage")
	verify("Space" in text, "Completion explains the next key")
	var next_button: Button = null
	for button in game.hud.modal_panel.find_children("*", "Button", true, false):
		if button.text.begins_with("进入第2关"): next_button = button
	verify(next_button != null, "Next-stage button is actionable")
	if next_button != null:
		verify(not game.hud.notice.get_global_rect().intersects(next_button.get_global_rect()), "Completion toast cannot cover the next-stage hit area")
		next_button.pressed.emit()
		verify(game.growth_level == 2, "The next button actually loads growth stage two")
		verify(game.hud.notice.position.y == 300, "Closing a modal restores the normal toast position")
	game.hud.toast("很长的能力说明会保留在右侧，这里只显示简洁通知。".repeat(20))
	for frame in 3: await process_frame
	verify(game.hud.notice.max_lines_visible <= 3, "A long toast has a bounded number of visible lines")
	verify(game.hud.notice.size.y < 100, "A long toast cannot grow into a giant central panel")
	game.hud.toast("已收集豆子")
	for frame in 3: await process_frame
	verify(game.hud.notice.size.y <= 60, "A short toast shrinks after a long ability description")
	game.hud._close_modal()
	game.growth_best = 999
	game.hud.growth_level_page = 49
	game.hud._render_growth_levels()
	await process_frame
	verify(game.hud.growth_level_grid.get_child_count() == 20, "The final level page remains bounded to twenty controls")
	verify(game.hud.growth_level_grid.get_node("GrowthLevel999").disabled == false, "Earned stage 999 is selectable")
	verify(game.hud.growth_level_grid.get_node("GrowthLevel1000").disabled, "Stage 1000 remains locked before stage 999 is cleared")
	verify(game.hud.growth_level_jump.max_value == 1000, "Level locator reaches 1000")
	verify("981–1000 / 1000" in labels(game.hud.modal_panel), "Pagination displays the final range")
	verify(game.hud.modal_panel.find_children("*", "Button", true, false).size() < 35, "Level selector never creates one thousand buttons")
	game.hud._close_modal()
	game.growth_best = 1000
	game.load_growth(999)
	game.hud.refresh(game)
	game.hud._open_complete()
	text = labels(game.hud.modal_panel)
	verify("进入第1000关" in text, "Stage 999 offers the real final stage")
	game.hud._close_modal()
	game.load_growth(1000)
	game.hud.refresh(game)
	game.hud._open_complete()
	text = labels(game.hud.modal_panel)
	verify("1000关全部完成" in text, "Final clear has an explicit all-complete state")
	verify(not "进入第1001关" in text, "Final clear cannot create a nonexistent next stage")
	game.hud._close_modal()
	game.load_growth(21)
	game.hud.refresh(game)
	await process_frame
	verify(game.hud.growth_advanced_controls.visible and game.hud.growth_quick_bar.visible, "Stage 21 exposes the library and quickbar")
	verify(game.hud.growth_quick_buttons.size() == 8, "Exactly eight quick slots are built")
	verify(game.hud.growth_skill_buttons.size() == 11, "The original touch strip does not expand into 980 nodes")
	game.hud._open_growth_skills()
	verify(game.paused and game.hud.modal_kind == "growth_skills", "Opening the skill library pauses the live game")
	for frame in 6: await process_frame
	verify(game.hud.modal_panel.get_rect().end.y <= game.hud.root_ui.size.y - 75, "The library fits above the bottom toast area")
	verify(game.hud.modal_panel.get_rect().position.y >= 0, "The skill library remains inside the logical viewport")
	game.hud._filter_growth_skills("1000")
	await process_frame
	verify(game.hud.growth_skill_grid.get_child_count() == 1, "Exact number search finds one final ability")
	verify(game.hud.growth_skill_grid.get_child(0).name == "GrowthSkill1000", "Search locates ability 1000")
	var future_choose: Button = game.hud.growth_skill_grid.find_child("SelectSkill1000", true, false)
	var future_bind: Button = game.hud.growth_skill_grid.find_child("BindSkill1000", true, false)
	verify(future_choose != null and future_choose.disabled, "Locked ability can be previewed but not selected")
	verify(future_bind != null and future_bind.disabled, "Locked ability cannot be assigned to a quick slot")
	var selected_before: String = game.growth_selected
	verify(not game.growth_select("power_1000") and game.growth_selected == selected_before, "The account API rechecks low-level selection")
	game.hud._filter_growth_skills("")
	verify(game.hud.growth_skill_matches.size() == 999, "The complete searchable library includes every non-movement ability")
	verify(game.hud.growth_skill_grid.get_child_count() <= game.hud.GROWTH_SKILL_PAGE_SIZE, "A library page builds at most twelve cards")
	var first_page_text: String = labels(game.hud.growth_skill_grid)
	game.hud.growth_skill_next.pressed.emit()
	verify(labels(game.hud.growth_skill_grid) != first_page_text, "Library pagination actually changes the cards")
	verify(game.hud.modal_panel.find_children("*", "Button", true, false).size() < 35, "The library keeps its live control count bounded")
	game.hud._filter_growth_skills("21")
	game.hud.growth_skill_slot = 7
	game.hud._render_growth_skill_results()
	var bind: Button = game.hud.growth_skill_grid.find_child("BindSkill21", true, false)
	verify(bind != null and not bind.disabled, "The current new ability can be bound while paused")
	if bind != null: bind.pressed.emit()
	verify(game.growth_slots[7] == "power_0021", "Assigning slot eight writes the real game configuration")
	game.hud._close_modal()
	verify(not game.paused, "Library page changes do not lose the original running pause state")
	game.load_growth(1000)
	game.hud.refresh(game)
	for frame in 6: await process_frame
	verify("1000 / 1000" in game.hud.title_label.text, "The in-game counter reaches 1000")
	verify(game.hud.growth_known_label.get_line_count() <= 4, "A thousand abilities are summarized without a thousand-line label")
	verify(not game.hud.growth_panel.get_global_rect().intersects(game.hud.growth_quick_bar.get_global_rect()), "The fixed explanation does not cover the quickbar")
	verify(not game.hud.growth_skill_scroll.get_global_rect().intersects(game.hud.growth_quick_bar.get_global_rect()), "The old skill strip does not cover the quickbar")
	for command: String in ["jump", "roll", "dive", "attack"]:
		verify(not game.hud.growth_panel.get_global_rect().intersects(game.hud.action_buttons[command].get_global_rect()), "Late explanations do not cover " + command)
	game.hud._open_growth_skills()
	game.hud._filter_growth_skills("1000")
	future_choose = game.hud.growth_skill_grid.find_child("SelectSkill1000", true, false)
	verify(not future_choose.disabled, "Ability 1000 becomes selectable at stage 1000")
	game.hud._filter_growth_skills("2")
	var choose_jump: Button = game.hud.growth_skill_grid.find_child("SelectSkill2", true, false)
	if choose_jump != null: choose_jump.pressed.emit()
	verify(game.growth_selected == "jump", "Earlier abilities remain selectable late in the campaign")
	game.growth_bind_slot(1, "jump")
	game.hud._close_modal()
	game.hud.refresh(game)
	game.player.jump_buffer = 0
	game.hud.growth_quick_buttons[1].pressed.emit()
	verify(game.player.jump_buffer > 0, "The touch quick slot calls the real player action")
	game.load_growth(13)
	game.hud.refresh(game)
	verify(not game.hud.growth_quick_bar.visible and not game.hud.growth_advanced_controls.visible, "Replaying an early stage hides advanced controls")
	verify(game.growth_quick_spec(7).is_empty(), "A retained future quick slot is unusable in an early replay")
	game.hud._open_growth_skills()
	verify(game.hud.modal_kind != "growth_skills", "The library cannot open ahead of its introduction")
	game.hud._close_modal()
	game.load_challenge(1)
	game.hud.refresh(game)
	verify(not game.hud.growth_panel.visible, "Leaving the mode hides its special panel")
	verify(game.hud.action_buttons.jump.visible, "Ordinary courses retain jump controls")
	verify(game.hud.avatar_button.visible, "Ordinary courses retain appearance controls")
	print("GODOT_GROWTH_HUD ", JSON.stringify({"checks":checks, "failures":failures, "owner":"production Main and HUD", "persistence":"disabled"}))
	game.queue_free()
	await process_frame
	quit(0 if failures == 0 else 1)
