# Circuit Craftsman: Agent Guide

A circuit puzzle game with 120 levels in four regions (40 authored, 80 generated). Rotate tiles
clockwise to connect the power source to every bulb. The web build is a
standalone Phaser 3 app; the WeChat mini-game build is a Cocos Creator 3.8
project that shares the same pure game logic.

## 微信小游戏与 HTML5 Canvas 跨平台全局规范（强制）

在后续所有代码中，必须严格遵守以下架构规范，以便代码能够零障碍迁移至微信小游戏（WeChat Mini Game）环境：

1. **零 DOM 依赖渲染**：所有游戏画面、UI 按钮、弹窗、文字和特效，必须全部绘制在单个 `<canvas>` 上，严禁使用 HTML 标签（如 `<div>`、`<button>`）或 CSS 来实现游戏界面与交互。
2. **平台接口隔离（Adapter 模式）**：核心逻辑与渲染层禁止直接调用 `window`、`document`、`localStorage`、`new Audio()` 或 `fetch()`。必须通过独立的 `PlatformAdapter.ts` 封装以下方法：
   - `getCanvas()`：获取主画布与逻辑尺寸 / DPR 适配信息
   - `onTouchStart / onTouchMove / onTouchEnd`：统一触摸与鼠标输入
   - `saveData(key, value) / loadData(key)`：本地存档
   - `playSound(name)`：音效播放
   - `requestFrame(callback)`：主循环驱动
3. **纯逻辑与渲染解耦**：将游戏状态机、数值计算、碰撞检测、关卡生成放在独立的 `GameCore.ts`（及 `packages/core/src/*`）中，不依赖任何平台特性。
4. **资源管理规范**：所有图片和音频必须通过统一的 `ResourceManager`（`ResourceManager.ts`）预加载，禁止使用 base64 内联大图或直接操作 `<img>` 标签加载。
5. **移动端竖屏优先**：默认按手机竖屏逻辑分辨率（`375×667` + `devicePixelRatio` 高清适配）设计布局与触控热区，并预留顶部状态栏与微信胶囊安全区（`safeTop`）。

## Layout

- `apps/web/` — 单 `<canvas>` 零 DOM 架构入口（`PlatformAdapter.ts`、`ResourceManager.ts`、`GameCore.ts`、`CanvasRenderer.ts`、`main.ts`）。
- `apps/minigame/` — Cocos Creator / 微信小游戏工程（共享核心逻辑 `packages/core/src/`）。
- `packages/core/src/` — 纯游戏规则、120 关战役、生成器、会话状态机、存档校验与 i18n，禁止引入任何 DOM / `wx` / 浏览器 API。
- `tools/sync-minigame.mjs` — 同步核心逻辑与资源到小游戏工程。
- `public/art/` & `public/assets/cat/` — 运行时贴图与猫咪角色资源。

## Run and check

Requires Node.js 20.19+ or 22.12+.

```sh
npm ci
npm run dev        # web dev server
npm test           # logic, i18n, art, canvas and workspace checks
npm run build      # static site in dist/
node tools/sync-minigame.mjs   # refresh the Cocos project after core/art edits
```

The build writes a static site to `dist/` with relative asset URLs. Fonts are
embedded in CSS; artwork and licenses are bundled locally. Pixel tests use
`ffmpeg` when available and report skips otherwise.

## Module map

| Area | Files |
| --- | --- |
| Authored layouts and the level builder | `packages/core/src/levels.ts` |
| 120-level campaign composition | `packages/core/src/campaign.ts` |
| Procedural levels (daily / endless) | `packages/core/src/generate.ts` |
| Ports, connectivity and star scoring | `packages/core/src/rules.ts` |
| Rotations, undo, hints and screen state | `packages/core/src/session.ts` |
| Progress schema and save validation | `packages/core/src/save.ts` |
| SAT-based hint search (web only) | `packages/core/src/solver.ts`, `apps/web/src/solver.worker.ts` |
| Phaser board, input and animation | `apps/web/src/board.ts` |
| DOM interface, dialogs and responsive layout | `apps/web/src/main.ts`, `apps/web/src/style.css` |
| English and Chinese text | `packages/core/src/i18n.ts` |
| Browser storage adapter | `apps/web/src/save.ts` |
| Synthesized sound effects | `apps/web/src/audio.ts` |
| Runtime artwork keys and URLs | `apps/web/src/art-files.ts`, `apps/web/src/assets.ts` |
| Tile geometry contract | `packages/core/src/circuit-art-geometry.json` |
| Embedded font subsets and licenses | `apps/web/src/fonts.css`, `apps/web/src/fonts/` |
| Artwork, dimensions, hashes and validation notes | `public/art/circuit-craftsman/` |
| Design document, boards and asset references | `canvas/` |
| Regression tests | `tests/` |
| Static artwork and license packaging | `apps/web/vite.config.ts` |

## Editing rules

- Preserve reciprocal-port connectivity, alternate solutions and the scoring
  rules. Hint use caps the current attempt at two stars; undo does not refund
  moves; restart resets the attempt.
- Keep `packages/core` free of browser and mini-game APIs. Persistence goes
  through the injected `ProgressStore`.
- Keep runtime artwork in `public/art/circuit-craftsman/`. Update
  `apps/web/src/art-files.ts`, `manifest.json` and affected Canvas references
  together when changing assets. The web build publishes only files in the
  runtime list.
- Record third-party assets and code in `CREDITS.md`, retain their licenses,
  and use sources compatible with the repository's license requirements.
- Read `canvas/AGENTS.md`, its README and schemas before editing Canvas data.
  Keep board, node, document and asset IDs stable and run `npm test` to check
  references and layouts.
- Commit Cocos `.meta` files for hand-written assets (scripts, scenes). Never
  commit `library/`, `temp/`, `local/`, `build/` or `profiles/`.

## Browser checks

Check rotations, undo, restart, hints, victory, level selection, language and
settings at desktop and mobile sizes. In development,
`?playtest=1&level=11` loads a transient attempt without persisting changes;
`window.__OHMYGAME_PLAYTEST__.snapshot()` exposes state and layout, and
`reset()` restarts the current level. These hooks are excluded from production.

Tests cover all 120 reference solutions, generated levels, run modes (step and
time limits, streak), hints, scoring, save validation, translations, asset
hashes, geometry and Canvas references.

## Mini-game checks

After `node tools/sync-minigame.mjs`, build from the CLI (headless works on this
machine; `ELECTRON_RUN_AS_NODE` must be unset):

```sh
env -u ELECTRON_RUN_AS_NODE \
  /Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/MacOS/CocosCreator \
  --project "$PWD/apps/minigame" --build "platform=wechatgame;debug=true"
```

Then open `apps/minigame/build/wechatgame` in WeChat DevTools. Check portrait
layout, safe area, capsule avoidance, touch targets and audio.
