# 蛋仔吃豆岛 · Godot

本目录是真正的 Godot 4.5 项目。游戏循环、角色碰撞、场景和界面运行于 GDScript / Godot；运行时不调用原来的 JavaScript 游戏引擎。

用 Godot 4.5.1 或兼容版本导入 `project.godot`，按 F6/F5 游玩。默认从闯关第 1 关开始；游戏内可选 1000 个闯关和输入 `DZ-001` 至 `DZ-1000` 游玩吃豆地图。

## 操作

- WASD / 方向键行走；Space 跳跃；Shift 滚动；E 飞扑。
- 键盘与屏幕方向按钮按镜头画面映射，上为向前、右为画面右侧；全图视角使用同一映射。启动画面、窗口与网页图标沿用原蛋仔标志。
- F / J 攻击：单击一次攻击，按住每 0.3 秒攻击一次；1/2/3 选择玩具锤、泡泡发射器、能量剑。
- Z 喷气背包、X 垫脚箱（空中可落脚）、C 抛出并锁定钩爪、G 咸鱼打击。道具必须在场景中拾取。
- 同时按住 R、U、O 复位，冷却 10 秒。Esc 暂停；M 全图视角。也可使用界面触摸按钮。
- 达标或进入最终门后出现实体奖励；可继续领取或前往下一关。未领取奖励及背包跨图保留。

## 数据与构建

`data/scenes.zip` 内含 2000 个 gzip JSON 场景；`data/catalog.json` 保存 1000 个闯关目录、100 档敌人、8 个形象和道具配置。超长关卡使用不超过 550 米的本地路段，累计毫米距离使用 Godot 的 64 位整数。最高关全长为 1,000,000,000,000,000 米；界面始终显示完整数字。

每连续 10 关恰有 5 关带故意设计的隐藏套路（共 199 个跳终点、301 个假存档）；第 990–1000 关禁止跳终点。机关只在首段出现，没有揭示触发位置的牌子。

重建数据：在仓库根目录执行 `node tools/export-godot-data.mjs`。只重打归档可加 `--pack-only`。JavaScript 仅用于构建数据，最终 Godot 项目可以独立运行。

网页导出：先用下面的脚本从 Godot 官方导出包提取约 9.4 MB 的单线程网页模板（不会下载整个导出包），然后执行：

```sh
python3 tools/fetch-godot-web-template.py
godot --headless --path godot --export-release Web ../dist/godot/index.html
node server.mjs
```

默认网页入口优先打开已导出的 Godot 版。未导出时会保留原网页版入口。网页导出文件是构建产物，不纳入 Git；源码、中文字体及离线场景数据均纳入 Git。

## 验证

```sh
godot --headless --path godot --script res://tests/data_audit.gd
godot --headless --path godot --script res://tests/runtime_smoke.gd
godot --headless --path godot --script res://tests/tricks_physics.gd
godot --headless --path godot --script res://tests/supplies_regression.gd
godot --headless --path godot --script res://tests/screen_controls.gd
```

数据审计覆盖 2000 场景的哈希、分值门槛、频率和边界。运行测试使用原生角色物理验证首关通关、实体奖励及复位。超长关卡只验证本地分段与精确账本，不声称人工走完极大距离。

中文字体使用 Noto Sans SC，许可证见 `assets/fonts/OFL.txt`。场景、人物和道具模型均由代码生成。
