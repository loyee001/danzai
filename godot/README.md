# 蛋仔游乐园 · Godot

本目录是真正的 Godot 4.5 项目。游戏循环、角色碰撞、场景和界面运行于 GDScript / Godot；运行时不调用原来的 JavaScript 游戏引擎。

用 Godot 4.5.1 或兼容版本导入 `project.godot`，按 F6/F5 游玩。默认从闯关第 1 关开始；游戏内可选 1000 个闯关和输入 `DZ-001` 至 `DZ-1000` 游玩吃豆地图。

新增免费「按键叠叠乐」1000 关：主界面左上角或闯关大厅进入，网页可使用 `#growth=1`。第 1 关只有移动，第 2 关新增 Space 跳跃，前 20 关保留原按键；每过一关再增加一种能力，已解锁的能力可继续使用。后 980 种能力由 28 个实际效果的不同双效果配方和 8 种额外释放方式构成，分别有实体造物、位移、控制敌人、尺寸和计分效果；不是 980 种完全独立的基础物理机制。主副效果按不同先后时机发动，能力的说明会列出实际效果。

第 21 关起按 **Q** 施放选中的能力，**Tab** 打开技能库，搜索名称或编号后可选中或装入 **1–8** 快捷栏；每种高级能力每关可施放 3 次，失败不扣。手机可以直接点击快捷槽或 Q 按钮。关卡列表和技能库分页，不一次创建 1000 个按钮。旧 20 关存档和现有进度保留，会员云存档也保存最高关数与 8 格配置；重玩低关不能使用未来技能。原有道具仍需拾取；本模式通关奖励是解锁下一种能力。普通 1000 关继续使用原操作。

## 比赛、岛屿和回放

- 左上角点「人机蛋比赛」，或打开 `#race`。选 `#race=2` 可与一个人机对决，`#race=500` 让一个玩家与 499 个人机同场。WASD 或方向键移动，F 推挤、Shift 翻滚、空格跳跃。落水后从检查点继续。
- 在比赛菜单选 2–500 个位置，点「创建房间」。好友在同一服务输入 6 位房间码，房主开赛后由人机补满空位。房主的 Godot 实例运行比赛物理。服务器通过 `/race-room` 转发输入和状态，房主离开后房间关闭。默认只监听本机，网页走同源 WebSocket，原生客户端默认连接本机 4177 端口。房间不保存战绩。
- 点「蛋仔岛屿」或打开 `#island`。黄箭头加速，蓝冰面会打滑。按住 Q 升空、B 下降，松开悬停。边缘有保护，500 米处有空气墙。普通补给 12 秒后刷新，护盾 100 秒后刷新。回到草坪恢复原背包。
- 暂停或结算后点「名场面回放」。遇到清零、摔碎、假存档、跳关彩蛋、冲线等事件，游戏保留事发前最多 5 秒和事发后最多 2 秒的画面。只记录游戏场景和简要状态，最近 3 段存放在当前设备。清除站点数据会清除网页回放。可关闭自动记录，切换原片或搞笑版，按空格暂停，左右键定位，以正常速度或 0.25 倍速导出 MOV。
- 按键叠叠乐第 15 关「反重力天梯」在起步平台按 K，再向前移动。反重力能升到 10 米，足够越过 9 米高的第一层平台。

## 操作

- WASD / 方向键行走；Space 跳跃；Shift 滚动；E 飞扑。
- 键盘与屏幕方向按钮按镜头画面映射，上为向前、右为画面右侧；全图视角使用同一映射。启动画面、窗口与网页图标沿用原蛋仔标志。
- F / J 攻击：单击一次攻击，按住每 0.3 秒攻击一次；1/2/3 选择玩具锤、泡泡发射器、能量剑。
- Z 喷气背包、X 垫脚箱（空中可落脚）、C 抛出并锁定钩爪、G 咸鱼打击。道具必须在场景中拾取。
- 同时按住 R、U、O 复位，冷却 10 秒。Esc 暂停；M 全图视角。也可使用界面触摸按钮。
- V 或背包「换形象」切换形象，原有 8 款始终免费。
- 达标或进入最终门后出现实体奖励；可继续领取或前往下一关。未领取奖励及背包跨图保留。

## 网页会员测试

网页右上角「会员中心」打开账号与会员页面，期间暂停游戏，关闭后回到游戏。必须通过仓库根目录的 `node server.mjs` 访问；原生 Godot 版保留免费玩法，暂不连接会员服务。会员仅增加外观、存档和创作功能，不改变道具、攻击或正式通关规则。

配置与测试支付说明见 [MEMBERSHIP.md](../MEMBERSHIP.md)。自建图通过 `#custom=地图ID` 载入 Godot，独立试玩，不记正式成绩或发正式奖励。网页使用 `web/shell.html` 加载会员桥接脚本，重新导出时需保留该自定义模板。

## 数据与构建

`data/scenes.zip` 内含 2000 个 gzip JSON 场景；`data/catalog.json` 保存 1000 个闯关目录、100 档敌人、8 个形象和道具配置。超长关卡使用不超过 550 米的本地路段，累计毫米距离使用 Godot 的 64 位整数。最高关全长为 1,000,000,000,000,000 米；界面始终显示完整数字。

每连续 10 关恰有 5 关带故意设计的隐藏套路（共 199 个跳终点、301 个假存档）；第 990–1000 关禁止跳终点。机关只在首段出现，没有揭示触发位置的牌子。

重建数据：在仓库根目录执行 `node tools/export-godot-data.mjs`。只重打归档可加 `--pack-only`。JavaScript 仅用于构建数据，最终 Godot 项目可以独立运行。

网页导出：先用下面的脚本从 Godot 官方导出包提取约 9.4 MB 的单线程网页模板（不会下载整个导出包），然后执行：

```sh
npm ci
python3 tools/fetch-godot-web-template.py
mkdir -p dist/godot
godot --headless --path godot --import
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
godot --headless --path godot --script res://tests/membership_state.gd
godot --headless --path godot --script res://tests/membership_sync.gd
godot --headless --path godot --script res://tests/growth_courses.gd
godot --headless --path godot --script res://tests/growth_powers.gd
godot --headless --path godot --script res://tests/growth_progress.gd
godot --headless --path godot --script res://tests/growth_hud.gd
godot --headless --path godot --script res://tests/growth_advanced_powers.gd
godot --headless --path godot --script res://tests/growth_thousand_progress.gd
godot --headless --path godot --script res://tests/antigravity_ladder.gd
godot --headless --path godot --script res://tests/portal_crossing.gd
godot --headless --path godot --script res://tests/shell_impact.gd
godot --headless --path godot --script res://tests/moment_archive.gd
godot --headless --path godot --script res://tests/party_island.gd
godot --headless --path godot --fixed-fps 60 --script res://tests/race_sim.gd
godot --headless --path godot --fixed-fps 60 --script res://tests/race_session.gd
npm test
# 以下测试需先在另一个终端运行 npm start
godot --headless --path godot --max-fps 60 --script res://tests/race_network.gd -- 4177
```

## 录制全模式实机视频

使用带图形界面的 Godot 4.5.1、Python 3 和 NumPy、FFmpeg。以下命令在仓库根目录的 Bash 中运行。每段用独立的临时进度控制角色移动和使用道具，按 30 帧录制游戏画面与事件时间，不读写玩家存档。录制目录会保留原始镜头，请预留约 2 GB 空间。

```bash
set -e -o pipefail
takes=$(mktemp -d)
echo "$takes"
parts=(crowd ice hook beans ladder workshop island duel)
for part in "${parts[@]}"; do
  godot --minimized --disable-render-loop --disable-vsync --audio-driver Dummy \
    --resolution 1920x1080 --fixed-fps 30 --path godot \
    --script res://tests/park_playthrough.gd -- "$takes" "$part"
  test -s "$takes/$part.json"
done
python3 tools/score-park.py "$takes"
cd "$takes"
cat "${parts[@]/%/.mjpg}" | ffmpeg -f mjpeg -framerate 30 -i pipe:0 -i score.wav \
  -f ffmetadata -i chapters.txt -map 0:v -map 1:a -map_metadata 2 -map_chapters 2 \
  -vf 'scale=in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p' \
  -c:v libx264 -crf 17 -colorspace bt709 -color_primaries bt709 -color_trc bt709 \
  -c:a aac -b:a 192k -movflags +faststart park.mp4
```

数据审计覆盖 2000 场景的哈希、分值门槛、频率和边界。运行测试使用原生角色物理验证首关通关、实体奖励及复位。超长关卡只验证本地分段与精确账本，不声称人工走完极大距离。

中文字体使用 Noto Sans SC，许可证见 `assets/fonts/OFL.txt`。场景、人物和道具模型均由代码生成。
