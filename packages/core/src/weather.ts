// Pure dynamic weather & day-night simulation model (zero platform globals).
export type TimeOfDay = 'day' | 'night';
export type WeatherKind = 'clear' | 'rain' | 'snow';
export type WeatherPreset = 'auto' | 'day' | 'night' | 'rain' | 'snow';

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

export function computeWeatherEffects(state: Pick<WeatherState, 'timeOfDay' | 'weather'>, hasWarmLamp: boolean): WeatherEffects {
  if (state.weather === 'rain') {
    return {
      efficiencyMultiplier: hasWarmLamp ? 1.25 : 1.12,
      timeDeltaSec: hasWarmLamp ? 2 : -4,
      timeTickScale: hasWarmLamp ? 0.94 : 1.06,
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
      efficiencyMultiplier: hasWarmLamp ? 1.35 : 1.2,
      timeDeltaSec: hasWarmLamp ? 7 : 5,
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
      efficiencyMultiplier: hasWarmLamp ? 1.18 : 1.1,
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
