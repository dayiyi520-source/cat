# 小游戏端（Cocos Creator 3.8.8）改造方案

> 目标：web 版保持现状可发布，小游戏版用 Cocos Creator 重做表现层，**玩法逻辑只有一份**。
> 引擎：本机已安装 Cocos Creator 3.8.8（`/Applications/Cocos/Creator/3.8.8`）。

## 1. 仓库结构

```
Circuit Craftsman/
├── apps/
│   ├── web/                 # 现有 Phaser + DOM 版本（Vite）
│   │   ├── src/             # main.ts / board.ts / audio.ts / assets.ts / style.css
│   │   └── vite.config.ts
│   └── minigame/            # Cocos Creator 项目（在 Dashboard 里创建）
│       └── assets/
│           ├── scenes/main.scene
│           ├── scripts/GameRoot.ts        # 手写、纳入版本管理
│           ├── scripts/core/              # 同步产物（勿手改）
│           ├── scripts/generated/art-map.ts
│           └── resources/art/             # 同步产物（勿手改）
├── packages/core/src/       # 共享纯逻辑：rules / levels / session / save / i18n
├── public/art/              # 唯一美术源（47 张 WebP）
├── tools/sync-minigame.mjs  # core + 美术 -> Cocos 项目
└── tests/                   # 继续覆盖 core 与 web
```

依赖方向：`apps/web → packages/core ← apps/minigame`，`packages/core` 不允许引用 DOM、`wx`、Phaser、Cocos。

**为什么是"复制同步"而不是软链/公共 node_modules**：Cocos 只编译 `assets/` 内的脚本，`assets` 外的 TS 不会被资源数据库收录。因此 core 以"同步产物"的形式进入项目，`tools/sync-minigame.mjs` 是唯一入口。

## 2. 已完成的改动（本次）

- 仓库拆成 npm workspaces：`apps/web`、`packages/core`。
- `games/*` 纯逻辑迁入 `packages/core`，`session` 不再直接读写 `localStorage`，改由宿主注入 `ProgressStore`（web 用 localStorage，小游戏用 `wx.*StorageSync`）。
- `npm test`（30 项）与 `npm run build` 均通过，web 产物仍是 7.2 MB 的 `dist/`。
- `tools/sync-minigame.mjs`：同步 5 个 core 模块、生成 `geometry.ts`、把 47 张图转 PNG 或保留 WebP 并生成 `art-map.ts`。

## 2.5 当前状态（第一版可玩）

已在 `apps/minigame` 跑通端到端：

- 场景 `assets/scene.scene`，Canvas 下挂 `GameRoot`（压缩 uuid 绑定，脚本改动不影响场景）。
- 运行时构建全部 UI（无 prefab）：标题、棋盘、步数/灯泡/星级、撤销/重开/提示/选关按钮、结算面板、选关网格。
- 复用 `packages/core`：旋转、撤销、重开、三星评分、解锁、存档（`wx.*StorageSync` 或浏览器 localStorage）、中英文案。
- 战役扩到 120 关（40 手工 + 80 生成），选关按区域分页（4 个 tab × 30 关）。
- 区域规则：街角单线入门、校园分支供电、车站障碍绕行、广场多灯综合（生成参数差异化，无失败判定）。
- 提示改为「参考解差集」实现：不依赖 SAT solver 与 Worker，零包体成本，使用后同样限 2 星。
- 美术走 Asset Bundle `art`（`assets/bundles/art`），`tools/sync-minigame.mjs` 生成。

验证方式（本机已跑通）：

```sh
# 1. 构建 web-mobile（调试版才有 __dsh 测试句柄）
env -u ELECTRON_RUN_AS_NODE /Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/MacOS/CocosCreator \
  --project "$PWD/apps/minigame" --build "platform=web-mobile;debug=true"

# 2. 起静态服务（任选端口）
(cd apps/minigame/build/web-mobile && python3 -m http.server 8124 &)

# 3. 无头回归：4×4 / 5×5 / 7×7 各解一关并截图
node tools/cocos-smoke.mjs http://127.0.0.1:8124 tmp/cocos-smoke
```

### 微信构建结果（已验证）

| 项 | 体积 | 说明 |
| --- | --- | --- |
| 主包 | **1.86 MB** | 引擎 1.5 MB + 启动脚本/适配层 |
| `art` 分包 | 1.6 MB | 方块、按钮、UI、特效、Logo |
| `region-street` / `campus` / `station` / `square` | 0.46–0.51 MB | 每区域一张 JPEG 背景，按需加载 |
| 首局可玩总下载 | **≈ 3.96 MB** | 主包 + art + 当前区域 |

对比改造前：主包 18 MB（全部资源塞在主包、引擎未裁剪）。关键改动：

1. **引擎裁剪**：关闭 `physics-2d`、`particle-2d`、`video`、`webview`、
   `tiled-map`、`spine`、`spine-3.8`、`dragon-bones`、`mask`、`rich-text`，
   `cocos-js` 从 2.5 MB 降到 1.5 MB。
2. **按职责拆包**：`art`（共享）+ 每区域一个 `region-*`；背景为不透明图，
   转 JPEG（82 质量）后每张从 1.3 MB 降到 ~0.33 MB。
3. **只同步用到的素材**：角色、道具、缩略图、未使用特效不再进包（约省 2 MB）。
4. **加载进度界面**：`art` 分包下载时显示 Logo、进度条与百分比，
   不再黑屏。
5. **安全区与胶囊避让**：`platform/Screen.ts` 读取 `wx.getMenuButtonBoundingClientRect`
   与 `safeArea`，标题栏下移到胶囊下方，底部工具栏抬到安全区之上。

### 构建命令

```sh
# 同步逻辑与美术（先跑，否则资源目录为空）
node tools/sync-minigame.mjs

# 微信小游戏
env -u ELECTRON_RUN_AS_NODE /Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/MacOS/CocosCreator \
  --project "$PWD/apps/minigame" --build "platform=wechatgame"

# 无头回归（需要 debug 构建提供 __dsh 句柄）
env -u ELECTRON_RUN_AS_NODE ... --build "platform=web-mobile;debug=true"
(cd apps/minigame/build/web-mobile && python3 -m http.server 8124 &)
node tools/cocos-smoke.mjs http://127.0.0.1:8124 tmp/cocos-smoke
```

### 仍待优化

- 引擎启动到首帧之间（主包下载 + 场景加载）仍是黑屏，WeChat 自身有下载进度；
  后续可用自定义启动图/`useSplashScreen` 对齐品牌。
- 每区域背景 1536×1024 JPEG，真机上大屏 7×7 会略微放大，可再出 2x 版本。
- `webp` 方案未启用（需真机验证解码），当前 PNG/JPEG 已满足包体。

## 3. Cocos 项目配置

新建项目：Cocos Dashboard → 新建 → **Empty (2D)** → 路径选本仓库 `apps/minigame`。

| 设置项 | 值 | 原因 |
| --- | --- | --- |
| 设计分辨率 | 750 × 1334，Fit Width | 竖屏，主流机型等比 |
| 屏幕方向 | 竖屏 | 小游戏主流形态；棋盘 7×7 竖屏可容纳 |
| 渲染 | 2D，关闭 3D/物理/粒子 | 减包体 |
| 引擎裁剪（项目设置 → 功能裁剪） | 关闭 3D、物理、粒子、Spine/DragonBones、TiledMap、Video、WebView、WebGL2 | 引擎体积是主包大头 |
| 首场景 | `assets/scenes/main.scene` | 构建必需 |

### 包体预算（首包 4 MB 硬限制）

| 项 | 预算 |
| --- | --- |
| Cocos 引擎（裁剪后） | 1.6–2.4 MB（社区实测 2D 项目 cocos-js 约 1.64 MB、主包约 1.94 MB） |
| 首区美术（街角 4×4 + UI 图集） | 0.8–1.0 MB |
| 业务代码 + core | 0.2 MB |
| 字体/其它 | ≤ 0.2 MB |
| 余量 | ≥ 0.4 MB |

超出时的顺序：① 引擎裁剪 → ② 美术转 Asset Bundle 分包 → ③ 背景降分辨率 → ④ 压缩纹理（ASTC/ETC2）。

关于「分离引擎」（微信引擎插件）：它在构建面板的微信小游戏选项里，勾选即用，但**官方 FAQ 明确引擎代码仍会计入首包**，收益只是后续启动快 0.5–2 s；且仅在内置引擎 + 非调试模式 + 纯 JS 模式下生效，需要基础库 ≥ 2.9.0。**不要把它当作 4 MB 的兜底方案**，主包体积仍要靠裁剪与分包。

### 分包

`assets/resources/art` 先保持单 bundle，等首包压不下来再改造：
1. 新建 `assets/bundles/region-street/`、`region-campus/` 等目录；
2. 目录属性勾选 **Bundle**（名 `region-*`，优先级低于主包）；
3. 构建面板把 **主包压缩类型** 设为「小游戏分包」，构建后 `game.json` 自动生成 `subpackages`；
4. 首页只预载 `region-street`，切区时 `assetManager.loadBundle`。

## 4. 场景与脚本

```
Canvas (UITransform, Canvas, Widget, Camera)
└── GameRoot (GameRoot.ts)
    ├── Backdrop       Sprite：当前区域背景
    ├── BoardRoot      Node
    │   ├── Tiles      9×N Sprite（按需创建/复用）
    │   ├── Wires      Graphics：已通电连线与流动光点
    │   └── Effects    Node：旋转、灯泡点亮、通关特效
    ├── Hud            Node：关卡名/步数/灯泡数/星级
    └── Screens        Node：选关、结算、设置弹层
```

| 脚本 | 职责 | 备注 |
| --- | --- | --- |
| `GameRoot.ts` | 启动入口，创建子节点、绑定输入、驱动 `GameSession` | 唯一挂在场景上的组件 |
| `BoardView.ts` | 根据 `level.size` 布局格子，Sprite 池 | 复用 web `board.ts` 的几何公式（`circuit-art-geometry.json`） |
| `TileView.ts` | 单格旋转补间、点亮态、悬停/选中 | `tween(node).to(0.12, { angle: -90 })` |
| `Hud.ts` | 步数、灯泡计数、星级 | Label + Sprite |
| `SaveWx.ts` | `ProgressStore` 的 wx 实现 | `wx.getStorageSync / setStorageSync` + debounce |
| `AudioWx.ts` | 合成音效 | `wx.createWebAudioContext`，首次触摸初始化 |
| `AdsWx.ts` | 广告位封装 | 激励视频 + 插屏，频控与降级；`AD_UNITS` 待填 |
| `RankWx.ts` | 好友榜数据 | `wx.setUserCloudStorage` 上报无尽连击（榜单 UI 待做） |
| `AnalyticsWx.ts` | 埋点 | `wx.reportEvent`，事件表见 `docs/analytics-events.md` |
| 模式选择 / 每日 / 无尽 | `GameRoot.ts` | 随机关卡、限步/限时、连击、复活 |

输入：`node.on(Node.EventType.TOUCH_END)` + `UITransform.convertToNodeSpaceAR` 换算格子；欧氏距离 < 12 px 视为点击，避免滑动误触。

### 美术格式的取舍

Cocos 3.8 编辑器可以导入 `.webp`（导入器为 image），但《压缩纹理》的平台表里微信小游戏只支持 ASTC/ETC1/ETC2/PVR，**不会为微信产出 webp 压缩纹理**；真机解码依赖微信与机型，未验证。
因此 `tools/sync-minigame.mjs` 默认转 PNG，确认真机可行后再用 `--webp` 切回（包体会从约 15 MB 降到约 4.9 MB）。正式版建议：方块/UI/角色用 PNG，背景单独压成 JPG 或走压缩纹理。

## 5. 与 web 的差异对照

| 能力 | web | 小游戏 |
| --- | --- | --- |
| 渲染 | Phaser WebGL + HTML/CSS | Cocos 2D |
| 存储 | `localStorage` | `wx.*StorageSync`（同步阻塞，需 debounce） |
| 音频 | `AudioContext` | `wx.createWebAudioContext` |
| 提示 | SAT + Web Worker | 预计算提示表（后续） |
| 布局 | CSS 三栏 → 移动单栏 | 竖屏固定布局 + 胶囊避让 + 安全区 |
| 字体 | CSS 内嵌 Noto 子集 | 系统字体 + 图片标题 |

## 6. 命令行构建（已实测可用）

本机用 `ELECTRON_RUN_AS_NODE=1` 的 shell 环境会让 Cocos 启动器退化成 node，必须去掉该变量：

```sh
env -u ELECTRON_RUN_AS_NODE \
  /Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/MacOS/CocosCreator \
  --project "$PWD/apps/minigame" \
  --build "platform=wechatgame;debug=true"
```

产物：`apps/minigame/build/wechatgame`，用微信开发者工具打开该目录预览/上传。

注意：`debug=true` 在 CLI 里会被当成字符串并回退默认值，正式构建建议用 `configPath` 指向构建面板导出的 JSON；CLI 退出码 36 表示成功、34 表示构建失败。

## 7. 微信侧准备

- 小游戏 AppID（公众平台 → 小程序类目「游戏」）；没有则先用测试号 `touristappid` 走通流程。
- 微信开发者工具（本机未安装，需自行安装）。
- 本项目不联网、不加载远程资源，暂不需要配置 `downloadFile` 合法域名。
- 广告位 ID 在开通流量主（累计 UV > 500）后再填。

## 8. 验收（M1）

- [ ] `npm test` 全绿；`npm run build` 产出 web 版
- [ ] `node tools/sync-minigame.mjs` 无报错
- [ ] Cocos 预览可旋转方块、通电、通关
- [ ] 微信开发者工具真机预览：竖屏、安全区、触摸命中、音效
- [ ] 首包 ≤ 4 MB
