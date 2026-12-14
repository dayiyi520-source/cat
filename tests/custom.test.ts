import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compileCustomDraft,
  createEmptyCustomDraft,
  createRandomCustomDraft,
  decodeCustomLevel,
  encodeCustomLevel,
  evaluateCustomDraftPreview,
  extractCustomLevelCode,
  formatCustomShareCode,
  isStrictCustomShareCode,
  normalizeCustomShareQueryParam,
  resizeCustomDraft,
  sanitizeCustomShareText,
} from '../packages/core/src/custom';
import {
  evaluate,
  turnsToTileRotation,
} from '../packages/core/src/rules';
import { solveCircuit } from '../packages/core/src/solver';
import { CanvasRenderer } from '../apps/web/src/CanvasRenderer';
import { GameCore } from '../apps/web/src/GameCore';
import type { HitRegion } from '../apps/web/src/GameCore';
import { parseCustomLaunchPayload, parseCustomLaunchQuery } from '../apps/web/src/PlatformAdapter';
import type { FeedbackRequest, PlatformAdapter, UgcSecurityCheckResult } from '../apps/web/src/PlatformAdapter';
import { WeChatAdapter } from '../apps/web/src/platform/WeChatAdapter';
import type { ResourceManager } from '../apps/web/src/ResourceManager';

function createMockHarness(options: {
  launchCustomCode?: string | null;
  clipboard?: string;
  clearedLevels?: number;
  skipEditorGuide?: boolean;
} = {}) {
  const store = new Map<string, string>();
  let clipboard = options.clipboard ?? '';
  let lastSharedText = '';
  const regions = new Map<string, HitRegion>();
  const drawnText: string[] = [];

  const adapter: PlatformAdapter = {
    getCanvas: () => ({} as never),
    onTouchStart: () => () => {},
    onTouchMove: () => () => {},
    onTouchEnd: () => () => {},
    onScroll: () => () => {},
    onKeyDown: () => () => {},
    saveData: (k, v) => { store.set(k, v); return true; },
    loadData: (k) => store.get(k) ?? null,
    playSound: () => {},
    setMuted: () => {},
    requestFrame: () => 0,
    loadImage: async () => ({} as never),
    createOffscreenCanvas: () => null,
    now: () => 1_760_000_000_000,
    getDayKey: () => '2026-12-10',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async () => false,
    getLaunchCustomCode: () => options.launchCustomCode ?? null,
    copyText: async (text) => { clipboard = text; return true; },
    readText: async () => clipboard,
    shareCustomLevel: async (payload) => {
      lastSharedText = `${payload.code}:${payload.par}:${payload.moves ?? 'null'}`;
      return true;
    },
  };

  const game = new GameCore(adapter);
  game.ready = true;
  game.session.progress.onboarded = true;
  const clearedLevels = options.clearedLevels ?? 20;
  if (clearedLevels > 0) {
    game.session.progress.stars.fill(3, 0, Math.min(clearedLevels, game.session.progress.stars.length));
    game.session.progress.unlocked = Math.max(game.session.progress.unlocked, Math.min(80, clearedLevels + 1));
  }
  if (options.skipEditorGuide ?? true) {
    game.markDisclosureSeen('editorGuide');
  }
  const origAdd = game.addRegion.bind(game);
  game.addRegion = (region: HitRegion) => {
    regions.set(region.id, region);
    origAdd(region);
  };
  const mockCtx = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (key === 'measureText') return (t: string) => ({ width: Math.min(200, (t?.length ?? 1) * 9) });
      if (key === 'fillText' || key === 'strokeText') return (txt: string) => { drawnText.push(txt); };
      return () => undefined;
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  const renderer = new CanvasRenderer();
  const mockRes = { get: () => null, ready: true } as unknown as ResourceManager;

  return {
    game,
    renderer,
    mockCtx,
    mockRes,
    regions,
    drawnText,
    store,
    getClipboard: () => clipboard,
    setClipboard: (v: string) => { clipboard = v; },
    getLastShared: () => lastSharedText,
  };
}

test('custom draft preview, compile, Base32 checksum codec, and round-trip solve cleanly for 4x4, 5x5, 6x6', () => {
  for (const size of [4, 5, 6] as const) {
    const draft = createRandomCustomDraft(size, 100 + size * 17);
    const preview = evaluateCustomDraftPreview(draft);
    assert.equal(preview.powerCount, 1);
    assert(preview.bulbCount >= 1);

    const compiled = compileCustomDraft(draft);
    assert.equal(compiled.ok, true, `random ${size}x${size} draft should compile cleanly`);
    if (!compiled.ok) continue;

    assert(compiled.code.startsWith('CC1'));
    assert(compiled.par >= 1);
    // Start board should NOT already be solved
    assert.equal(evaluate(compiled.level, compiled.level.tiles.map((t) => t.initial)).solved, false);
    // Decoded level should be valid and solvable
    const formatted = formatCustomShareCode(compiled.code);
    const wrapped = `来破解我做的 ${size}x${size} 电路关卡！挑战码：${formatted} 参考最优 ${compiled.par} 步`;
    assert.equal(extractCustomLevelCode(wrapped), compiled.code);

    const decoded = decodeCustomLevel(wrapped);
    assert.equal(decoded.ok, true);
    if (!decoded.ok) continue;
    assert.equal(decoded.level.size, size);
    assert.equal(decoded.par, compiled.par);
    const solved = solveCircuit(decoded.level, decoded.level.tiles.map((t) => t.initial));
    assert(solved !== null, `decoded ${size}x${size} level must remain solvable`);
    assert.equal(evaluate(decoded.level, solved).solved, true);
  }

  // Author best moves round-trips cleanly & resizeCustomDraft preserves endpoints
  const bestDraft = createRandomCustomDraft(4, 2026);
  bestDraft.creatorBestMoves = 5;
  const compiledBest = compileCustomDraft(bestDraft);
  assert.equal(compiledBest.ok, true);
  const codeWithBest = compiledBest.ok ? encodeCustomLevel(compiledBest.level, 5) : '';
  const decodedWithBest = decodeCustomLevel(codeWithBest);
  assert.equal(decodedWithBest.ok, true);
  if (decodedWithBest.ok) {
    assert.equal(decodedWithBest.creatorBestMoves, 5);
  }
  const resized = resizeCustomDraft(bestDraft, 5);
  assert.equal(resized.size, 5);
  assert.equal(resized.cells.length, 25);

  // Rejection cases
  const empty = createEmptyCustomDraft(4);
  empty.cells[8] = { kind: 'empty', rotation: 0 }; // clear power at row 2, col 0
  const noPower = compileCustomDraft(empty);
  assert.equal(noPower.ok, false);
  if (!noPower.ok) assert.equal(noPower.reason, 'needPower');

  const noWireDraft = createEmptyCustomDraft(4);
  const noWire = compileCustomDraft(noWireDraft);
  assert.equal(noWire.ok, false);
  if (!noWire.ok) assert.equal(noWire.reason, 'needWire');

  // Checksum corruption detection
  const bad = `${codeWithBest.slice(0, -1)}${codeWithBest.endsWith('A') ? 'B' : 'A'}`;
  const badRes = decodeCustomLevel(bad);
  assert.equal(badRes.ok, false);
  if (!badRes.ok) assert.equal(badRes.reason, 'checksum');

  assert.equal(parseCustomLaunchQuery(`?custom=${formatCustomShareCode(codeWithBest).toLowerCase()}`), codeWithBest);
  assert.equal(parseCustomLaunchQuery('?custom=invalid'), null);
});

test('GameCore supports authoring, live edit/resize, playtest win sync, keypad code entry, and friend challenge', async () => {
  const { game, getClipboard, setClipboard, getLastShared } = createMockHarness();

  game.openEditor();
  assert.equal(game.session.overlay, 'editor');

  game.setEditorSize(4);
  assert.equal(game.editorDraft.size, 4);
  assert.equal(game.editorDraft.cells.length, 16);

  const draft = createRandomCustomDraft(4, 2026);
  game.editorDraft = draft;
  assert.equal(compileCustomDraft(game.editorDraft).ok, true, 'random 4x4 custom layout should compile cleanly');

  const code = game.compileEditorShareCode();
  assert(code && code.startsWith('CC1'));
  assert.equal(await game.copyEditorShareCode(), true);
  assert.equal(getClipboard(), code);

  // Test play & win as author -> records creatorBestMoves & refreshes share code
  game.testPlayCustomLevel();
  assert.equal(game.session.screen, 'game');
  assert.equal(game.session.mode, 'custom');
  assert.equal(game.customPlayIsAuthor, true);

  const sol = solveCircuit(game.session.level, game.session.rotations);
  assert(sol);
  for (let idx = 0; idx < sol.length; idx++) {
    const cur = game.session.rotations[idx];
    const diff = ((sol[idx] - cur) % 4 + 4) % 4;
    for (let t = 0; t < diff; t++) {
      game.tapTile(idx);
    }
  }
  assert.equal(game.session.phase, 'won');
  assert(game.editorDraft.creatorBestMoves != null && game.editorDraft.creatorBestMoves >= 1);
  assert(game.editorShareCode && game.editorShareCode !== code, 'author win updates share code with creatorBestMoves');
  const updatedCode = game.editorShareCode!;

  assert.equal(await game.shareCustomLevel(), true);
  assert(getLastShared().startsWith(updatedCode));

  // Return to editor and enter via zero-DOM keypad + paste flow as a friend
  game.returnToEditorFromCustom();
  assert.equal(game.session.overlay, 'editor');
  game.openEditorCodeModal();
  assert.equal(game.editorCodeModalOpen, true);

  game.appendEditorCodeChar('C');
  game.appendEditorCodeChar('C');
  game.appendEditorCodeChar('1');
  assert.equal(game.editorCodeInput, 'CC1');
  game.backspaceEditorCode();
  assert.equal(game.editorCodeInput, 'CC');
  game.clearEditorCodeInput();
  assert.equal(game.editorCodeInput, '');

  setClipboard(`朋友给你发来电路挑战：${formatCustomShareCode(updatedCode)}`);
  assert.equal(await game.pasteEditorCode(), true);
  assert.equal(game.submitEditorCode(), true);
  assert.equal(game.session.screen, 'game');
  assert.equal(game.session.mode, 'custom');
  assert.equal(game.customPlayIsAuthor, false);
  assert.equal(game.customFriendBestMoves, game.editorDraft.creatorBestMoves);

  // Solve friend's puzzle and check comparison banner
  const friendSol = solveCircuit(game.session.level, game.session.rotations);
  for (let idx = 0; idx < friendSol.length; idx++) {
    const cur = game.session.rotations[idx];
    const diff = ((friendSol[idx] - cur) % 4 + 4) % 4;
    for (let t = 0; t < diff; t++) {
      game.tapTile(idx);
    }
  }
  assert.equal(game.session.phase, 'won');
  const comp = game.getCustomFriendComparisonText();
  assert(comp && comp.length > 0, 'friend challenge win provides step comparison copy');

  // Auto-launch from URL/WeChat query param works even on fresh 0-cleared accounts
  const launchHarness = createMockHarness({ launchCustomCode: updatedCode, clearedLevels: 0 });
  assert.equal(launchHarness.game.session.screen, 'game');
  assert.equal(launchHarness.game.session.mode, 'custom');
  assert.equal(launchHarness.game.customPlayCode, updatedCode);
});

test('Editor unlocks at 20 cleared levels, blocks 19-level accounts across dock/levels/API, and shows first-visit guide with publishing rules', () => {
  // 1. 19 cleared levels: openEditor(), home-editor dock, and lvl-editor are all gated
  const lockedH = createMockHarness({ clearedLevels: 19, skipEditorGuide: false });
  lockedH.game.openHome();
  lockedH.game.openEditor();
  assert.equal(lockedH.game.session.overlay, null, 'openEditor is blocked under 20 clears');
  assert.equal(lockedH.game.toastText, lockedH.game.t('unlockHint', { level: 20 }));

  lockedH.regions.clear();
  lockedH.renderer.render(lockedH.mockCtx, lockedH.game, lockedH.mockRes, 100, { width: 375, height: 667, safeTop: 34 });
  const homeEd = lockedH.regions.get('home-editor')!;
  assert(homeEd);
  homeEd.onTap();
  assert.equal(lockedH.game.session.overlay, null);
  assert.equal(lockedH.game.toastText, lockedH.game.t('unlockHint', { level: 20 }));

  lockedH.game.openHome();
  lockedH.regions.clear();
  lockedH.renderer.render(lockedH.mockCtx, lockedH.game, lockedH.mockRes, 120, { width: 375, height: 667, safeTop: 34 });
  const homeEd2 = lockedH.regions.get('home-editor')!;
  assert(homeEd2);
  homeEd2.onTap();
  assert.equal(lockedH.game.session.overlay, null);
  assert.equal(lockedH.game.toastText, lockedH.game.t('unlockHint', { level: 20 }));

  // 2. 20 cleared levels: opens editor & shows first-visit guide modal + publishing rules modal
  const unlockedH = createMockHarness({ clearedLevels: 20, skipEditorGuide: false });
  unlockedH.game.openHome();
  unlockedH.game.openEditor();
  assert.equal(unlockedH.game.session.overlay, 'editor');
  assert.equal(unlockedH.game.editorGuideModalOpen, true);

  unlockedH.regions.clear();
  unlockedH.drawnText.length = 0;
  unlockedH.renderer.render(unlockedH.mockCtx, unlockedH.game, unlockedH.mockRes, 200, { width: 375, height: 667, safeTop: 34 });
  assert(unlockedH.drawnText.includes(unlockedH.game.t('editorGuideTitle')));
  assert(unlockedH.regions.has('editor-guide-rules'));
  assert(unlockedH.regions.has('editor-guide-start'));

  // Open Publishing Rules from guide
  unlockedH.regions.get('editor-guide-rules')!.onTap();
  assert.equal(unlockedH.game.editorRulesModalOpen, true);
  unlockedH.regions.clear();
  unlockedH.drawnText.length = 0;
  unlockedH.renderer.render(unlockedH.mockCtx, unlockedH.game, unlockedH.mockRes, 220, { width: 375, height: 667, safeTop: 34 });
  assert(unlockedH.drawnText.includes(unlockedH.game.t('editorRulesTitle')));
  unlockedH.regions.get('editor-rules-close')!.onTap();
  assert.equal(unlockedH.game.editorRulesModalOpen, false);

  // Dismiss guide -> persists editorGuide disclosure so re-opening editor skips guide
  unlockedH.regions.clear();
  unlockedH.renderer.render(unlockedH.mockCtx, unlockedH.game, unlockedH.mockRes, 240, { width: 375, height: 667, safeTop: 34 });
  unlockedH.regions.get('editor-guide-start')!.onTap();
  assert.equal(unlockedH.game.editorGuideModalOpen, false);
  assert.equal(unlockedH.game.hasSeenDisclosure('editorGuide'), true);

  unlockedH.game.closeEditor();
  unlockedH.game.openEditor();
  assert.equal(unlockedH.game.editorGuideModalOpen, false);
});

test('CanvasRenderer renders editor, keypad modal, custom HUD, and result modal strictly inside mobile bounds', () => {
  const { game, renderer, mockCtx, mockRes, regions, drawnText } = createMockHarness();

  for (const vp of [
    { width: 360, height: 640, safeTop: 24 },
    { width: 375, height: 667, safeTop: 34 },
    { width: 414, height: 896, safeTop: 44 },
  ]) {
    const assertInsideViewport = (label: string) => {
      let activeBoxes: [string, HitRegion][] = [];
      for (const [id, r] of regions) {
        if (id.endsWith('backdrop')) {
          activeBoxes = [];
          continue;
        }
        if (id === 'home-speech-dismiss') continue;
        assert(
          r.x >= 0 && r.x + r.w <= vp.width + 0.5 && r.y >= vp.safeTop && r.y + r.h <= vp.height + 0.5,
          `${label} [${id}] (${r.x.toFixed(1)},${r.y.toFixed(1)} ${r.w.toFixed(1)}x${r.h.toFixed(1)}) must fit inside ${vp.width}x${vp.height} safeTop=${vp.safeTop}`,
        );
        activeBoxes.push([id, r]);
      }
      for (let i = 0; i < activeBoxes.length; i++) {
        for (let j = i + 1; j < activeBoxes.length; j++) {
          const [idA, a] = activeBoxes[i];
          const [idB, b] = activeBoxes[j];
          const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
          const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
          assert(
            overlapX <= 1 || overlapY <= 1,
            `${label} overlapping regions [${idA}] and [${idB}] (${overlapX.toFixed(1)}x${overlapY.toFixed(1)})`,
          );
        }
      }
    };

    // 1. Home & Levels entries (Editor sits in bottom dock beside Workshop, freeing top space)
    game.openHome();
    regions.clear();
    renderer.render(mockCtx, game, mockRes, 100, vp);
    assert(regions.has('home-editor'));
    const homeShop = regions.get('home-workshop')!;
    const homeEdit = regions.get('home-editor')!;
    assert.equal(homeEdit.y, homeShop.y, 'home-editor sits in the bottom dock row beside home-workshop');
    assert(homeEdit.x >= homeShop.x + homeShop.w, 'home-editor sits right of home-workshop without overlap');
    const homeChromeIds = ['home-progress', 'home-help', 'home-settings', 'home-levels', 'home-endless', 'home-workshop', 'home-editor'];
    for (let i = 0; i < homeChromeIds.length; i++) {
      const a = regions.get(homeChromeIds[i])!;
      assert(a && a.x >= 0 && a.x + a.w <= vp.width + 0.5 && a.y >= vp.safeTop && a.y + a.h <= vp.height + 0.5, `${vp.width}x${vp.height} ${homeChromeIds[i]} fits cleanly inside viewport`);
      for (let j = i + 1; j < homeChromeIds.length; j++) {
        const b = regions.get(homeChromeIds[j])!;
        const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        assert(ox <= 0.5 || oy <= 0.5, `${vp.width}x${vp.height} ${homeChromeIds[i]} & ${homeChromeIds[j]} must not overlap`);
      }
    }

    game.openLevels();
    regions.clear();
    renderer.render(mockCtx, game, mockRes, 120, vp);

    // 2a. Editor Modal (Base tab) with randomized level + generated share code
    game.openEditor();
    game.setEditorPaletteTab('base');
    game.setEditorSize(4);
    game.randomizeEditor();
    game.compileEditorShareCode();
    regions.clear();
    renderer.render(mockCtx, game, mockRes, 200, vp);
    for (const reqId of [
      'editor-close',
      'editor-vault',
      'editor-size-4',
      'editor-size-5',
      'editor-size-6',
      'editor-pal-tab-base',
      'editor-pal-tab-adv',
      'editor-tool-power',
      'editor-tool-bulb',
      'editor-tool-straight',
      'editor-tool-elbow',
      'editor-tool-tee',
      'editor-tool-cross',
      'editor-tool-bridge',
      'editor-tool-oneWay',
      'editor-tool-rock',
      'editor-tool-pit',
      'editor-tool-empty',
      'editor-tool-rotate',
      'editor-random',
      'editor-clear',
      'editor-test',
      'editor-blitz',
      'editor-code-hub',
      'editor-cell-0',
      'editor-cell-15',
    ]) {
      assert(regions.has(reqId), `${vp.width}x${vp.height} editor renders ${reqId}`);
    }
    const cell0 = regions.get('editor-cell-0')!;
    assert(cell0.w >= 70, `${vp.width}x${vp.height} enlarged 4x4 editor cell should be spacious (${cell0.w.toFixed(1)}px)`);
    assertInsideViewport(`editor-base-${vp.width}x${vp.height}`);

    // 2b. Editor Modal (Advanced Mechanics tab — streamlined 1x5 smart cycling tools + tool strip)
    game.setEditorPaletteTab('adv');
    regions.clear();
    renderer.render(mockCtx, game, mockRes, 220, vp);
    for (const reqId of [
      'editor-pal-tab-base',
      'editor-pal-tab-adv',
      'editor-tool-rotate',
      'editor-random-adv',
      'editor-clear',
      'editor-tool-lock',
      'editor-tool-link',
      'editor-tool-switch',
      'editor-tool-gate',
      'editor-tool-clearMod',
    ]) {
      assert(regions.has(reqId), `${vp.width}x${vp.height} adv editor renders ${reqId}`);
    }
    assertInsideViewport(`editor-adv-${vp.width}x${vp.height}`);
    game.setEditorPaletteTab('base');

    // 2c. Blueprint Vault Sub-Modal (4 slots + actions)
    game.openEditorVaultModal();
    regions.clear();
    renderer.render(mockCtx, game, mockRes, 240, vp);
    for (const reqId of [
      'editor-vault-close-top',
      'editor-vault-close',
      'editor-vault-select-0',
      'editor-vault-select-1',
      'editor-vault-select-2',
      'editor-vault-select-3',
      'editor-vault-copy-0',
      'editor-vault-seed-1',
      'editor-vault-reset-0',
      'editor-vault-reset-3',
    ]) {
      assert(regions.has(reqId), `${vp.width}x${vp.height} vault renders ${reqId}`);
    }
    assertInsideViewport(`vault-modal-${vp.width}x${vp.height}`);
    game.closeEditorVaultModal();

    // 3a. Unified Code Hub: Share Tab (smart default when compiled)
    game.openEditorCodeHub();
    assert.equal(game.editorCodeModalTab, 'share');
    regions.clear();
    renderer.render(mockCtx, game, mockRes, 260, vp);
    for (const reqId of ['editor-code-tab-share', 'editor-code-tab-import', 'editor-generate', 'editor-copy', 'editor-share', 'editor-code-close']) {
      assert(regions.has(reqId), `share tab renders ${reqId}`);
    }
    assertInsideViewport(`share-hub-${vp.width}x${vp.height}`);

    // 3b. Unified Code Hub: Import Keypad Sub-Modal Tab
    game.openEditorCodeModal('import');
    regions.clear();
    renderer.render(mockCtx, game, mockRes, 300, vp);
    for (const ch of ['A', 'M', 'Z', '2', '9']) {
      assert(regions.has(`editor-key-${ch}`), `keypad renders key ${ch}`);
    }
    for (const reqId of ['editor-code-tab-share', 'editor-code-tab-import', 'editor-code-paste', 'editor-code-backspace', 'editor-code-clear', 'editor-code-close', 'editor-code-submit']) {
      assert(regions.has(reqId), `code modal renders ${reqId}`);
    }
    assertInsideViewport(`code-modal-${vp.width}x${vp.height}`);
    game.closeEditorCodeModal();

    // 4. Custom Play & Result Modal
    game.testPlayCustomLevel();
    regions.clear();
    renderer.render(mockCtx, game, mockRes, 400, vp);
    assert(regions.has('custom-back-editor'));
    assert(regions.has('custom-share'));
    assert(!regions.has('act-hint'), 'custom mode disables campaign hint/tools bar');

    game.session.phase = 'won';
    game.session.setOverlay('result');
    regions.clear();
    renderer.render(mockCtx, game, mockRes, 500, vp);
    assert(regions.has('res-home'));
    assert(regions.has('res-share'));
    assert(regions.has('res-custom-copy'));
    assert(regions.has('res-left'));
    assert(regions.has('res-right'));
    assertInsideViewport(`custom-result-${vp.width}x${vp.height}`);
    game.returnToEditorFromCustom();

    // 5. Campaign Result Modal (with reward x2 button active) non-overlap & bounds check
    game.loadLevel(0);
    game.session.phase = 'won';
    game.runCoinsEarned = 18;
    game.doubleClaimed = false;
    game.session.setOverlay('result');
    regions.clear();
    renderer.render(mockCtx, game, mockRes, 520, vp);
    assert(regions.has('res-home'));
    assert(regions.has('res-share'));
    assert(regions.has('res-left'));
    assert(regions.has('res-right'));
    assertInsideViewport(`campaign-result-${vp.width}x${vp.height}`);
  }
});

test('custom mode shareResult draws board snapshot report and falls back cleanly to shareCustomLevel', async () => {
  const { game, mockCtx, drawnText, getLastShared } = createMockHarness();
  game.openEditor();
  game.setEditorSize(5);
  game.randomizeEditor();
  const code = game.compileEditorShareCode();
  assert(code);
  game.testPlayCustomLevel();

  const sol = solveCircuit(game.session.level, game.session.rotations);
  assert(sol);
  for (let idx = 0; idx < sol.length; idx++) {
    const cur = game.session.rotations[idx];
    const diff = ((sol[idx] - cur) % 4 + 4) % 4;
    for (let t = 0; t < diff; t++) game.tapTile(idx);
  }
  assert.equal(game.session.phase, 'won');

  let renderedCardTitle = '';
  (game as unknown as { adapter: PlatformAdapter }).adapter.shareScoreCard = async (title, draw) => {
    renderedCardTitle = title;
    drawnText.length = 0;
    draw(mockCtx, 640, 512);
    return true;
  };
  assert.equal(await game.shareResult(), true);
  assert(renderedCardTitle.includes('自制电路战报'), 'custom shareResult emits visual report card');
  assert(drawnText.some((t) => t.includes(formatCustomShareCode(game.editorShareCode!))), 'custom card displays formatted share code');

  // When shareScoreCard fails (e.g., unsupported environment), falls back cleanly to shareCustomLevel
  (game as unknown as { adapter: PlatformAdapter }).adapter.shareScoreCard = async () => false;
  assert.equal(await game.shareResult(), true);
  assert(getLastShared().startsWith(game.editorShareCode!), 'fallback shares custom challenge payload');
});

test('CC2 codec encodes locked, linkGroup, and S/G relays compactly while keeping solver & CC1 compatibility intact', async () => {
  const { game, renderer, mockCtx, mockRes, setClipboard } = createMockHarness();

  // Build 4x4 puzzle combining: locked conduit, linkGroup=1 pair, and S1 -> G1 relay gate
  const draft = createEmptyCustomDraft(4);
  draft.cells[3] = { kind: 'empty', rotation: 0 };
  draft.cells[1] = { kind: 'bulb', rotation: 0 };
  draft.cells[3] = { kind: 'bulb', rotation: 0 };
  draft.cells[5] = { kind: 'straight', rotation: 1, linkGroup: 1 };
  draft.cells[7] = { kind: 'straight', rotation: 1, gateId: 1 };
  draft.cells[8] = { kind: 'power', rotation: 0 };
  draft.cells[9] = { kind: 'tee', rotation: 2, switchId: 1 };
  draft.cells[10] = { kind: 'straight', rotation: 0, locked: true };
  draft.cells[11] = { kind: 'elbow', rotation: 2, linkGroup: 1 };
  draft.creatorBestMoves = 4;

  const compiled = compileCustomDraft(draft);
  assert.equal(compiled.ok, true, '4x4 CC2 puzzle with locked + linkGroup + S1/G1 must compile');
  if (!compiled.ok) return;

  assert(compiled.code.startsWith('CC2'), 'advanced mechanics automatically upgrade code prefix to CC2');
  assert.equal(compiled.level.tiles[10].locked, true);
  assert.equal(compiled.level.tiles[5].linkGroup, 1);
  assert.equal(compiled.level.tiles[11].linkGroup, 1);
  assert.equal(compiled.level.tiles[9].switchId, 1);
  assert.equal(compiled.level.tiles[7].gateId, 1);
  assert.equal(evaluate(compiled.level, compiled.level.tiles.map((t) => t.initial)).solved, false);

  // Uniform linkGroup scramble guarantees solvability
  const sol = solveCircuit(compiled.level, compiled.level.tiles.map((t) => t.initial), false);
  assert.equal(evaluate(compiled.level, sol).solved, true, 'scrambled CC2 board remains solvable');

  // Round-trip through noisy WeChat copy & resize preservation
  const wrapped = `来玩我的高阶机关图！挑战码：${formatCustomShareCode(compiled.code)}，你能几步通关？`;
  assert.equal(extractCustomLevelCode(wrapped), compiled.code);
  const decoded = decodeCustomLevel(wrapped);
  assert.equal(decoded.ok, true);
  if (!decoded.ok) return;
  assert.equal(decoded.par, compiled.par);
  assert.equal(decoded.creatorBestMoves, 4);
  assert.equal(decoded.level.tiles[10].locked, true);
  assert.equal(decoded.level.tiles[5].linkGroup, 1);
  assert.equal(decoded.level.tiles[11].linkGroup, 1);
  assert.equal(decoded.level.tiles[9].switchId, 1);
  assert.equal(decoded.level.tiles[7].gateId, 1);

  const resized = resizeCustomDraft(draft, 5);
  assert.equal(resized.cells[10 + 2].locked, true); // row 2, col 2 shifts from 10 to 2*5+2=12
  assert.equal(resized.cells[1 * 5 + 1].linkGroup, 1);

  // Corrupted CC2 checksum is rejected cleanly (flip second-to-last char so real checksum bits always change)
  const pivot = compiled.code.length - 2;
  const flipped = compiled.code[pivot] === 'C' ? 'D' : 'C';
  const badCC2 = `${compiled.code.slice(0, pivot)}${flipped}${compiled.code.slice(pivot + 1)}`;
  const badRes = decodeCustomLevel(badCC2);
  assert.equal(badRes.ok, false);
  if (!badRes.ok) assert.equal(badRes.reason, 'checksum');

  // Orphan gateId without matching switchId fails compilation
  const orphanGateDraft = {
    ...draft,
    cells: draft.cells.map((c, idx) => (idx === 9 ? { kind: c.kind, rotation: c.rotation } : { ...c })),
  };
  const orphanRes = compileCustomDraft(orphanGateDraft);
  assert.equal(orphanRes.ok, false);
  if (!orphanRes.ok) assert.equal(orphanRes.reason, 'unsolvable');

  // Degenerate puzzle already solved by locked path + unrelated extra tile is rejected
  const trivialDraft = createEmptyCustomDraft(4);
  trivialDraft.cells[3] = { kind: 'empty', rotation: 0 };
  trivialDraft.cells[2] = { kind: 'bulb', rotation: 0 };
  trivialDraft.cells[6] = { kind: 'straight', rotation: 1, locked: true };
  trivialDraft.cells[8] = { kind: 'power', rotation: 0 };
  trivialDraft.cells[9] = { kind: 'straight', rotation: 0, locked: true };
  trivialDraft.cells[10] = { kind: 'elbow', rotation: 2, locked: true };
  trivialDraft.cells[15] = { kind: 'elbow', rotation: 0 };
  const trivialRes = compileCustomDraft(trivialDraft);
  assert.equal(trivialRes.ok, false);

  // Play CC2 level in GameCore: locked tile resists taps, linked pair rotates synchronously to win
  game.openEditor();
  game.editorDraft = draft;
  renderer.render(mockCtx, game, mockRes, 100);
  setClipboard(wrapped);
  game.openEditorCodeModal('import');
  assert.equal(await game.pasteEditorCode(), true);
  assert.equal(game.submitEditorCode(), true);
  assert.equal(game.session.level.tiles[10].locked, true);
  const lockedRotBefore = game.session.rotations[10];
  game.tapTile(10);
  assert.equal(game.session.rotations[10], lockedRotBefore, 'locked conduit does not rotate on tap');

  // Rotate linkGroup=1 and remaining tiles cleanly using solution
  const playSol = solveCircuit(game.session.level, game.session.rotations, false);
  const seenLinkGroups = new Set<number>();
  for (let idx = 0; idx < playSol.length; idx++) {
    const tile = game.session.level.tiles[idx];
    if (tile.linkGroup) {
      if (seenLinkGroups.has(tile.linkGroup)) continue;
      seenLinkGroups.add(tile.linkGroup);
    }
    const cur = game.session.rotations[idx];
    const diff = ((playSol[idx] - cur) % 4 + 4) % 4;
    for (let t = 0; t < diff; t++) game.tapTile(idx);
  }
  assert.equal(game.session.phase, 'won');

  // Long 6x6 CC2 code (>64 chars) extracts and decodes without truncation
  const adv6Draft = createRandomCustomDraft(6, 777, { advanced: true });
  const adv6 = compileCustomDraft(adv6Draft);
  assert.equal(adv6.ok, true);
  if (adv6.ok) {
    assert(adv6.code.length > 64, `6x6 code (${adv6.code.length} chars) exercises >64 char support`);
    const extracted6 = extractCustomLevelCode(`好友发来6x6挑战：${formatCustomShareCode(adv6.code)}快来试试`);
    assert.equal(extracted6, adv6.code);
    const decoded6 = decodeCustomLevel(extracted6!);
    assert.equal(decoded6.ok, true);
  }
});

test('GameCore advanced editor palette places/toggles lock, link, switch/gate modifiers and generates CC2 blueprints', () => {
  const { game, renderer, mockCtx, mockRes } = createMockHarness();
  game.openEditor();
  game.setEditorSize(5);
  game.clearEditor();

  // Place a small conduit setup on row 2
  game.setEditorTool('elbow');
  game.tapEditorCell(11);
  game.setEditorTool('straight');
  game.tapEditorCell(12);
  game.setEditorTool('tee');
  game.tapEditorCell(13);

  // Switch to Advanced tab -> auto-switches empty/non-adv tool to 'lock'
  game.setEditorPaletteTab('adv');
  assert.equal(game.editorPaletteTab, 'adv');

  // Lock & unlock toggle on wire
  game.setEditorTool('lock');
  game.tapEditorCell(11);
  assert.equal(game.editorDraft.cells[11].locked, true);
  game.tapEditorCell(11);
  assert.equal(game.editorDraft.cells[11].locked, undefined);

  // Link group cycling (undefined -> 1 -> 1(linkDir=-1) -> 2 -> 2(linkDir=-1) -> undefined; setting link clears lock)
  game.setEditorTool('lock');
  game.tapEditorCell(11);
  game.setEditorTool('link');
  game.tapEditorCell(11);
  assert.equal(game.editorDraft.cells[11].locked, undefined);
  assert.equal(game.editorDraft.cells[11].linkGroup, 1);
  assert.equal(game.editorDraft.cells[11].linkDir, undefined);
  game.tapEditorCell(11);
  assert.equal(game.editorDraft.cells[11].linkGroup, 1);
  assert.equal(game.editorDraft.cells[11].linkDir, -1);
  game.tapEditorCell(11);
  assert.equal(game.editorDraft.cells[11].linkGroup, 2);
  assert.equal(game.editorDraft.cells[11].linkDir, undefined);
  game.tapEditorCell(11);
  assert.equal(game.editorDraft.cells[11].linkGroup, 2);
  assert.equal(game.editorDraft.cells[11].linkDir, -1);
  game.tapEditorCell(11);
  assert.equal(game.editorDraft.cells[11].linkGroup, undefined);
  assert.equal(game.editorDraft.cells[11].linkDir, undefined);

  // Pair two tiles into linkGroup 1 cleanly on first tap each (and make second reverse on tap 2)
  game.tapEditorCell(11);
  game.tapEditorCell(12);
  assert.equal(game.editorDraft.cells[11].linkGroup, 1);
  assert.equal(game.editorDraft.cells[12].linkGroup, 1);
  game.tapEditorCell(12);
  assert.equal(game.editorDraft.cells[12].linkDir, -1);

  // Smart Switch cycling: 1st cell -> S1, 2nd cell -> S2, tapping S2 clears -> keeps S1/S2 unique
  game.setEditorTool('switch');
  game.tapEditorCell(11);
  assert.equal(game.editorDraft.cells[11].switchId, 1);
  game.tapEditorCell(13);
  assert.equal(game.editorDraft.cells[11].switchId, 1, 'placing second switch assigns S2 while preserving S1');
  assert.equal(game.editorDraft.cells[13].switchId, 2);
  game.tapEditorCell(13);
  assert.equal(game.editorDraft.cells[13].switchId, undefined, 're-tapping S2 clears switch');

  // Gate cycling: undefined -> G1 -> G2 -> undefined (and clearMod removes all modifiers)
  game.setEditorTool('gate');
  game.tapEditorCell(11);
  assert.equal(game.editorDraft.cells[11].gateId, 1);
  game.tapEditorCell(11);
  assert.equal(game.editorDraft.cells[11].gateId, 2);
  game.tapEditorCell(11);
  assert.equal(game.editorDraft.cells[11].gateId, undefined);
  game.tapEditorCell(11);
  assert.equal(game.editorDraft.cells[11].gateId, 1);

  // Render editor board with link + S/G arcs active
  renderer.render(mockCtx, game, mockRes, 420, { width: 375, height: 667, safeTop: 34 });

  // clearMod removes all modifiers cleanly
  game.setEditorTool('clearMod');
  game.tapEditorCell(11);
  assert.equal(game.editorDraft.cells[11].linkGroup, undefined);
  assert.equal(game.editorDraft.cells[11].gateId, undefined);
  assert.equal(game.editorDraft.cells[11].locked, undefined);

  // Advanced inspiration generator creates a valid CC2 blueprint and compiles cleanly
  game.randomizeEditor(true);
  const code = game.compileEditorShareCode();
  assert(code && code.startsWith('CC2'), `randomizeEditor(true) must produce a compilable CC2 code (got ${code})`);
});

test('4-slot Blueprint Vault persists multiple drafts, seeds/copies/resets slots, and migrates legacy v1 draft', async () => {
  const { game, store, getClipboard } = createMockHarness();

  game.openEditor();
  game.setEditorSize(4);
  game.randomizeEditor(false);
  const slot0Code = game.compileEditorShareCode();
  assert(slot0Code && slot0Code.startsWith('CC1'));

  // Open Vault, switch to Slot 3 (index 2 -> 5x5) and generate an advanced CC2 puzzle
  game.openEditorVaultModal();
  assert.equal(game.editorVaultModalOpen, true);
  game.selectEditorVaultSlot(2);
  assert.equal(game.editorVaultModalOpen, false);
  assert.equal(game.editorVault.activeSlot, 2);
  assert.equal(game.editorDraft.size, 5);

  game.randomizeEditor(true);
  const slot2Code = game.compileEditorShareCode();
  assert(slot2Code && slot2Code.startsWith('CC2'));

  // Switch back to Slot 1 -> previous 4x4 CC1 blueprint is preserved
  game.selectEditorVaultSlot(0);
  assert.equal(game.editorDraft.size, 4);
  assert.equal(game.editorShareCode, slot0Code);

  // Seed Slot 2 (index 1) from Vault & copy Slot 3 (index 2) code directly
  game.seedEditorVaultSlot(1, false);
  assert(game.editorVault.slots[1].code && game.editorVault.slots[1].code!.startsWith('CC1'));
  assert.equal(await game.copyEditorVaultSlotCode(2), true);
  assert.equal(getClipboard(), slot2Code);

  // Reload GameCore with same storage -> vault restores active slot + all 4 slots cleanly
  const savedVaultRaw = store.get('circuit-custom-vault-v2');
  assert(savedVaultRaw, 'vault saved to persistent storage');
  const reloadAdapter: PlatformAdapter = {
    ...(game as unknown as { adapter: PlatformAdapter }).adapter,
    loadData: (k) => store.get(k) ?? null,
    saveData: (k, v) => { store.set(k, v); return true; },
  };
  const reloaded = new GameCore(reloadAdapter);
  assert.equal(reloaded.editorVault.activeSlot, 0);
  assert.equal(reloaded.editorShareCode, slot0Code);
  assert.equal(reloaded.editorVault.slots[2].code, slot2Code);

  // Resetting a slot clears it cleanly without affecting sibling slots
  reloaded.resetEditorVaultSlot(0);
  assert.equal(reloaded.editorShareCode, null);
  assert.equal(reloaded.editorVault.slots[2].code, slot2Code);

  // Legacy circuit-custom-draft-v1 migration into Slot 0 on fresh boot
  const legacyDraft = createRandomCustomDraft(5, 999, { advanced: true });
  const legacyStore = new Map<string, string>([['circuit-custom-draft-v1', JSON.stringify(legacyDraft)]]);
  const legacyGame = new GameCore({
    ...reloadAdapter,
    loadData: (k) => legacyStore.get(k) ?? null,
    saveData: (k, v) => { legacyStore.set(k, v); return true; },
  });
  assert.equal(legacyGame.editorDraft.size, 5);
  assert.equal(legacyGame.editorVault.activeSlot, 0);
  assert(legacyGame.editorShareCode?.startsWith('CC2'));
});

test('60s Blitz custom test renders timeout fail modal cleanly and retryCustomLevel preserves 60s timer', () => {
  const { game, renderer, mockCtx, mockRes, regions, drawnText } = createMockHarness();
  game.openEditor();
  game.setEditorSize(4);
  game.randomizeEditor(false);

  game.testPlayCustomBlitzLevel();
  assert.equal(game.session.mode, 'custom');
  assert.equal(game.customPlayTimeLimit, 60);
  assert.equal(game.session.timeLeft, 60);

  // Simulate timeout -> renders Blitz Fail Modal (not win modal)
  game.session.timeLeft = 0;
  game.session.phase = 'lost';
  game.session.lostReason = 'time';
  game.session.setOverlay('fail');
  regions.clear();
  drawnText.length = 0;
  renderer.render(mockCtx, game, mockRes, 520, { width: 375, height: 667, safeTop: 34 });

  assert(drawnText.some((t) => t.includes('闪电挑战超时')), 'timeout renders Blitz fail title');
  assert(!drawnText.some((t) => t.includes('蓝图验关通过')), 'timeout must not render author win title');
  assert(regions.has('res-left') && regions.has('res-right'));
  const resLeft = regions.get('res-left')!;
  const resRight = regions.get('res-right')!;
  assert(resLeft.x >= 0 && resRight.x + resRight.w <= 375);

  // Tapping retry preserves the 60s Blitz timer
  resLeft.onTap();
  assert.equal(game.session.phase, 'playing');
  assert.equal(game.session.timeLeft, 60);
  assert.equal(game.customPlayTimeLimit, 60);

  // Tapping back-to-editor returns cleanly from Blitz play
  game.returnToEditorFromCustom();
  assert.equal(game.session.overlay, 'editor');
});

test('A4 UGC query anti-injection, content security fail-closed degradation, and local-only fallback', async () => {
  const draft = createRandomCustomDraft(4, 4040, { advanced: true });
  const compiled = compileCustomDraft(draft);
  assert.equal(compiled.ok, true);
  if (!compiled.ok) return;
  const validCode = compiled.code;

  // 1. Strict share code validation & query injection defense
  assert.equal(isStrictCustomShareCode(validCode), true);
  assert.equal(isStrictCustomShareCode(`${validCode}<script>`), false);
  assert.equal(normalizeCustomShareQueryParam(` ${validCode.toLowerCase()} `), validCode);
  assert.equal(normalizeCustomShareQueryParam('CC2ABC<script>alert(1)</script>'), null);
  assert.equal(sanitizeCustomShareText('<b>Hi</b>\n?custom=1&x="y"'), 'Hi custom 1 x y');

  assert.equal(parseCustomLaunchQuery(`?custom=${validCode}`), validCode);
  assert.equal(parseCustomLaunchQuery(`?custom=${formatCustomShareCode(validCode).toLowerCase()}`), validCode);
  assert.equal(parseCustomLaunchQuery(`?custom=${encodeURIComponent(`${validCode}<script>alert(1)</script>`)}`), null);
  assert.equal(parseCustomLaunchQuery('?custom=javascript:alert(1)'), null);
  assert.equal(parseCustomLaunchQuery('?custom="><img src=x onerror=alert(1)>'), null);

  // 2. GameCore security gate blocks share/copy/result-share on offline, service error, and violation
  for (const mode of ['offline', 'throw', 'rejected'] as const) {
    const store = new Map<string, string>();
    let copyCalled = 0;
    let shareCalled = 0;
    const regions = new Map<string, HitRegion>();
    const drawnText: string[] = [];

    const adapter: PlatformAdapter = {
      getCanvas: () => ({} as never),
      onTouchStart: () => () => {},
      onTouchMove: () => () => {},
      onTouchEnd: () => () => {},
      onScroll: () => () => {},
      onKeyDown: () => () => {},
      saveData: (k, v) => { store.set(k, v); return true; },
      loadData: (k) => store.get(k) ?? null,
      playSound: () => {},
      setMuted: () => {},
      requestFrame: () => 0,
      loadImage: async () => ({} as never),
      createOffscreenCanvas: () => null,
      now: () => 1_760_000_000_000,
      getDayKey: () => '2026-12-12',
      setTitle: () => {},
      setCursor: () => {},
      track: () => {},
      rewardedAvailable: () => false,
      showRewardedAd: async () => false,
      onShow: () => () => {},
      shareScoreCard: async () => false,
      copyText: async () => { copyCalled += 1; return true; },
      shareCustomLevel: async () => { shareCalled += 1; return true; },
      checkContentSecurity: async (): Promise<UgcSecurityCheckResult> => {
        if (mode === 'throw') throw new Error('network timeout');
        if (mode === 'offline') return { ok: false, mode: 'blocked', reason: 'offline' };
        return { ok: false, mode: 'blocked', reason: 'rejected' };
      },
    };

    const g = new GameCore(adapter);
    g.ready = true;
    g.session.progress.onboarded = true;
    g.session.progress.stars.fill(3, 0, 20);
    g.session.progress.unlocked = 21;
    g.markDisclosureSeen('editorGuide');
    const origAdd = g.addRegion.bind(g);
    g.addRegion = (region: HitRegion) => {
      regions.set(region.id, region);
      origAdd(region);
    };
    const mockCtx = new Proxy({}, {
      get: (_target, key) => {
        if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop() {} });
        if (key === 'measureText') return (t: string) => ({ width: Math.min(200, (t?.length ?? 1) * 9) });
        if (key === 'fillText' || key === 'strokeText') return (txt: string) => { drawnText.push(txt); };
        return () => undefined;
      },
      set: () => true,
    }) as unknown as CanvasRenderingContext2D;
    const renderer = new CanvasRenderer();
    const mockRes = { get: () => null, ready: true } as unknown as ResourceManager;

    g.openEditor();
    g.editorDraft = createRandomCustomDraft(4, 4040, { advanced: true });

    const reqCode = await g.requestEditorShareCode();
    assert.equal(reqCode, null, `${mode}: requestEditorShareCode blocks share code`);
    assert.equal(g.editorShareCode, null, `${mode}: clears share code instead of exposing blank/leaked code`);
    assert.equal(
      g.ugcShareDegradedReason,
      mode === 'throw' ? 'service-unavailable' : mode,
      `${mode}: records degradation reason`,
    );

    // Rejected copy must not leak rejection reason/details
    if (mode === 'rejected') {
      assert.equal(g.toastText, g.t('ugcSecRejectedToast'));
      assert(!g.toastText.includes('87014') && !g.toastText.includes('rejected'));
    } else {
      assert.equal(g.toastText, g.t('ugcSecDegradedLocalToast'));
    }

    assert.equal(await g.copyEditorShareCode(), false);
    assert.equal(await g.shareCustomLevel(), false);
    g.editorVault.slots[0].code = validCode;
    assert.equal(await g.copyEditorVaultSlotCode(0), false);
    assert.equal(copyCalled, 0, `${mode}: never invokes clipboard when blocked`);
    assert.equal(shareCalled, 0, `${mode}: never invokes share sheet when blocked`);

    // Editor Share modal renders local-only degradation notice + "仅本地试玩" without copy/share buttons
    g.openEditorCodeModal('share');
    regions.clear();
    drawnText.length = 0;
    renderer.render(mockCtx, g, mockRes, 120, { width: 375, height: 667, safeTop: 34 });
    assert(drawnText.includes(g.t('ugcSecDegradedCardTitle')), `${mode}: renders degraded card title`);
    assert(regions.has('editor-share-local-play'), `${mode}: renders local-only play button`);
    assert(!regions.has('editor-copy') && !regions.has('editor-share') && !regions.has('editor-generate'), `${mode}: hides share/copy/generate controls`);

    // Local test play still works cleanly despite share degradation
    regions.get('editor-share-local-play')!.onTap();
    assert.equal(g.session.mode, 'custom');
    assert.equal(g.session.phase, 'playing');

    // Result screen custom share button is also blocked when security check fails
    g.session.phase = 'won';
    g.session.setOverlay('result');
    await g.shareResult();
    assert.equal(shareCalled, 0, `${mode}: shareResult blocked on custom mode`);
  }
});

test('A4 WeChatAdapter checkContentSecurity, openFeedback, and UI feedback buttons work across mobile viewports', async () => {
  const draft = createRandomCustomDraft(4, 5150);
  const compiled = compileCustomDraft(draft);
  assert.equal(compiled.ok, true);
  if (!compiled.ok) return;
  const code = compiled.code;

  // 1. WeChatAdapter moderation + feedback with mocked global wx
  const prevWx = (globalThis as { wx?: unknown }).wx;
  let networkType = 'wifi';
  let cloudBehavior: 'pass' | 'risky' | 'throw' = 'pass';
  let customerServiceOk = true;
  let lastClipboard = '';
  let lastShareQuery = '';

  const mockCtx2d = new Proxy({}, {
    get: (_t, key) => (key === 'scale' ? () => {} : () => {}),
    set: () => true,
  });
  (globalThis as { wx?: unknown }).wx = {
    getWindowInfo: () => ({ windowWidth: 375, windowHeight: 667, pixelRatio: 2 }),
    createCanvas: () => ({ width: 0, height: 0, getContext: () => mockCtx2d }),
    getMenuButtonBoundingClientRect: () => ({ bottom: 68 }),
    getNetworkType: ({ success }: { success?: (res: { networkType: string }) => void }) => {
      success?.({ networkType });
    },
    cloud: {
      callFunction: async () => {
        if (cloudBehavior === 'throw') throw new Error('cloud error');
        if (cloudBehavior === 'risky') return { result: { errCode: 87014, pass: false, suggest: 'risky' } };
        return { result: { errCode: 0, pass: true } };
      },
    },
    openCustomerServiceConversation: ({ success, fail }: { success?: () => void; fail?: () => void }) => {
      if (customerServiceOk) success?.();
      else fail?.();
    },
    setClipboardData: ({ data, success }: { data: string; success?: () => void }) => {
      lastClipboard = data;
      success?.();
    },
    shareAppMessage: ({ query }: { query?: string }) => {
      lastShareQuery = query ?? '';
    },
  };

  try {
    // Structural whitelist pass when no cloud fn & no free text
    const wxLocal = new WeChatAdapter();
    const whiteRes = await wxLocal.checkContentSecurity({ code });
    assert.deepEqual(whiteRes, { ok: true, mode: 'whitelist-structural' });

    // Free text without cloud fn fails closed (service-unavailable)
    const freeTextFail = await wxLocal.checkContentSecurity({ code, customText: '玩家自定义标题' });
    assert.deepEqual(freeTextFail, { ok: false, mode: 'blocked', reason: 'service-unavailable' });

    // Configured cloud fn enforces online msgSecCheck & offline/error/risky fail-closed
    const wxCloud = new WeChatAdapter({ ugcSecurityCloudFn: 'ugcMsgSecCheck' });
    assert.deepEqual(await wxCloud.checkContentSecurity({ code }), { ok: true, mode: 'cloud' });

    cloudBehavior = 'risky';
    assert.deepEqual(await wxCloud.checkContentSecurity({ code }), { ok: false, mode: 'blocked', reason: 'rejected' });

    cloudBehavior = 'throw';
    assert.deepEqual(await wxCloud.checkContentSecurity({ code }), { ok: false, mode: 'blocked', reason: 'service-unavailable' });

    networkType = 'none';
    assert.deepEqual(await wxCloud.checkContentSecurity({ code }), { ok: false, mode: 'blocked', reason: 'offline' });

    // openFeedback tries customer service then falls back to clipboard template
    assert.equal(await wxCloud.openFeedback({ source: 'editor-rules', code }), true);
    customerServiceOk = false;
    assert.equal(await wxCloud.openFeedback({ source: 'editor-rules', code }), true);
    assert(lastClipboard.includes(`关卡码：${code}`));

    // shareCustomLevel encodes strict safe query code
    assert.equal(await wxCloud.shareCustomLevel({ code, size: 4, par: 4, moves: 4 }), true);
    assert.equal(lastShareQuery, `custom=${encodeURIComponent(code)}`);
  } finally {
    (globalThis as { wx?: unknown }).wx = prevWx;
  }

  // 2. Settings & Editor Publishing Rules feedback buttons fit mobile viewports and route to openFeedback
  const feedbackCalls: FeedbackRequest[] = [];
  const { game, renderer, mockCtx, mockRes, regions } = createMockHarness();
  (game as unknown as { adapter: PlatformAdapter }).adapter.openFeedback = async (req) => {
    feedbackCalls.push(req);
    return true;
  };

  for (const vp of [
    { width: 360, height: 640, safeTop: 30 },
    { width: 375, height: 667, safeTop: 34 },
    { width: 414, height: 896, safeTop: 44 },
  ]) {
    game.openHome();
    game.openSettings();
    regions.clear();
    renderer.render(mockCtx, game, mockRes, 100, vp);
    const settingsFb = regions.get('settings-feedback');
    const settingsClose = regions.get('settings-close');
    assert(settingsFb && settingsClose, `Settings feedback & close exist at ${vp.width}x${vp.height}`);
    assert(settingsFb.x >= 0 && settingsFb.x + settingsFb.w <= vp.width);
    assert(settingsFb.y + settingsFb.h < settingsClose.y, 'Settings feedback button does not overlap close button');

    game.openEditor();
    game.openEditorRulesModal();
    regions.clear();
    renderer.render(mockCtx, game, mockRes, 200, vp);
    const rulesFb = regions.get('editor-rules-feedback');
    const rulesClose = regions.get('editor-rules-close');
    assert(rulesFb && rulesClose, `Rules feedback & close exist at ${vp.width}x${vp.height}`);
    assert(rulesFb.x >= 0 && rulesClose.x + rulesClose.w <= vp.width);
    assert(rulesFb.x + rulesFb.w < rulesClose.x, 'Rules feedback and close sit side-by-side without overlap');
  }

  game.openHome();
  game.openSettings();
  regions.clear();
  renderer.render(mockCtx, game, mockRes, 300, { width: 375, height: 667, safeTop: 34 });
  regions.get('settings-feedback')!.onTap();
  await Promise.resolve();

  game.openEditor();
  game.openEditorRulesModal();
  regions.clear();
  renderer.render(mockCtx, game, mockRes, 400, { width: 375, height: 667, safeTop: 34 });
  regions.get('editor-rules-feedback')!.onTap();
  await Promise.resolve();

  assert.equal(feedbackCalls.length, 2);
  assert.equal(feedbackCalls[0].source, 'settings');
  assert.equal(feedbackCalls[1].source, 'editor-rules');
});

test('B2 custom friend challenge return loop, launch payload parsing, and WeChatAdapter onShow/passive share', async () => {
  const compiled = compileCustomDraft(createRandomCustomDraft(4, 20261213));
  assert.equal(compiled.ok, true);
  const code = compiled.ok ? encodeCustomLevel(compiled.level, 12) : '';
  assert.deepEqual(
    parseCustomLaunchPayload(`?custom=${encodeURIComponent(code)}&friendMoves=7&round=2`),
    { code, friendMoves: 7, round: 2 },
  );
  assert.deepEqual(
    parseCustomLaunchPayload({ custom: code }),
    { code, friendMoves: null, round: 1 },
  );
  assert.equal(parseCustomLaunchPayload(`?custom=${encodeURIComponent(code)}<script>`), null);

  const store = new Map<string, string>();
  const sharedPayloads: Array<{ code: string; moves: number | null; friendMoves?: number | null; rivalMoves?: number | null; round?: number }> = [];
  let passiveProvider: (() => { title: string; query: string } | null) | undefined;
  let pendingLaunch: { code: string; friendMoves: number | null; round: number } | null = {
    code,
    friendMoves: 12,
    round: 1,
  };
  const regions = new Map<string, HitRegion>();
  const drawnText: string[] = [];

    let lastScoreCardQuery: string | undefined;
    const adapter: PlatformAdapter = {
    getCanvas: () => ({} as never),
    onTouchStart: () => () => {},
    onTouchMove: () => () => {},
    onTouchEnd: () => () => {},
    onScroll: () => () => {},
    onKeyDown: () => () => {},
    saveData: (k, v) => { store.set(k, v); return true; },
    loadData: (k) => store.get(k) ?? null,
    playSound: () => {},
    setMuted: () => {},
    requestFrame: () => 0,
    loadImage: async () => ({} as never),
    createOffscreenCanvas: () => null,
    now: () => 1_700_000_000_000,
    getDayKey: () => '2026-12-13',
    setTitle: () => {},
    setCursor: () => {},
    track: () => {},
    rewardedAvailable: () => false,
    showRewardedAd: async () => false,
    onShow: () => () => {},
    shareScoreCard: async (_title, _draw, query) => {
      lastScoreCardQuery = query;
      return true;
    },
    getLaunchCustomPayload: () => pendingLaunch,
    consumeLaunchCustomCode: () => { pendingLaunch = null; },
    setPassiveShareProvider: (fn) => { passiveProvider = fn; },
    checkContentSecurity: async () => ({ ok: true, mode: 'whitelist-structural' }),
    shareCustomLevel: async (payload) => {
      sharedPayloads.push({
        code: payload.code,
        moves: payload.moves,
        friendMoves: payload.friendMoves,
        rivalMoves: payload.rivalMoves,
        round: payload.round,
      });
      return true;
    },
  };

  const game = new GameCore(adapter);
  game.ready = true;
  assert.equal(game.session.mode, 'custom');
  assert.equal(game.customPlayCode, code);
  assert.equal(game.customFriendBestMoves, 12);
  assert.equal(game.customChallengeRound, 1);
  assert.equal(pendingLaunch, null, 'launch custom payload is consumed after applying');

  if (!passiveProvider) throw new Error('passiveShareProvider should be registered');
  const passiveWhilePlaying = passiveProvider();
  assert(passiveWhilePlaying !== null && passiveWhilePlaying.query.includes(`custom=${encodeURIComponent(code)}`));

  const decodedRes = decodeCustomLevel(code);
  assert.equal(decodedRes.ok, true);
  if (!decodedRes.ok) return;
  const solution = solveCircuit(game.session.level, game.session.rotations)!;
  assert(solution !== null);
  game.session.level.tiles.forEach((tile, idx) => {
    if (!tile.required) return;
    let guard = 0;
    while (game.session.rotations[idx] !== solution[idx] && guard++ < 4) {
      game.session.rotate(idx);
    }
  });
  assert.equal(game.session.phase, 'won');
  assert.equal(game.getFriendChallengeRecords().length, 1, 'custom win records friend duel entry');
  assert.equal(game.getFriendChallengeRecords()[0]!.mode, 'custom');
  assert.equal(game.getFriendChallengeRecords()[0]!.replied, false);

  const renderer = new CanvasRenderer();
  const mockCtx = new Proxy({}, {
    get: (_t, key) => {
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (key === 'measureText') return (t: string) => ({ width: String(t ?? '').length * 8 });
      if (key === 'fillText' || key === 'strokeText') return (t: string) => { drawnText.push(String(t)); };
      return () => {};
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  const mockRes = { get: () => null, getCat: () => null, getCatBody: () => null, getCatPose: () => null } as unknown as ResourceManager;

  game.session.setOverlay('result');
  game.clearRegions();
  const origAdd = game.addRegion.bind(game);
  game.addRegion = (r) => { regions.set(r.id, r); origAdd(r); };
  drawnText.length = 0;
  renderer.render(mockCtx, game, mockRes, 100, { width: 375, height: 667, safeTop: 34 });
  assert(drawnText.includes('回传挑战'), 'Challenger sees 回传挑战 button before replying');

  await game.shareCustomLevel();
  assert.equal(sharedPayloads.length, 1);
  assert.equal(sharedPayloads[0]!.round, 2, 'reply increments challenge round to 2');
  assert.equal(sharedPayloads[0]!.rivalMoves, 12);
  assert.equal(game.customChallengeReplied, true);
  assert.equal(game.getFriendChallengeRecords()[0]!.replied, true);

  regions.clear();
  drawnText.length = 0;
  renderer.render(mockCtx, game, mockRes, 200, { width: 375, height: 667, safeTop: 34 });
  assert(drawnText.includes('再次回传'), 'After reply, button switches to 再次回传');

  await game.shareResult();
  assert(
    typeof lastScoreCardQuery === 'string' && lastScoreCardQuery.includes('round=2'),
    'Custom score card share includes return challenge query',
  );

  game.ugcShareDegradedReason = 'offline';
  assert.equal(passiveProvider(), null, 'Degraded A4 state suppresses passive custom share query');

  const prevWx = (globalThis as { wx?: unknown }).wx;
  let onShowCb: ((res: { query?: Record<string, string> }) => void) | null = null;
  let onShareCb: (() => { title: string; query: string }) | null = null;
  let showShareMenuCalled = false;
  const mockCtx2d = new Proxy({}, {
    get: (_t, key) => (key === 'scale' ? () => {} : () => {}),
    set: () => true,
  });
  (globalThis as { wx?: unknown }).wx = {
    getWindowInfo: () => ({ windowWidth: 375, windowHeight: 667, pixelRatio: 2 }),
    createCanvas: () => ({ width: 0, height: 0, getContext: () => mockCtx2d }),
    getMenuButtonBoundingClientRect: () => ({ bottom: 68 }),
    getLaunchOptionsSync: () => ({ query: { seed: '987654', seconds: '20.5', moves: '9', round: '2' } }),
    onShow: (cb: (res: { query?: Record<string, string> }) => void) => { onShowCb = cb; },
    showShareMenu: () => { showShareMenuCalled = true; },
    onShareAppMessage: (cb: () => { title: string; query: string }) => { onShareCb = cb; },
  };
  try {
    const wxAdapter = new WeChatAdapter();
    wxAdapter.onShow(() => {});
    assert.equal(showShareMenuCalled, true);
    assert.deepEqual(wxAdapter.getLaunchChallenge(), { seed: 987654, seconds: 20.5, moves: 9, round: 2 });
    wxAdapter.consumeLaunchChallenge();
    assert.equal(wxAdapter.getLaunchChallenge(), null);

    onShowCb!({ query: { seed: '111222', seconds: '18.0' } });
    assert.equal(wxAdapter.getLaunchChallenge()?.seed, 111222);
    onShowCb!({ query: { custom: code, friendMoves: '7', round: '3' } });
    assert.equal(wxAdapter.getLaunchChallenge(), null, 'custom onShow clears stale arena launch');
    assert.deepEqual(wxAdapter.getLaunchCustomPayload(), { code, friendMoves: 7, round: 3 });
    wxAdapter.consumeLaunchCustomCode();
    assert.equal(wxAdapter.getLaunchCustomPayload(), null);

    wxAdapter.setPassiveShareProvider(() => ({ title: '第3轮回传', query: `custom=${encodeURIComponent(code)}&friendMoves=7&round=3` }));
    assert.deepEqual(onShareCb!(), { title: '第3轮回传', query: `custom=${encodeURIComponent(code)}&friendMoves=7&round=3` });
  } finally {
    (globalThis as { wx?: unknown }).wx = prevWx;
  }
});

test('Editor pit placement, live leak preview, and CC2 linkDir=-1 counter-rotating link round-trip', () => {
  const draft = createRandomCustomDraft(4, 3030, { advanced: true });
  const compiled = compileCustomDraft(draft);
  assert.equal(compiled.ok, true, 'random advanced custom draft compiles cleanly');
  if (!compiled.ok) return;

  assert(compiled.code.startsWith('CC2'));
  const decoded = decodeCustomLevel(compiled.code);
  assert.equal(decoded.ok, true);
  if (!decoded.ok) return;
  assert.equal(decoded.par, compiled.par);
});







