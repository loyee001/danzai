extends RefCounted
## Browser and native clients speak the same small, ephemeral room protocol.
const Sim = preload("res://scripts/race_sim.gd")
const HEADER := 16
const STRIDE := 14
var peer: WebSocketPeer
var greeting := ""
var age := 0.0
var host_address := "ws://127.0.0.1:4177/race-room"


func open(message: Dictionary) -> bool:
	close()
	age = 0
	if OS.has_feature("web"):
		host_address = str(JavaScriptBridge.eval("(location.protocol==='https:'?'wss://':'ws://')+location.host+'/race-room'"))
	greeting = JSON.stringify(message)
	peer = WebSocketPeer.new()
	peer.inbound_buffer_size = 256 * 1024
	peer.outbound_buffer_size = 128 * 1024
	if peer.connect_to_url(host_address) == OK: return true
	peer = null
	return false


func close() -> void:
	if peer and peer.get_ready_state() != WebSocketPeer.STATE_CLOSED: peer.close()
	peer = null
	greeting = ""


func send(msg: Dictionary) -> void:
	if peer and peer.get_ready_state() == WebSocketPeer.STATE_OPEN:
		peer.send_text(JSON.stringify(msg))


func receive(dt: float) -> Array:
	if not peer: return []
	peer.poll()
	age += dt
	var state := peer.get_ready_state()
	if state == WebSocketPeer.STATE_CLOSED or (age > 9.0 and state != WebSocketPeer.STATE_OPEN):
		close()
		return [{"type":"closed", "reason":"连接已断开，请检查同一服务器上的房间，或直接开始单人赛。"}]
	if state != WebSocketPeer.STATE_OPEN: return []
	if not greeting.is_empty():
		peer.send_text(greeting)
		greeting = ""
	var packets := []
	while peer.get_available_packet_count() > 0:
		var raw := peer.get_packet()
		if peer.was_string_packet():
			var obj: Variant = JSON.parse_string(raw.get_string_from_utf8())
			if obj is Dictionary: packets.append(obj)
		else:
			packets.append(raw)
	return packets


func broadcast(sim: Sim, countdown: float) -> void:
	if peer and peer.get_ready_state() == WebSocketPeer.STATE_OPEN and peer.get_current_outbound_buffered_amount() < 25000:
		peer.put_packet(pack_frame(sim, countdown))


static func pack_frame(sim: Sim, countdown: float) -> PackedByteArray:
	var out := PackedByteArray()
	out.resize(HEADER + STRIDE * sim.runners.size())
	out.encode_u16(0, sim.runners.size())
	out.encode_u16(2, sim.finished)
	out.encode_u32(4, roundi(sim.clock * 1000))
	out.encode_u16(8, maxi(0, roundi(countdown * 1000)))
	sim.stream_id += 1
	out.encode_u32(10, sim.stream_id)
	for r in sim.runners:
		var i := HEADER + r.id * STRIDE
		out.encode_s16(i, roundi(r.pos.x * 100))
		out.encode_s16(i + 2, roundi(r.pos.y * 100))
		out.encode_s16(i + 4, roundi(r.pos.z * 100))
		out.encode_u16(i + 6, r.place)
		out.encode_u8(i + 8, mini(255, r.falls))
		out.encode_u8(i + 9, roundi(r.spin * 100))
		out.encode_u8(i + 10, roundi(r.shout * 100))
		out.encode_u8(i + 11, roundi(r.impact * 100))
		out.encode_u16(i + 12, mini(65535, r.bumps))
	return out


static func apply_frame(sim: Sim, data: PackedByteArray) -> bool:
	if data.size() != HEADER + STRIDE * sim.runners.size() or data.decode_u16(0) != sim.runners.size(): return false
	var seq := data.decode_u32(10)
	if seq <= sim.stream_id: return false
	var time := data.decode_u32(4) * 0.001
	var delta := maxf(time - sim.clock, Sim.STEP)
	sim.clock = time
	sim.stream_id = seq
	sim.finished = data.decode_u16(2)
	for r in sim.runners:
		var i := HEADER + r.id * STRIDE
		var feet := Vector3(data.decode_s16(i), data.decode_s16(i + 2), data.decode_s16(i + 4)) * 0.01
		r.previous = feet if r.pos.distance_squared_to(feet) > 24 else r.pos
		r.pos = feet
		r.vel = (r.pos - r.previous) / delta
		r.ground = absf(feet.y) < 0.01
		r.place = data.decode_u16(i + 6)
		if r.place and not r.time: r.time = time
		r.falls = data.decode_u8(i + 8)
		r.spin = data.decode_u8(i + 9) * 0.01
		r.shout = data.decode_u8(i + 10) * 0.01
		r.impact = data.decode_u8(i + 11) * 0.01
		r.bumps = data.decode_u16(i + 12)
	return true
