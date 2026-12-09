// Pure dynamic weather & day-night simulation model (zero platform globals).
export type TimeOfDay = 'day' | 'night';
export type WeatherKind = 'clear' | 'rain' | 'snow';
export type WeatherPreset = 'auto' | 'day' | 'night' | 'rain' | 'snow';
export type WeatherKey = 'day' | 'night' | 'rain' | 'snow';
export type WeatherParticleMode = 'sunbeams' | 'stars' | 'rain' | 'snow';

export interface WeatherBackdropSpec {
  key: WeatherKey;
  /** Preferred level district regions (0=street, 1=campus, 2=station, 3=square) matching this weather */
  matchedRegions: readonly number[];
  /** Visual particle & lightning mode */
  particleMode: WeatherParticleMode;
  lightning: boolean;
  /** Atmospheric backdrop overlay tint color */
  backdropTint: string;
  /** Extra weather wash overlay */
  weatherWash: string;
  /** Weather badge / chip border & accent color */
  accentColor: string;
  /** Matching i18n keys for label, backdrop description, and settlement copy */
  labelKey: 'weatherDay' | 'weatherNight' | 'weatherRain' | 'weatherSnow';
  backdropDescKey: 'weatherBackdropDay' | 'weatherBackdropNight' | 'weatherBackdropRain' | 'weatherBackdropSnow';
  settlementDescKey: 'weatherSettleDay' | 'weatherSettleNight' | 'weatherSettleRain' | 'weatherSettleSnow';
}

export const WEATHER_BACKDROP_MAP: Record<WeatherKey, WeatherBackdropSpec> = {
  day: {
    key: 'day',
    matchedRegions: [1, 0],
    particleMode: 'sunbeams',
    lightning: false,
    backdropTint: 'rgba(255, 214, 148, 0.12)',
    weatherWash: 'rgba(255, 240, 190, 0.06)',
    accentColor: '#fbbf24',
    labelKey: 'weatherDay',
    backdropDescKey: 'weatherBackdropDay',
    settlementDescKey: 'weatherSettleDay',
  },
  night: {
    key: 'night',
    matchedRegions: [3, 2],
    particleMode: 'stars',
    lightning: false,
    backdropTint: 'rgba(14, 24, 58, 0.36)',
    weatherWash: 'rgba(15, 26, 56, 0.22)',
    accentColor: '#a78bfa',
    labelKey: 'weatherNight',
    backdropDescKey: 'weatherBackdropNight',
    settlementDescKey: 'weatherSettleNight',
  },
  rain: {
    key: 'rain',
    matchedRegions: [2, 3],
    particleMode: 'rain',
    lightning: true,
    backdropTint: 'rgba(12, 26, 54, 0.40)',
    weatherWash: 'rgba(14, 28, 56, 0.28)',
    accentColor: '#38bdf8',
    labelKey: 'weatherRain',
    backdropDescKey: 'weatherBackdropRain',
    settlementDescKey: 'weatherSettleRain',
  },
  snow: {
    key: 'snow',
    matchedRegions: [1, 2],
    particleMode: 'snow',
    lightning: false,
    backdropTint: 'rgba(18, 40, 74, 0.32)',
    weatherWash: 'rgba(22, 46, 86, 0.24)',
    accentColor: '#bae6fd',
    labelKey: 'weatherSnow',
    backdropDescKey: 'weatherBackdropSnow',
    settlementDescKey: 'weatherSettleSnow',
  },
};

export function resolveWeatherKey(state: Pick<WeatherState, 'timeOfDay' | 'weather'>): WeatherKey {
  if (state.weather === 'rain') return 'rain';
  if (state.weather === 'snow') return 'snow';
  return state.timeOfDay === 'night' ? 'night' : 'day';
}

export function getWeatherBackdrop(state: Pick<WeatherState, 'timeOfDay' | 'weather'>): WeatherBackdropSpec {
  return WEATHER_BACKDROP_MAP[resolveWeatherKey(state)];
}

export const WEATHER_PRESETS: readonly WeatherPreset[] = ['auto', 'day', 'night', 'rain', 'snow'] as const;
export const WEATHER_CYCLE_ORDER: readonly WeatherPreset[] = ['day', 'night', 'rain', 'snow', 'auto'] as const;

export interface WeatherState {
  preset: WeatherPreset;
  timeOfDay: TimeOfDay;
  weather: WeatherKind;
}

export interface WeatherEffects {
  /** Attic & construction output multiplier (1.0 baseline; >1 boosts yield & forge speed) */
  efficiencyMultiplier: number;
  /** Seconds added/subtracted to timed stages */
  timeDeltaSec: number;
  /** Countdown speed multiplier during timed runs (<1 slows clock, >1 adds storm urgency) */
  timeTickScale: number;
  /** Tactical tool strike animation speed multiplier */
  toolSpeedScale: number;
  /** Terrain generation modifiers (applied to generated stages) */
  pitDelta: number;
  rockDelta: number;
  lockedDelta: number;
  obstacleDelta: number;
  /** Bonus power reward percentage on stage win */
  powerBonusPct: number;
}

export function isWeatherPreset(value: unknown): value is WeatherPreset {
  return value === 'auto' || value === 'day' || value === 'night' || value === 'rain' || value === 'snow';
}

export function cycleWeatherPreset(current: WeatherPreset): WeatherPreset {
  const idx = WEATHER_CYCLE_ORDER.indexOf(current);
  return WEATHER_CYCLE_ORDER[(idx + 1) % WEATHER_CYCLE_ORDER.length] ?? 'day';
}

export function resolveWeather(preset: WeatherPreset, nowMs = Date.now()): WeatherState {
  if (preset === 'day') return { preset, timeOfDay: 'day', weather: 'clear' };
  if (preset === 'night') return { preset, timeOfDay: 'night', weather: 'clear' };
  if (preset === 'rain') return { preset, timeOfDay: 'night', weather: 'rain' };
  if (preset === 'snow') return { preset, timeOfDay: 'night', weather: 'snow' };

  // 'auto': follows local clock hour; night shifts trigger rain or snow dynamically
  const dt = new Date(nowMs);
  const hour = dt.getHours();
  const isNight = hour >= 18 || hour < 6;
  if (!isNight) {
    return { preset: 'auto', timeOfDay: 'day', weather: 'clear' };
  }
  const month = dt.getMonth() + 1; // 1..12
  const daySlot = dt.getDate();
  if (month === 12 || month === 1 || month === 2) {
    return { preset: 'auto', timeOfDay: 'night', weather: daySlot % 3 === 0 ? 'rain' : 'snow' };
  }
  return { preset: 'auto', timeOfDay: 'night', weather: daySlot % 2 === 0 ? 'rain' : 'clear' };
}

export function computeWeatherEffects(
  state: Pick<WeatherState, 'timeOfDay' | 'weather'>,
  hasWarmLamp: boolean,
  weatherShieldPct = 0,
): WeatherEffects {
  const shielded = hasWarmLamp || weatherShieldPct > 0;
  if (state.weather === 'rain') {
    return {
      efficiencyMultiplier: shielded ? 1.25 : 1.12,
      timeDeltaSec: shielded ? 2 : -4,
      timeTickScale: shielded ? 0.94 : 1.06,
      toolSpeedScale: 1.28,
      pitDelta: 1,
      rockDelta: 0,
      lockedDelta: 0,
      obstacleDelta: 0,
      powerBonusPct: 20,
    };
  }
  if (state.weather === 'snow') {
    return {
      efficiencyMultiplier: shielded ? 1.35 : 1.2,
      timeDeltaSec: shielded ? 7 : 5,
      timeTickScale: 0.85,
      toolSpeedScale: 1.12,
      pitDelta: 0,
      rockDelta: 1,
      lockedDelta: 1,
      obstacleDelta: 0,
      powerBonusPct: 25,
    };
  }
  if (state.timeOfDay === 'night') {
    return {
      efficiencyMultiplier: shielded ? 1.18 : 1.1,
      timeDeltaSec: 3,
      timeTickScale: 0.92,
      toolSpeedScale: 1.06,
      pitDelta: 0,
      rockDelta: 0,
      lockedDelta: 0,
      obstacleDelta: 0,
      powerBonusPct: 10,
    };
  }
  // Sunny day
  return {
    efficiencyMultiplier: 1.0,
    timeDeltaSec: 5,
    timeTickScale: 1.0,
    toolSpeedScale: 1.0,
    pitDelta: -1,
    rockDelta: 0,
    lockedDelta: 0,
    obstacleDelta: -1,
    powerBonusPct: 0,
  };
}

export function tomorrowWeatherForecast(todayKey: string, preset: WeatherPreset): WeatherKey {
  if (preset !== 'auto') {
    return resolveWeatherKey(resolveWeather(preset));
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayKey);
  if (!m) {
    return resolveWeatherKey(resolveWeather('auto', Date.now() + 86_400_000));
  }
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1, 20, 0, 0);
  return resolveWeatherKey(resolveWeather('auto', dt.getTime()));
}
