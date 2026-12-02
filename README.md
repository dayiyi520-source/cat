# Circuit Craftsman / 电路小工匠

轻量、完整可玩的 agent 网页游戏案例。使用 Phaser 3、TypeScript 和 Vite，默认英文，可在设置中切换中文。

## 游戏内容

- 120 个关卡、4 个区域（40 个手工 + 80 个生成），棋盘从 4×4 扩展至 7×7。
- 鼠标、触控和键盘旋转；相向接口才连通，支持分支、回路和替代解。
- 撤销、重开、后台可行解提示、三星评分、逐关解锁与灯泡外观。
- 本地保存进度、最佳成绩、未完成局面、语言、声音和动画偏好。
- 卡通美术、流动电流、亮灯反馈及中英文 Logo；适配桌面和移动布局。
- 无需账号，不含广告、支付或在线排行榜。

完成得 1 星，不超过 `ceil(1.5S)` 步得 2 星，不超过参考步数 `S` 得 3 星。提示只高亮，使用后本次最高 2 星；撤销不退还累计步数，重开重置本次尝试。

## 运行与构建

需要 Node.js 20.19+ 或 22.12+。OhMyGame 管理编辑器预览；独立环境可用 `npm run dev`。

```sh
npm ci
npm test
npm run build
```

构建不需要系统美术工具。装有 `ffmpeg` 时，测试会额外解码 WebP 检查灯泡结构、接口、管身、设置面板和 Logo；未安装时明确跳过像素测试，文件头、尺寸、哈希、素材完整性、游戏逻辑和 Canvas 测试仍运行。

发布输出为 `dist/`，使用相对资源路径，可部署到子目录。

小游戏版使用同一份玩法逻辑：在 Cocos Dashboard 中把空项目创建到 `apps/minigame`，然后执行 `node tools/sync-minigame.mjs` 同步 core 与美术，再用 Cocos 的「微信小游戏」构建目标发布。两个端互不影响，`npm run dev` / `npm run build` 始终只构建 web 版。字体已嵌入 CSS，不依赖 CDN；第三方许可证随构建输出。

## 项目结构

| 路径 | 用途 |
| --- | --- |
| `packages/core/src/` | 120 关数据、电路规则、提示、状态、存档与双语文案（平台无关） |
| `apps/web/src/` | web 版 Phaser 棋盘、DOM 界面与浏览器适配 |
| `apps/minigame/` | 微信小游戏版（Cocos Creator 3.8，见 [改造方案](docs/cocos-minigame-architecture.md)） |
| `tools/sync-minigame.mjs` | 把 core 与美术同步进 Cocos 项目 |
| `apps/web/src/art-files.ts` | 游戏唯一素材加载清单 |
| `public/art/circuit-craftsman/` | 47 张实际使用的 WebP，游戏与 Canvas 共用 |
| `assets/concept.webp` | 设计文档的压缩概念图 |
| `canvas/` | 原设计文档、两个精简画板、素材引用与布局 |
| `tests/` | 关卡、规则、存档、双语、美术和 Canvas 回归 |

## 案例资料

- [游戏设计文档](canvas/documents/970b066d-a80e-49c4-910e-a6f60f7d9526.md)
- [素材说明](public/art/circuit-craftsman/README.md)
- [代理指南](AGENTS.md)与[素材和第三方代码许可](CREDITS.md)
- [素材清单](public/art/circuit-craftsman/manifest.json) 与 [验证记录](public/art/circuit-craftsman/validation.json)
- [概念图](assets/concept.webp)、[英文 Logo](public/art/circuit-craftsman/branding/logo-small-en.webp)、[中文 Logo](public/art/circuit-craftsman/branding/logo-small.webp)

## 轻量化约定

图片由 146 张、约 103.4 MiB，精简为 48 张、约 4.9 MiB，减少约 95%。其中 47 张为游戏成品，另一张为概念图。43 张 PNG 成品改为无损 WebP，尺寸、透明度和可见 RGB 均保持一致；四张已调色的运行背景直接保留原 WebP。加载画面与顶栏共用中英文小 Logo。

Canvas 保留原设计正文与概念图，以及灯泡、管道、设置框、四区域背景和双语 Logo 等关键成品。保留节点和素材的 ID，删除历史生成节点、未使用资产和陈旧布局引用。

本项目是**成品案例，而不是完整生成过程归档**。历史生成母版、参考副本、加工图层、预览合集、未使用图片和生成历史已移除，依赖它们的加工、字体重建和打包脚本及开发依赖也已移除。不再提供全量美术重建或原素材 ZIP。

`dist/` 可以由构建再生成，不保留在案例源码中；`node_modules/` 与编辑器缓存也不纳入案例源码。当前编辑器预览所需依赖和缓存保留在本机。

## 验证边界

30 项自动测试通过，覆盖 40 关可解性、参考步数、替代解与提示、评分、存档、双语完整性、WebP 文件和哈希、棋盘几何及精简 Canvas 引用。构建和 47 张发布图片逐字节比对通过。

压缩后在 `1280×800`、`390×844`、`360×640`、`844×390` 四个浏览器视口实测并截图，检查四区域、设置、双语和棋盘；鼠标 5 步通关第 11 关、触控 2 步通关第 1 关，均获得三星。完整范围记录在素材验证文件中。

未逐关人工通关，未进行移动真机、扬声器听音或发布托管测试。构建保留 `logic-solver` 上游 `eval` 和 Phaser 大分包提示，均不阻断构建。开发测试桥和跳关入口不会进入生产构建。
