# 猫咪小电工 / Circuit Craftsman

电路解谜小游戏：旋转导线，把电源接到每一盏灯。同一套零 DOM Canvas 客户端
同时构建网页版与微信小游戏版。

## 内容

- 80 个关卡、4 个区域（40 手工 + 40 生成，每区 20 关），4×4 → 7×7。
- 每日挑战（每天 3 关）、无尽模式（每 10 关换主题、限时/限步修饰词、连击）。
- 电量货币、提示 / 电钻 / 填补 / 扳手、每日宝箱、猫窝外养成。
- 三星评分、撤销、重开、参考步数目标、断点续玩。
- 首周任务、成就与图鉴、无尽三选一强化。
- 首次启动引导、每日镇民订单、猫窝声望长线成长。
- 中文文案、音效、减少动画、皮肤。

## 运行

```sh
npm ci
npm run dev          # 浏览器开发（http://localhost:3000）
npm test             # 规则 / 关卡 / 存档 / i18n / 资源回归
npm run build        # 网页产物 dist/
npm run build:wechat # 微信小游戏产物 dist-wechat/
```

需要 Node.js 20.19+ 或 22.12+。

## 微信小游戏

`npm run build:wechat` 会打包 Canvas 客户端、把美术转成微信允许的 PNG/JPEG，
并生成 `game.json` / `project.config.json`。用微信开发者工具导入
`dist-wechat/` 即可预览。细节见 [docs/wechat-canvas-build.md](docs/wechat-canvas-build.md)。

微信包体预算：主包 4 MB（当前约 3.6 MB），总包 30 MB。

## 结构

| 路径 | 用途 |
| --- | --- |
| `apps/web/src/` | 零 DOM Canvas 客户端：渲染、状态机、平台适配、资源 |
| `packages/core/src/` | 纯逻辑：规则、80 关、生成器、会话、存档、i18n、猫窝 |
| `public/art/circuit-craftsman/` | 47 张运行素材（浏览器用 WebP） |
| `public/assets/cat/` | 猫咪四姿势 |
| `tools/build-wechat.mjs` | 微信包构建脚本 |
| `tests/` | 回归测试 |
| `docs/` | 构建、埋点、玩法设计文档 |

## 文档

- [微信构建](docs/wechat-canvas-build.md)
- [埋点事件](docs/analytics-events.md)
- [IAA 玩法与道具](docs/iaa-gameplay-and-items.md)
