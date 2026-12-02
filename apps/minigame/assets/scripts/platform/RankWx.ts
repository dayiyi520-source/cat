// WeChat friend leaderboards read scores from the open-data context, which in
// turn reads KV data published here. The sharedCanvas UI is a separate build
// target; this module only keeps the score in the cloud.
type RankApi = {
  setUserCloudStorage?(options: {
    KVDataList: { key: string; value: string }[];
    success?: () => void;
    fail?: (error: unknown) => void;
  }): void;
};

export function publishEndlessBest(streak: number): void {
  if (!Number.isFinite(streak) || streak <= 0) return;
  const api = (globalThis as unknown as { wx?: RankApi }).wx;
  if (!api?.setUserCloudStorage) return;
  try {
    api.setUserCloudStorage({
      KVDataList: [{ key: 'endless', value: String(Math.floor(streak)) }],
      fail: () => undefined,
    });
  } catch { /* ranking is optional */ }
}
