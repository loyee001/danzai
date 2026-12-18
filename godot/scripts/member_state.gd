class_name MemberState
extends RefCounted

const FREE_AVATARS: int = 8
const NAMES: Array[String] = ["奶黄小团", "桃桃兔耳", "星际泡泡", "青柠小龙", "蜂蜜嗡嗡", "薄荷猫猫", "海盐船长", "草莓小厨", "星糖紫", "海浪蓝", "薄荷青", "蜜桃粉", "极夜星河", "赤曜火焰"]
var plan_id: String = ""
var username: String = ""
var source: String = ""
var expires_at: int = 0
var capabilities: Array = []

func update_status(payload: Dictionary) -> void:
	plan_id = str(payload.get("planId", ""))
	username = str(payload.get("user", ""))
	source = str(payload.get("source", ""))
	expires_at = int(payload.get("expiresAt", 0))
	capabilities = payload.get("capabilities", []).duplicate()

func can(feature: String, now: int = -1) -> bool:
	if now < 0: now = int(Time.get_unix_time_from_system())
	return not plan_id.is_empty() and now < expires_at and feature in capabilities

func avatar_allowed(index: int) -> bool:
	if index >= 0 and index < FREE_AVATARS: return true
	if index >= 8 and index < 12: return can("premium_avatars")
	if index >= 12 and index < 14: return can("advanced_avatars")
	return false

func avatars() -> Array[int]:
	var result: Array[int] = []
	for i in 14:
		if avatar_allowed(i): result.append(i)
	return result

func badge() -> String:
	if not can("premium_avatars"): return "会员中心"
	var label: String = {"vip":"VIP", "svip":"SVIP", "ai_vip":"AI VIP", "ai_svip":"AI SVIP"}.get(plan_id, "会员")
	return label + (" · 测试" if source == "test" else "")
