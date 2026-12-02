import { ART_FILES } from './art-files';

const baseUrl = (() => {
  try {
    return (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
  } catch {
    return './';
  }
})();

const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;

export type ArtKey = keyof typeof ART_FILES;
export const ART: Record<ArtKey, string> = Object.fromEntries(
  Object.entries(ART_FILES).map(([key, file]) => [key, `${normalizedBase}art/circuit-craftsman/${file}`]),
) as Record<ArtKey, string>;

export type CatPoseKey = 'idle' | 'wave' | 'salute' | 'celebrate';
export const CAT_ART: Record<CatPoseKey, string> = {
  idle: `${normalizedBase}assets/cat/cat-idle.png`,
  wave: `${normalizedBase}assets/cat/cat-wave.png`,
  salute: `${normalizedBase}assets/cat/cat-salute.png`,
  celebrate: `${normalizedBase}assets/cat/cat-celebrate.png`,
};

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
];
