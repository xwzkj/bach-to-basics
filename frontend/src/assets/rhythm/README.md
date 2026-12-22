# 节奏练习音符贴图

`click.png`（tap）和 `hold.png`（hold）来自用户提供的 PhiPack；原始元数据见
`PhiPack.info.yml`（name: Phigros 官方资源包，author: Pigeon Games vs. My_Eric）。
Hold 采用 `holdAtlas: [50, 50]` 的首尾切片。

`hit_fx.png` 是同一资源包的打击特效图集：`hitFx: [5, 6]`，按 5 列 6 行共 30 帧、
0.5 秒播放；`hitFxScale: 1.02`。判定色沿用 Phira 的默认值（完美 `colorPerfect`、
良好 `colorGood`）。

`click.ogg` 是同一资源包的 Tap 打击音效；Phira 里 Hold 的命中音效也用 Click，
所以节奏训练的 tap/hold 用户命中都播放它，自动伴奏的钢琴不触发这个音效。
