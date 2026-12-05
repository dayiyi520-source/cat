# 埋点事件与广告频控看板

> 目标：每一个广告触点、每一次通关/流失都能被量化，用来决定"哪个位加频控、哪个关要改难度"。
> 实现：`packages/core/src/analytics.ts`（平台无关 Tracker）+ `apps/web/src/platform/WeChatAdapter.ts` 的 `track()`（`wx.reportEvent`，devtools 下 console 输出）+ `apps/web/src/PlatformAdapter.ts` 的 Web 实现（仅 DEV console）。

## 1. 事件表

所有事件自动带 `t`（本次启动后的秒数）。布尔值上报为 1/0，字符串截断到 60 字符。

| 事件 | 参数 | 触发点 |
| --- | --- | --- |
| `app_open` | `lang`, `coins` | 启动完成、UI 建好 |
| `level_start` | `mode`(campaign/daily/endless), `stage`, `size`, `bulbs`, `limit`, `time` | 进入任意关卡/轮次关卡 |
| `level_win` | `mode`, `stage`, `moves`, `stars`, `hint`(0/1), `sec` | 通关 |
| `level_lose` | `mode`, `stage`, `reason`(steps/time), `moves` | 步数用尽 / 超时 |
| `level_quit` | `mode`, `stage`, `moves` | 未通关就返回选关/结束本轮 |
| `hint_use` | `source`(free/stock/ad), `mode` | 使用提示 |
| `shuffle_use` | `source`(coins/ad), `mode` | 使用重排 |
| `ad_request` | `reason`(hint/daily-revive/daily-steps/endless-revive/endless-reroll/double/tool-refill), `mode` | 点击需要广告的按钮 |
| `ad_result` | `reason`, `ok`(0/1), `ms`, `mode` | 激励视频结束/失败 |
| `revive` | `mode` | 复活成功 |
| `coin_gain` / `coin_spend` | `amount`, `source`(clear/run/double/shuffle/…) | 金币变动 |
| `daily_clear` | `stages`, `streak` | 每日三关全清（含 +30 奖励） |
| `endless_end` | `streak`, `stage`, `best` | 结束无尽一轮 |
| `share` | `mode`, `stage`, `stars` | 点击分享成绩卡 |
| `upgrade_pick` | `upgrade`, `stage` | 无尽模式三选一强化 |
| `quest_claim` | `id` | 领取首周任务奖励 |
| `achievement_claim` | `id` | 领取成就奖励 |
| `settings_change` | `key`(muted/motion/skin), `value` | 设置变更 |

## 2. 微信后台接入

1. 小程序后台 →「数据分析」→「自定义分析」→ 新建事件；
2. 事件 ID 与上表**同名**，参数名逐个添加（`wx.reportEvent(eventId, data)` 只认已注册字段）；
3. 每个事件参数 ≤ 20 个，字符串值建议 ≤ 60 字符，数字保留两位小数（上报层已做处理）；
4. 正式包验证：微信开发者工具 → 调试器 → Storage/Network 或「数据分析 → 实时日志」确认事件到达。

> 不采集任何个人信息，只上报数值与枚举；隐私协议里说明"游戏行为统计"即可。

## 3. 看板该看什么

| 指标 | 计算 | 用途 |
| --- | --- | --- |
| 广告填充率 | `ad_result.ok=1 / ad_request`（按 reason） | ok 率持续偏低说明该位广告库存差，需降频或换位 |
| 人均广告请求 | `ad_request` 次数 / DAU | 判断触点是否过密（>8 次/日要警惕） |
| 完播率 | `ad_result.ms` 分布 + ok | < 80% 检查是否出现"提前关闭"诱导 |
| 关卡漏斗 | `level_start → level_win / level_lose / level_quit` | 流失最高的 stage 就是难度问题 |
| 卡关率 | 同一 stage 的 `level_quit` / `level_start` | > 25% 需要降低难度或加大提示投放 |
| 提示依赖 | `hint_use.source` 分布 | free 占比过高说明提示太便宜，ad 占比高说明有付费意愿 |
| 经济循环 | `coin_gain` vs `coin_spend` 的 source 分布 | 金币净增过快会让广告失去价值 |
| 模式健康度 | 按 `mode` 分组的 win/lose/quit | 判断每日/无尽是否值得继续投入 |

## 4. 调优决策示例

- **提示位 ad ok < 60%**：把"看视频 +1 提示"改成"看视频 +2 提示"，或降低每日免费次数（3 → 2）看转化变化。
- **某 stage quit > 30%**：先用 `size/bulbs/limit` 定位是尺寸还是限步太紧，再决定是否放宽 `limit`。
- **无尽模式 `endless_end` 平均 streak < 3**：说明随机难度过陡，把步数上限从 `ref+12` 放宽到 `ref+16`。
- **插屏不出现**：检查 `INTERSTITIAL_EVERY/COOLDOWN` 与 `level 3` 门槛，`ad_request` 应能看到对应 reason。

## 5. 本地调试

开发构建里每个事件都会 `console.log('[analytics]', event, data)`，可直接在浏览器控制台或微信开发者工具 Console 里核对参数；正式包不打印。
