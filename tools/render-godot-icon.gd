extends SceneTree

func _initialize() -> void:
	var image := Image.new()
	var result: Error = image.load_svg_from_string(FileAccess.get_file_as_string("res://assets/icon.svg"), 4.0)
	if result != OK:
		quit(1)
		return
	quit(image.save_png("res://assets/icon.png"))
