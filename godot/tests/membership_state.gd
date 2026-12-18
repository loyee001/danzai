extends SceneTree

const State = preload("res://scripts/member_state.gd")
const Player = preload("res://scripts/egg_player.gd")
var checks: int = 0
var failures: int = 0

func verify(condition: bool, message: String) -> void:
	checks += 1
	if not condition:
		failures += 1
		push_error(message)

func _initialize() -> void:
	var state = State.new()
	verify(state.avatars().size() == 8, "All original eight avatars stay free")
	verify(not state.avatar_allowed(8), "New paid avatar stays locked by default")
	var future: int = int(Time.get_unix_time_from_system()) + 3600
	state.update_status({"planId":"vip", "user":"test", "source":"test", "expiresAt":future, "capabilities":["premium_avatars"]})
	verify(state.avatars().size() == 12, "VIP adds exactly four appearances")
	verify(state.badge() == "VIP · 测试", "Test access is visibly distinct")
	verify(not state.avatar_allowed(12), "VIP does not grant SVIP avatar")
	state.update_status({"planId":"ai_svip", "expiresAt":future, "capabilities":["premium_avatars", "advanced_avatars", "ai_coach", "ai_maps"]})
	verify(state.avatars().size() == 14, "AI SVIP includes advanced appearances")
	verify(state.can("ai_maps"), "AI generation capability is separate")
	verify(not state.can("ai_maps", future), "Expiry is enforced at exact boundary")
	state.update_status({"planId":"vip", "expiresAt":1, "capabilities":["premium_avatars"]})
	verify(state.avatars().size() == 8, "Expired membership returns to all eight free appearances")
	state.update_status({})
	verify(not state.can("premium_avatars"), "Logout revokes premium client presentation")
	var player = Player.new()
	root.add_child(player)
	for index in 14:
		player.set_avatar(index)
		verify(player.avatar_index == index, "All fourteen avatar models render")
	player.queue_free()
	print("GODOT_MEMBERSHIP_STATE ", {"checks":checks, "failures":failures})
	quit(0 if failures == 0 else 1)
