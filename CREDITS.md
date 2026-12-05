# Asset and Code Credits

Game code is distributed under this repository's Apache License 2.0. Bundled
third-party code and artwork retain the licenses listed below.

## Artwork and audio

The 47 runtime WebP images in `public/art/circuit-craftsman/`, the four cat
poses in `public/assets/cat/` and the cartographic assets were created for this
project. No external artwork packs or recorded audio are included.

- The WeChat build re-encodes artwork as PNG/JPEG because WeChat rejects
  `.webp` inside packages.
- Sound effects are synthesized at runtime by the platform adapters; there are
  no audio files in the repository.

## Runtime dependencies

| Package | Source | License | Distributed notice |
| --- | --- | --- | --- |
| logic-solver 2.0.1 | [meteor/logic-solver](https://github.com/meteor/logic-solver) | MIT | `dist/licenses/logic-solver.txt` |

## Fonts

No fonts are bundled. The canvas UI uses the system font stack
(`-apple-system`, `PingFang SC`, `Noto Sans SC`, `Microsoft YaHei`), so there is
no font license to distribute.
