# 微信小游戏构建（Canvas 版）

发行版本使用零 DOM Canvas 客户端（`apps/web`），不经过 Cocos。
Cocos 工程仅作历史存档，不再作为发版目标。

## 构建

```sh
npm run build:wechat          # = node tools/build-wechat.mjs
```

输出 `dist-wechat/`：

| 文件 | 说明 |
| --- | --- |
| `game.js` | Canvas 客户端 IIFE 包（约 0.37 MB） |
| `art/`、`assets/cat/` | 转码后的 PNG/JPEG 资源（约 3.2 MB） |
| `game.json` | 竖屏、无状态栏 |
| `project.config.json` | `compileType: game`，AppID 取 `WX_APPID` 环境变量，默认沿用现有小游戏 |

总包约 3.6 MB（主包上限 4 MB，已留余量）。脚本会在超过 4 MB 时返回非零退出码。

## 为什么必须转码

微信小游戏**不允许包内出现 `.webp`**（文件白名单），开发者工具会报
`file ... does not exist`，体验版上传也会失败。构建脚本把所有美术转为
PNG（透明图）或 JPEG（背景/缩略图），并按绘制尺寸缩放：

| 类别 | 上限 |
| --- | --- |
| 背景 | JPEG 900px, q70 |
| 缩略图 | JPEG 140px |
| 方块 | PNG 192px |
| 按钮 | PNG 104px |
| 角色 | PNG 320px |
| UI 面板 | PNG 480px |
| 猫（4 姿势） | PNG 360px |

浏览器版不受影响，仍使用 `public/` 下的 WebP；`assets.ts` 在检测到 `wx`
时自动把扩展名换成 `.png`/`.jpg`。

## 测试

1. 微信开发者工具导入 `dist-wechat/`（不是仓库根目录）；
2. 首次编译后确认 Console 无 `file ... does not exist`；
3. 真机预览检查触摸、胶囊避让、音效、存档、弱网加载。

本地没有开发者工具时，可以用 `wx` shim 在浏览器里跑通构建产物（脚本见
提交历史中的 `dist-wechat/test.html` 临时页面），验证渲染与触摸逻辑。

## 已知限制

- 字体不再内嵌 Noto（CSS 在微信不可用），使用系统字体，中文正常；
- 排行榜仍是占位页，开放数据域好友榜未接入；
- 广告位 ID 未配置时所有激励入口自动降级为“暂不可用”；
- 埋点走 `wx.reportEvent`，需在微信后台注册事件才会出数据。
