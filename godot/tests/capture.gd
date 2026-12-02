extends SceneTree

func _initialize() -> void:
	call_deferred("capture")

func capture() -> void:
	var game: Node = load("res://main.tscn").instantiate()
	root.add_child(game)
	for i in 10: await process_frame
	game.load_map(101)
	for i in 40:
		game.paused = false
		await process_frame
	await RenderingServer.frame_post_draw
	root.get_texture().get_image().save_png(ProjectSettings.globalize_path("res://../artifacts/godot-arena.png"))
	game.load_challenge(17)
	for i in 40: await process_frame
	await RenderingServer.frame_post_draw
	root.get_texture().get_image().save_png(ProjectSettings.globalize_path("res://../artifacts/godot-challenge.png"))
	quit()
