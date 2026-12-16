import { ART_FILES } from './art-files';
import subpackages from './subpackages.json';

const baseUrl = (() => {
  try {
    return (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
  } catch {
    return './';
  }
})();

const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;

// WeChat packages cannot contain .webp, so the mini-game build re-encodes art
// as PNG (JPEG for opaque backgrounds). Keep the browser build on WebP.
const wxRuntime = typeof (globalThis as unknown as { wx?: unknown }).wx !== 'undefined';
function runtimeFile(key: string, file: string): string {
  if (!wxRuntime || !file.endsWith('.webp')) return file;
  return file.replace(/\.webp$/, key.startsWith('background-') || key.startsWith('thumbnail-') ? '.jpg' : '.png');
}

export type ArtKey = keyof typeof ART_FILES;
export type SubpackageName = keyof typeof subpackages;
export const SUBPACKAGE_KEYS = subpackages as Record<SubpackageName, ArtKey[]>;
export const ART_SUBPACKAGE: Partial<Record<ArtKey, SubpackageName>> = {};
for (const [pkg, list] of Object.entries(SUBPACKAGE_KEYS) as [SubpackageName, ArtKey[]][]) {
  for (const key of list) {
    ART_SUBPACKAGE[key] = pkg;
  }
}

export const ART: Record<ArtKey, string> = Object.fromEntries(
  Object.entries(ART_FILES).map(([key, file]) => {
    const sub = wxRuntime ? ART_SUBPACKAGE[key as ArtKey] : undefined;
    const prefix = sub ? `${normalizedBase}subpackages/${sub}/` : normalizedBase;
    return [key, `${prefix}art/circuit-craftsman/${runtimeFile(key, file)}`];
  }),
) as Record<ArtKey, string>;

export const PRELOAD_ART: ArtKey[] = [
  'tile-power',
  'tile-straight',
  'tile-elbow',
  'tile-tee',
  'tile-cross',
  'tile-bulb-off',
  'tile-bulb-on',
  'tile-obstacle',
  'tile-empty',
  'star-earned',
  'star-empty',
  'background-street',
  'background-campus',
  'background-station',
  'background-square',
  'thumbnail-street',
  'thumbnail-campus',
  'thumbnail-station',
  'thumbnail-square',
  'fx-rotation',
  'fx-bulb-ignition',
  'fx-hint-ring',
  'fx-current-particle',
  'bg-pattern-cream',
  'logo-main',
  'btn-primary-orange',
  'icon-dock-map',
  'icon-dock-workshop',
  'icon-dock-endless',
  'icon-dock-editor',
  'icon-settings',
  'icon-help',
  'icon-bulb',
  'icon-bolt',
  'icon-star',
  'icon-battery',
  'icon-chest',
  'icon-telegram',
  'btn-secondary-mint',
  'btn-secondary-blue',
  'btn-disabled-grey',
  'icon-shard',
  'icon-tool-drill',
  'icon-tool-wrench',
  'icon-tool-patch',
  'icon-lock',
  'icon-close',
  'icon-back',
  'cat-bed',
  'prop-cushion',
  'prop-lamp',
  'prop-feeder',
  'prop-pinwheel',
  'prop-post',
  'prop-shelf',
  'cat-outfit-engineer',
  'cat-outfit-astronaut',
  'cat-outfit-vest',
  'cat-outfit-hoodie',
  'cat-outfit-overalls',
  'cat-outfit-tuxedo',
  'cat-pose-celebrate',
  'cat-pose-idle',
  'cat-pose-salute',
  'cat-pose-wave',
  'cat-acc-goggles',
  'cat-acc-scarf',
  'cat-acc-crown',
  'cat-acc-cape',
  'cat-acc-crown-only',
  'cat-resident-orange',
  'cat-resident-siamese',
  'cat-resident-calico',
  'cat-resident-grey',
  'bulb-sunlight',
  'bulb-mint',
  'bulb-ocean',
  'bulb-rose',
  'tile-ice',
  'cat-action-patch',
  'cat-outfit-raincoat',
  'cat-action-drill',
  'cat-state-shock',
  'cat-action-wrench',
  'tile-dual-power',
  'tile-oneway',
  'tile-pit',
  'tile-bridge',
  'tile-switch',
  'tile-rock',
  'panel-modal',
];

export const MAIN_PRELOAD_ART: ArtKey[] = PRELOAD_ART.filter((key) => !ART_SUBPACKAGE[key]);
