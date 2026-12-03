# 数据看板与调优

## 1. 本地开发看板

Web 开发构建中打开：

```
http://localhost:3000/?dashboard=1
```

或在控制台执行 `window.__CORE__.toggleDashboard()`。面板展示：

- 安装日、活跃天数、D1 是否活跃、首周活跃天数
- 关卡开始 / 胜利 / 失败 / 退出与胜率
- 广告请求 / 结果 / 成功与填充胜率
- 提示次数、无尽三选一次数
- 通关数、星星、无尽最佳、每日/周签到、任务/成就、灯会纪念章、猫窝扩建

这些计数保存在本地存档（`Progress.stat*`、`activeDays`），仅用于开发调试，不上传、不包含个人信息。正式留存/漏斗仍以微信自定义分析为准。

## 2. 微信自定义分析接入

在 `docs/analytics-events.md` 的事件表注册同名事件与参数。建议优先建以下看板：

| 看板 | 指标 | 数据来源 |
| --- | --- | --- |
| 新手漏斗 | 打开 → 第 1 关开始 → 第 1 关通过 → 第 3 关通过 → 首次每日 | `app_open`、`level_start`、`level_win` |
| 关卡卡点 | 每关 `level_quit / level_start`、`level_lose / level_start` | `level_*` |
| 广告健康 | 按 reason 的 `ad_result.ok / ad_request`、`ad_result.ms` | `ad_request`、`ad_result` |
| 留存代理 | 安装日 + 1/3/7 天是否 `app_open` | 服务端/自定义分析按用户维度 |
| 周签到 | 每日 1 关盖章率、补签使用率、5 天完成率 | `daily_clear`（可补 `quest_claim`） |
| 无尽 | 每轮 `endless_end.streak`、三选一选择率 | `endless_end`、`upgrade_pick` |
| 经济 | `coin_gain` / `coin_spend` 的 source 分布 | 金币事件 |
| 灯会 | 每 3 天一轮的活动参与率、`event_start`、`event_clear`、纪念章获得 | 事件表 |

## 3. 调优决策

- 第 1 关 `level_quit / level_start > 25%`：先查首屏/引导，不要先降价。
- 某关卡关率 > 30%：看 `size/bulbs/limit`，放宽步数或增加提示曝光。
- 广告 `ok < 60%`：降频、换位，或把奖励从 +1 提到 +2。
- 三选一某选项选择率 < 10%：提高数值或从池中移除。
- 周签到第 5 天完成率 < 20%：考虑把补签次数提高到 2 次。
