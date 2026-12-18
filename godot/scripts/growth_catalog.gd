extends RefCounted
## Deterministic ability recipes: real effect pairs plus distinct release timing.
const COUNT: int = 1000

const BASE_STAGES: Array[Dictionary] = [
	{"command":"move", "key":"WASD / 方向键", "name":"只有移动", "description":"现在只能行走。沿平地走进金色终点门，通关后才会解锁跳跃。"},
	{"command":"jump", "key":"Space", "name":"第一次跳跃", "description":"按 Space 跳跃。走近平台边缘再起跳，之前的移动能力保留。"},
	{"command":"roll", "key":"Shift", "name":"滚起来", "description":"按 Shift 朝行走方向翻滚，快速穿过长平台。"},
	{"command":"dive", "key":"E", "name":"飞扑接力", "description":"按 E 飞扑，空中使用能延长这次跳跃的水平距离。"},
	{"command":"crate", "key":"X", "name":"垫箱登高", "description":"先走近拾取垫脚箱。按 X 放箱；跳起后按 X 可以把箱子垫在脚下。"},
	{"command":"grapple", "key":"C", "name":"抛钩跨谷", "description":"先拾取钩爪，再朝前按 C。锁定前方安全落脚点后拉过去；再按可以取消。"},
	{"command":"jetpack", "key":"Z", "name":"喷气爬升", "description":"拾取喷气背包，按 Z 升空 5 秒。飞到高台上方，喷气结束后第一次落地不会摔碎。"},
	{"command":"fish", "key":"G", "name":"咸鱼开路", "description":"拾取咸鱼后按 G，打掉身前近处的敌人；低顶走廊不能靠跳跃绕过。"},
	{"command":"attack", "key":"F", "name":"正面出击", "description":"按 F 攻击。点按出招一次，长按每 0.3 秒一发；在这里 J 还没有解锁。"},
	{"command":"boost", "key":"T", "name":"加速跑道", "description":"按 T 开启或关闭加速，让行走和助跑变得更快。"},
	{"command":"super_jump", "key":"H", "name":"超级跳", "description":"站稳后按 H 高高跳起。普通跳跃够不到的台阶，现在可以试着登上去。"},
	{"command":"glide", "key":"Y", "name":"空中滑翔", "description":"按 Y 开启或关闭滑翔。在下降时减慢下落，配合方向键越过长缺口。"},
	{"command":"dash", "key":"N", "name":"短冲飞跃", "description":"按 N 沿当前朝向短距离冲刺。配合跳跃与飞扑越过宽谷，仍会被实体墙挡住。"},
	{"command":"freeze", "key":"I", "name":"冻结时刻", "description":"按 I 冻结运动机关 6 秒，每关一次。先观察机关位置，再选择冻结时机。"},
	{"command":"antigravity", "key":"K", "name":"反重力天梯", "description":"在起点按一次 K，按住前进，飞到高台上方后松开方向键落稳。每次持续 3 秒，每关两次。"},
	{"command":"magnet", "key":"L", "name":"磁力收豆", "description":"按 L 开启或关闭磁力，吸到侧边的正分豆。本关收集 30 分后再进终点门。"},
	{"command":"barrier", "key":"O", "name":"护盾穿行", "description":"按 O 装备一次性护盾，每关一次；挡住一次怪物撞击后消失。"},
	{"command":"space", "key":"P", "name":"超级空间", "description":"按 P 锁定前方 18 米内的安全平台顶并瞬移过去，每关三次。找准落脚点再用。"},
	{"command":"bounce", "key":"B", "name":"弹力连跳", "description":"按 B 开启或关闭弹力模式，落地后自动弹起，保持方向穿过连续跳台。"},
	{"command":"shockwave", "key":"J", "name":"震荡进阶", "description":"按 J 发出近身震荡波，每关三次。前面解锁的 19 种操作全部保留，后面还会学到新的组合能力。"}
]

const EFFECTS: Array[String] = ["air_jump","forward_impulse","sidestep","hover","slowfall","blink","rewind","shield","heal","anchor","freeze","slow_enemies","repel","pull","shock","chain_lightning","launch_enemies","shrink","giant","bridge","stairs","wall","bounce_pad","lift","wind_field","magnet","bean_convert","bean_seed"]
const EFFECT_NAMES: Array[String] = ["空中踏步","疾风推进","横向闪步","悬空停驻","羽毛缓降","定点闪现","安全回溯","星光护盾","生命回春","落脚存档","时钟冻结","寒霜迟缓","斥力弹开","引力聚拢","近身冲击","连锁闪电","怪物浮空","迷你变身","巨人变身","造桥术","阶梯搭建","冰晶挡墙","弹簧踏板","浮台升降","风之领域","正分磁吸","陷阱转化","豆子播种"]
const EFFECT_DESCRIPTIONS: Array[String] = ["再获得一次向上的空中踏步","沿朝向产生推进","向侧方闪步","短暂悬空","降低下落速度","闪现到前方安全落脚点","回到记录的安全位置","装备一次性护盾","恢复生命","在安全地面记录落脚点","暂停运动机关","减慢附近敌人","把附近敌人推开","把附近敌人聚拢","冲击身旁无遮挡敌人","攻击多个可见敌人","让附近敌人暂时浮空","缩小角色通过窄处","变大并扩大近身攻击范围","在前方搭出实体桥面","在前方搭出实体阶梯","建造实体挡墙","放置能弹起角色的踏板","创造能抬升的实体浮台","放置能推动角色的风场","吸引附近的正分豆","把附近陷阱豆变成正分豆","在附近生成可拾取的正分豆"]
const DELIVERIES: Array[String] = ["delayed","echo","landing","airborne","beacon","rebound","orbit","trail"]
const DELIVERY_NAMES: Array[String] = ["延时接力","回声二重","落地接力","腾空接力","信标领域","折返接力","环绕脉冲","沿途留痕"]
const DELIVERY_DESCRIPTIONS: Array[String] = ["先施放前一种效果，稍后再发动后一种","前一种先发动并产生回声，后一种随后接上","前一种立即发动，后一种在落地时接上","前一种立即发动，后一种在腾空时接上","种下信标，在信标附近触发这组效果","施放两种效果后尝试返回安全起点","前一种先发动，后一种以环绕脉冲释放","前一种先发动，后一种沿移动路线留下连续效果"]

static func spec(number: int) -> Dictionary:
	var n: int = clampi(number, 1, COUNT)
	if n <= BASE_STAGES.size():
		var base: Dictionary = BASE_STAGES[n - 1].duplicate(true)
		base["unlockLevel"] = n
		base["signature"] = "base:" + str(base.command)
		return base
	var index: int = n - 21
	var primary_index: int = index % EFFECTS.size()
	var variant: int = int(index / EFFECTS.size())
	var secondary_index: int = (primary_index + variant + 1) % EFFECTS.size() if variant < 27 else (primary_index + 5 + variant - 27) % EFFECTS.size()
	var delivery: String = "paired" if variant < 27 else DELIVERIES[variant - 27]
	var name_text: String = "%s＋%s" % [EFFECT_NAMES[primary_index], EFFECT_NAMES[secondary_index]]
	var detail: String = "先%s，0.35 秒后再%s。" % [EFFECT_DESCRIPTIONS[primary_index], EFFECT_DESCRIPTIONS[secondary_index]]
	if variant >= 27:
		name_text = "%s·%s与%s" % [DELIVERY_NAMES[variant - 27], EFFECT_NAMES[primary_index], EFFECT_NAMES[secondary_index]]
		detail = "%s：%s；%s。" % [DELIVERY_DESCRIPTIONS[variant - 27], EFFECT_DESCRIPTIONS[primary_index], EFFECT_DESCRIPTIONS[secondary_index]]
	return {"command":"power_%04d" % n,"key":"Q / 技能面板","name":name_text,"description":detail + "在技能面板选中后按 Q，也可装入快捷栏或点击施放。前面能力继续保留。","unlockLevel":n,"primary":EFFECTS[primary_index],"secondary":EFFECTS[secondary_index],"delivery":delivery,"signature":"%s|%s|%s" % [EFFECTS[primary_index],EFFECTS[secondary_index],delivery]}

static func unlock_level(command: String) -> int:
	for i in BASE_STAGES.size():
		if str(BASE_STAGES[i].command) == command: return i + 1
	if command.length() != 10 or not command.begins_with("power_"): return 0
	var suffix: String = command.trim_prefix("power_")
	if not suffix.is_valid_int(): return 0
	var number: int = suffix.to_int()
	return number if number >= 21 and number <= COUNT and command == "power_%04d" % number else 0
