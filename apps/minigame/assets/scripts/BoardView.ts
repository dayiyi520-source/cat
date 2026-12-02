import { Color, Graphics, Label, Layers, Node, Sprite, tween, UITransform, Vec3 } from 'cc';
import { BASE_MASK, canRotateTile, DIRECTIONS, isRotatable, rotateMask } from './core/rules';
import type { Change, GameSession } from './core/session';
import type { Art } from './Art';
import GEOMETRY from './core/geometry';
import { SKINS } from './core/save';

const WIRE_DARK = new Color(25, 48, 71, 255);
const WIRE_COPPER = new Color(224, 162, 92, 255);
const WIRE_LIVE = new Color(255, 214, 99, 255);
const BRIDGE_LOWER = new Color(107, 138, 166, 255);
const LINK_BADGES = ['甲', '乙', '丙', '丁', '戊'];

const UP = new Vec3(0, 1, 0);
const RIGHT = new Vec3(1, 0, 0);
const DOWN = new Vec3(0, -1, 0);
const LEFT = new Vec3(-1, 0, 0);
const FACING = [UP, RIGHT, DOWN, LEFT];

const TILE_FOR: Record<string, string> = {
  power: 'tile-power', straight: 'tile-straight', elbow: 'tile-elbow', tee: 'tile-tee',
  cross: 'tile-cross', bulb: 'tile-bulb-off', obstacle: 'tile-obstacle', empty: 'tile-empty',
  bridge: 'tile-empty', rock: 'tile-empty', pit: 'tile-empty',
};

export class BoardView {
  readonly root: Node;
  private wireBase: Graphics;
  private wireCopper: Graphics;
  private wireLive: Graphics;
  private wireSurge: Graphics;
  private clock = 0;
  private surgeAt = -1e9;
  private surgeEdges: [number, number][] = [];
  private surgeDepth = new Map<number, number>();
  private effects: Node;
  private tiles: Node[] = [];
  private positions: Vec3[] = [];
  private cellSize = 0;
  private area = 0;
  private rotationBase: number[] = [];
  onRotate: (() => void) | null = null;
  onDenied: (() => void) | null = null;
  onTileTap: ((index: number) => boolean) | null = null;

  constructor(private session: GameSession, private art: Art, parent: Node) {
    this.root = new Node('Board');
    this.root.layer = Layers.Enum.UI_2D;
    parent.addChild(this.root);
    this.root.addComponent(UITransform);

    const makeWires = (name: string): Graphics => {
      const node = new Node(name);
      node.layer = Layers.Enum.UI_2D;
      this.root.addChild(node);
      return node.addComponent(Graphics);
    };
    this.wireBase = makeWires('WireBase');
    this.wireCopper = makeWires('WireCopper');
    this.wireLive = makeWires('WireLive');
    this.wireSurge = makeWires('WireSurge');

    this.effects = new Node('Effects');
    this.effects.layer = Layers.Enum.UI_2D;
    this.root.addChild(this.effects);
  }

  tick(dt: number): void {
    this.clock += dt;
    if (this.clock - this.surgeAt < 900) this.redraw();
  }

  popBulb(index: number): void {
    const node = this.tiles[index];
    if (!node) return;
    node.setScale(1, 1, 1);
    tween(node)
      .to(0.09, { scale: new Vec3(1.2, 1.2, 1) }, { easing: 'quadOut' })
      .to(0.2, { scale: new Vec3(1, 1, 1) }, { easing: 'quadIn' })
      .start();
  }

  surge(): void {
    this.surgeAt = this.clock;
    this.surgeEdges = [...this.session.circuit.edges];
    this.surgeDepth.clear();
    const source = this.session.level.source;
    this.surgeDepth.set(source, 0);
    const queue = [source];
    const adjacency = new Map<number, number[]>();
    for (const [a, b] of this.surgeEdges) {
      (adjacency.get(a) ?? adjacency.set(a, []).get(a)!).push(b);
      (adjacency.get(b) ?? adjacency.set(b, []).get(b)!).push(a);
    }
    for (let head = 0; head < queue.length; head++) {
      const node = queue[head];
      const depth = this.surgeDepth.get(node) ?? 0;
      for (const next of adjacency.get(node) ?? []) {
        if (this.surgeDepth.has(next)) continue;
        this.surgeDepth.set(next, depth + 1);
        queue.push(next);
      }
    }
  }

  build(area: number): void {
    this.clear();
    this.area = area;
    const size = this.session.level.size;
    const gap = Math.max(3, Math.min(7, area * 0.012));
    this.cellSize = (area - gap * (size - 1) - 4) / size;
    const stride = this.cellSize + gap;
    this.rotationBase = this.session.level.tiles.map(() => 0);

    this.positions = this.session.level.tiles.map((_tile, index) => new Vec3(
      (index % size - (size - 1) / 2) * stride,
      ((size - 1) / 2 - Math.floor(index / size)) * stride,
      0,
    ));

    const tileLayer = new Node('Tiles');
    tileLayer.layer = Layers.Enum.UI_2D;
    this.root.addChild(tileLayer);
    this.root.setSiblingIndex(0);

    this.session.level.tiles.forEach((tile, index) => {
      const node = new Node(`Tile${index}`);
      node.layer = Layers.Enum.UI_2D;
      tileLayer.addChild(node);
      node.setPosition(this.positions[index]);
      const sprite = node.addComponent(Sprite);
      sprite.sizeMode = Sprite.SizeMode.CUSTOM;
      sprite.spriteFrame = this.art.frame(this.textureKey(index) as never);
      node.getComponent(UITransform)!.setContentSize(this.cellSize * GEOMETRY.displayScale, this.cellSize * GEOMETRY.displayScale);
      if (tile.kind === 'empty') sprite.color = new Color(255, 255, 255, 107);
      else if (tile.kind === 'rock') sprite.color = new Color(115, 130, 145, 235);
      else if (tile.kind === 'pit') sprite.color = new Color(36, 56, 78, 235);
      else if (tile.kind === 'obstacle') sprite.color = new Color(255, 255, 255, 204);
      else this.tintBulb(sprite, index);
      node.angle = this.spriteAngle(index);
      this.rotationBase[index] = node.angle;

      if (tile.locked || tile.linkGroup || tile.kind === 'rock' || tile.kind === 'pit' || tile.kind === 'bridge') {
        const tag = new Node(`Badge${index}`);
        tag.layer = Layers.Enum.UI_2D;
        node.addChild(tag);
        const label = tag.addComponent(Label);
        label.fontSize = Math.max(16, Math.round(this.cellSize * 0.28));
        label.lineHeight = label.fontSize + 4;
        label.string = tile.kind === 'rock' ? '石' : tile.kind === 'pit' ? '坑' : tile.kind === 'bridge' ? '桥' : tile.locked ? '锁' : LINK_BADGES[((tile.linkGroup ?? 1) - 1) % LINK_BADGES.length];
        label.color = tile.locked ? new Color(255, 214, 99, 255) : new Color(255, 255, 255, 235);
        tag.setPosition(tile.kind === 'rock' || tile.kind === 'pit' || tile.kind === 'bridge' ? 0 : -this.cellSize * 0.28, tile.kind === 'rock' || tile.kind === 'pit' || tile.kind === 'bridge' ? 0 : this.cellSize * 0.28);
      }

      this.tiles.push(node);
    });

    this.root.getComponent(UITransform)!.setContentSize(area, area);
    this.root.off(Node.EventType.TOUCH_END, this.onTouch, this);
    this.root.on(Node.EventType.TOUCH_END, this.onTouch, this);
    this.redraw();
  }

  private clear(): void {
    this.root.off(Node.EventType.TOUCH_END, this.onTouch, this);
    for (const tile of this.tiles) tile.destroy();
    this.tiles = [];
    this.positions = [];
    for (const child of [...this.effects.children]) child.destroy();
    this.wireBase.clear();
    this.wireCopper.clear();
    this.wireLive.clear();
    this.wireSurge.clear();
  }

  private textureKey(index: number): string {
    const tile = this.session.level.tiles[index];
    if (tile.kind === 'bulb') return this.session.circuit.lit.has(index) ? 'tile-bulb-on' : 'tile-bulb-off';
    return TILE_FOR[tile.kind] ?? 'tile-empty';
  }

  private spriteAngle(index: number): number {
    const tile = this.session.level.tiles[index];
    if (!canRotateTile(tile)) return -tile.initial * 90;
    // Cocos is y-up: clockwise rotation needs a negative angle.
    return -this.session.rotations[index] * 90;
  }

  private onTouch(event: { getUILocation(): { x: number; y: number } }): void {
    if (!this.session.active) return;
    const ui = event.getUILocation();
    const local = this.root.getComponent(UITransform)!.convertToNodeSpaceAR(new Vec3(ui.x, ui.y, 0));
    const size = this.session.level.size;
    const stride = this.cellSize + Math.max(3, Math.min(7, this.area * 0.012));
    const col = Math.round(local.x / stride + (size - 1) / 2);
    const row = Math.round((size - 1) / 2 - local.y / stride);
    if (col < 0 || row < 0 || col >= size || row >= size) return;
    const index = row * size + col;
    if (this.onTileTap && this.onTileTap(index)) return;
    const tile = this.session.level.tiles[index];
    if (!tile || !canRotateTile(tile)) {
      this.onDenied?.();
      return;
    }
    if (this.session.rotate(index)) this.onRotate?.();
    else this.onDenied?.();
  }

  apply(change: Change): void {
    if (change.type === 'load' || change.type === 'restart' || change.type === 'tool') {
      this.build(this.area);
      return;
    }
    if (change.type === 'rotate' || change.type === 'undo') {
      const cells = change.cells ?? (change.cell !== undefined ? [change.cell] : []);
      for (const cell of cells) {
        const node = this.tiles[cell];
        if (node) {
          const target = this.spriteAngle(cell);
          const from = target + Math.round((node.angle - target) / 360) * 360;
          node.angle = from;
          tween(node).to(0.14, { angle: target }, { easing: 'cubicOut' }).start();
        }
        this.spark(cell, 'fx-rotation', 0.95, 0.35);
      }
      this.redraw();
    }
    if (change.type === 'hint' && this.session.hint) {
      this.spark(this.session.hint.cell, 'fx-hint-ring', 1.2, 1.2);
      this.spark(this.session.hint.bulb, 'fx-hint-ring', 1.2, 1.2);
    }
    this.session.level.goals.forEach((index) => this.setTexture(index));
    for (const index of change.newlyLit ?? []) {
      if (!this.session.progress.reducedMotion) this.spark(index, 'fx-bulb-ignition', 1.15, 0.45);
    }
    this.redraw();
  }

  private setTexture(index: number): void {
    const node = this.tiles[index];
    if (!node) return;
    const sprite = node.getComponent(Sprite)!;
    sprite.spriteFrame = this.art.frame(this.textureKey(index) as never);
    this.tintBulb(sprite, index);
  }

  private tintBulb(sprite: Sprite, index: number): void {
    const tile = this.session.level.tiles[index];
    const skin = SKINS.find((entry) => entry.id === this.session.progress.skin);
    if (tile.kind !== 'bulb' || !this.session.circuit.lit.has(index) || !skin || skin.id === 'sunlight') {
      sprite.color = new Color(255, 255, 255, 255);
      return;
    }
    sprite.color = new Color().fromHEX(skin.color);
  }

  private spark(index: number, key: string, scale: number, life: number): void {
    const at = this.positions[index];
    const frame = this.art.frame(key as never);
    if (!at || !frame) return;
    const node = new Node(key);
    node.layer = Layers.Enum.UI_2D;
    this.effects.addChild(node);
    node.setPosition(at);
    const sprite = node.addComponent(Sprite);
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    sprite.spriteFrame = frame;
    const size = this.cellSize * scale;
    node.getComponent(UITransform)!.setContentSize(size, size);
    sprite.color = new Color(255, 255, 255, 180);
    tween(node)
      .to(life, { scale: new Vec3(1.18, 1.18, 1) }, { easing: 'quadOut' })
      .call(() => {
        sprite.color = new Color(255, 255, 255, 0);
        node.destroy();
      })
      .start();
  }

  redraw(): void {
    this.wireBase.clear();
    this.wireCopper.clear();
    this.wireLive.clear();
    this.wireSurge.clear();
    if (!this.positions.length) return;
    const unit = (this.cellSize * GEOMETRY.displayScale) / GEOMETRY.textureSize;
    const face = (GEOMETRY.center - GEOMETRY.faceInset - 1) * unit;
    const live = this.session.circuit.powered;
    const edges: { ax: number; ay: number; bx: number; by: number; powered: boolean }[] = [];
    this.session.level.tiles.forEach((tile, index) => {
      if (tile.kind === 'bridge') {
        const pos = this.positions[index];
        const half = this.cellSize * 0.48;
        const ch = this.session.circuit.poweredChannels.get(index);
        edges.push({ ax: pos.x - half, ay: pos.y, bx: pos.x + half, by: pos.y, powered: Boolean(ch?.h) });
        edges.push({ ax: pos.x, ay: pos.y - half, bx: pos.x, by: pos.y + half, powered: Boolean(ch?.v) });
      }
      DIRECTIONS.forEach((direction, ordinal) => {
        const next = this.neighbour(index, ordinal);
        if (next === null || next < index) return;
        const a = this.positions[index];
        const b = this.positions[next];
        if (!a || !b) return;
        const facing = FACING[ordinal];
        edges.push({
          ax: a.x + facing.x * face, ay: a.y + facing.y * face,
          bx: b.x - facing.x * face, by: b.y - facing.y * face,
          powered: live.has(index) && live.has(next),
        });
      });
    });

    const draw = (target: Graphics, width: number, color: Color, subset: typeof edges): void => {
      if (!subset.length) return;
      target.lineWidth = width;
      target.strokeColor = color;
      for (const edge of subset) {
        target.moveTo(edge.ax, edge.ay);
        target.lineTo(edge.bx, edge.by);
      }
      target.stroke();
    };

    draw(this.wireBase, GEOMETRY.collarWidth * unit, WIRE_DARK, edges);
    draw(this.wireCopper, (GEOMETRY.collarWidth - 4) * unit, WIRE_COPPER, edges.filter((edge) => !edge.powered));
    draw(this.wireLive, (GEOMETRY.collarWidth - 4) * unit, WIRE_LIVE, edges.filter((edge) => edge.powered));

    // Current surge: a bright wavefront travelling out from the source.
    const surgeAge = this.clock - this.surgeAt;
    if (surgeAge >= 0 && surgeAge < 900 && this.surgeEdges.length) {
      const progress = Math.min(1, surgeAge / 650);
      let maxDepth = 0;
      for (const value of this.surgeDepth.values()) maxDepth = Math.max(maxDepth, value);
      const front = progress * (maxDepth + 1.5);
      const g = this.wireSurge;
      g.lineWidth = (GEOMETRY.collarWidth - 4) * unit;
      g.strokeColor = new Color(255, 236, 150, 235);
      for (const [a, b] of this.surgeEdges) {
        const depth = Math.max(this.surgeDepth.get(a) ?? 0, this.surgeDepth.get(b) ?? 0);
        if (depth > front + 0.05 || depth < front - 1.6) continue;
        const pa = this.positions[a];
        const pb = this.positions[b];
        if (!pa || !pb) continue;
        const dx = pb.x - pa.x;
        const dy = pb.y - pa.y;
        const dirIndex = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 0 : 2);
        const facing = FACING[dirIndex];
        g.moveTo(pa.x + facing.x * face, pa.y + facing.y * face);
        g.lineTo(pb.x - facing.x * face, pb.y - facing.y * face);
      }
      g.stroke();
    }

    void BRIDGE_LOWER;
  }

  private neighbour(index: number, ordinal: number): number | null {
    const size = this.session.level.size;
    const x = (index % size) + DIRECTIONS[ordinal].dx;
    const y = Math.floor(index / size) + DIRECTIONS[ordinal].dy;
    if (x < 0 || y < 0 || x >= size || y >= size) return null;
    const next = y * size + x;
    const a = this.session.circuit.masks[index];
    const b = this.session.circuit.masks[next];
    return (a & DIRECTIONS[ordinal].bit) && (b & DIRECTIONS[ordinal].opposite) ? next : null;
  }

  maskOf(index: number): number {
    const tile = this.session.level.tiles[index];
    return rotateMask(BASE_MASK[tile.kind], isRotatable(tile.kind) ? this.session.rotations[index] : tile.initial);
  }
}
