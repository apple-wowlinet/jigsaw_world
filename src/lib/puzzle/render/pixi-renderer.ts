/**
 * PuzzleRenderer —— PixiJS v8 渲染层 + 游戏组装
 * 场景图：viewportRoot（相机） → [世界边框, 预览层, 拼块容器, 特效层]
 * 模型（PuzzleCore）即时更新；渲染层通过每帧同步 + 每块 renderOffset
 * （吸附回弹/旋转补间）投影模型状态。
 */
import {
  Application,
  Container,
  Graphics,
  Rectangle,
  Sprite,
  Texture,
} from 'pixi.js';
import { PuzzleCore } from '@/lib/puzzle/core/puzzle-core';
import { restore, serialize } from '@/lib/puzzle/core/save';
import { pieceBounds } from '@/lib/puzzle/core/group';
import { MARGIN } from '@/lib/puzzle/core/constants';
import type {
  DebugOverlapPair,
  DebugPieceInfo,
  Piece,
  PieceChoice,
  PuzzleDebugInfo,
  SaveGameV6,
  SnapEvent,
} from '@/lib/puzzle/core/types';
import type { SubjectData } from '@/lib/puzzle/core/subject';
import { bakeAtlas, makeAlphaAt, type AtlasResult } from './atlas';
import { SnapIndicator } from './snap-indicator';
import { TweenRunner, easeOutQuad } from './tween';
import { Viewport, ZOOM_MAX, ZOOM_MIN } from './viewport';
import { InputController } from './input';
import { sfx } from '@/lib/puzzle/audio/sfx';

export interface GameCallbacks {
  onProgress?: (pct: number) => void;
  onComplete?: () => void;
  onMove?: (moves: number) => void;
  /** 任何会改变存档的操作后触发（防抖自动存档用） */
  onDirty?: () => void;
  onTrayChange?: () => void;
}

export interface TrayPieceItem {
  id: number;
  isEdge: boolean;
  colorSort: number;
  angle: number;
}

export interface CreateGameOptions {
  mount: HTMLElement;
  subject: SubjectData;
  choice: PieceChoice;
  seed: number;
  rotationEnabled: boolean;
  showPreview: boolean;
  callbacks: GameCallbacks;
  save?: SaveGameV6 | null;
}

interface PieceView {
  sprite: Sprite;
  dx: number; // 渲染偏移（补间衰减到 0）
  dy: number;
  dr: number; // 角度偏移（度）
}

const SETTLE_MS = 120;
const ROTATE_MS = 150;

export class PuzzleGame {
  core = new PuzzleCore();
  app: Application | null = null;
  viewport!: Viewport;
  tweens = new TweenRunner();
  paused = false;
  onDragRelease?: (clientX: number, clientY: number) => boolean;

  private atlas: AtlasResult | null = null;
  private views = new Map<Piece, PieceView>();
  private thumbCropCache = new Map<
    number,
    { sx: number; sy: number; sw: number; sh: number }
  >();
  private piecesLayer = new Container();
  private fxLayer = new Container();
  private previewLayer = new Container();
  private previewSprite: Sprite | null = null;
  private previewBorder: Graphics | null = null;
  private worldFrame = new Graphics();
  private root = new Container();
  private indicator: SnapIndicator | null = null;
  private input: InputController | null = null;
  private callbacks: GameCallbacks = {};
  private subject!: SubjectData;
  private destroyed = false;
  private dirty = true;
  private contextLostHandler: ((e: Event) => void) | null = null;
  private contextRestoredHandler: (() => void) | null = null;

  async init(opts: CreateGameOptions) {
    this.callbacks = opts.callbacks;
    this.subject = opts.subject;

    const mount = opts.mount;
    const boardW = Math.max(320, mount.clientWidth);
    const boardH = Math.max(320, mount.clientHeight);

    const app = new Application();
    await app.init({
      resizeTo: mount,
      antialias: true,
      preference: 'webgl',
      backgroundAlpha: 0,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
    });
    if (this.destroyed) {
      app.destroy(true, { children: true, texture: true });
      return;
    }
    this.app = app;
    mount.appendChild(app.canvas);
    app.canvas.style.touchAction = 'none';
    app.canvas.style.display = 'block';

    // 模型初始化（世界尺寸可能大于屏幕）
    this.core.init(
      opts.subject,
      opts.choice,
      opts.seed,
      boardW,
      boardH,
      opts.rotationEnabled
    );

    // 恢复存档（切图确定性保证 seed 匹配即可恢复）
    if (opts.save) restore(this.core, opts.save);

    // 烘焙图集 + 命中测试
    this.atlas = bakeAtlas(
      this.core.pieces,
      opts.subject,
      window.devicePixelRatio || 1
    );
    this.core.alphaAt = makeAlphaAt(this.atlas);
    // 调试钩子（开发用）
    if (process.env.NODE_ENV !== 'production') {
      (window as unknown as Record<string, unknown>).__jigsawDebug = {
        game: this,
        atlas: this.atlas,
        subject: this.subject,
      };
    }

    // 场景图
    this.root.addChild(this.worldFrame);
    this.root.addChild(this.previewLayer);
    this.root.addChild(this.piecesLayer);
    this.root.addChild(this.fxLayer);
    this.piecesLayer.sortableChildren = true;
    app.stage.addChild(this.root);

    this.viewport = new Viewport(this.root);
    this.viewport.maxFitScale = Math.min(ZOOM_MAX, Math.max(1.5, this.atlas.bakeDpr));
    this.viewport.resize(app.screen.width, app.screen.height, this.core.W, this.core.H);
    this.viewport.fitWorld();

    this.buildWorldFrame();
    this.buildPreview(opts.showPreview);
    this.buildSprites();

    this.indicator = new SnapIndicator(this.fxLayer, this.tweens, {
      isPaused: () => this.paused,
      onSpawn: () => this.markDirty(),
    });

    // 核心事件
    this.core.events = {
      onProgress: (pct) => this.callbacks.onProgress?.(pct),
      onComplete: () => {
        sfx.complete();
        this.markDirty();
        this.callbacks.onComplete?.();
        this.callbacks.onDirty?.();
      },
      onSnap: (e: SnapEvent) => {
        sfx.snap(e.groupSize);
        this.markDirty();
        this.indicator?.show(e, this.viewport.scale);
        this.callbacks.onTrayChange?.();
      },
      onMove: () => {
        this.markDirty();
        this.callbacks.onMove?.(this.core.moves);
        this.callbacks.onDirty?.();
      },
    };

    // 输入
    this.input = new InputController(app.canvas, this);
    this.input.attach();

    // 渲染循环（脏标记驱动，静止时不空转）
    app.ticker.add(() => {
      if (!this.dirty && !this.tweens.active) return;
      this.tweens.update(app.ticker.deltaMS);
      this.syncSprites();
      this.dirty = this.tweens.active;
    });

    // WebGL 上下文丢失恢复
    this.contextLostHandler = (e: Event) => e.preventDefault();
    this.contextRestoredHandler = () => this.refreshTextures();
    app.canvas.addEventListener('webglcontextlost', this.contextLostHandler);
    app.canvas.addEventListener('webglcontextrestored', this.contextRestoredHandler);
  }

  /* ---------------- 场景构建 ---------------- */

  private buildWorldFrame() {
    const g = this.worldFrame;
    g.clear();
    g.roundRect(0, 0, this.core.W, this.core.H, 12)
      .fill({ color: 0x808080, alpha: 0.05 })
      .stroke({ color: 0x808080, alpha: 0.22, width: 1.5 });
  }

  private buildPreview(show: boolean) {
    this.previewLayer.removeChildren().forEach((c) => c.destroy());
    const tex = Texture.from(this.subject.canvas);
    const sprite = new Sprite(tex);
    sprite.alpha = 0.18;
    const border = new Graphics();
    this.previewSprite = sprite;
    this.previewBorder = border;
    this.updatePreviewLayout();
    this.previewLayer.addChild(sprite, border);
    this.previewLayer.visible = show;
  }

  private updatePreviewLayout() {
    if (!this.previewSprite || !this.previewBorder) return;
    const rect = this.core.previewRect;
    this.previewSprite.position.set(rect.x, rect.y);
    // 预览画布是高分辨率（×dpr），显示为逻辑尺寸
    this.previewSprite.width = rect.w;
    this.previewSprite.height = rect.h;
    this.previewBorder
      .clear()
      .rect(rect.x, rect.y, rect.w, rect.h)
      .stroke({ color: 0xffffff, alpha: 0.12, width: 1 });
  }

  private buildSprites() {
    for (const view of this.views.values()) view.sprite.destroy();
    this.views.clear();
    this.thumbCropCache.clear();
    this.piecesLayer.removeChildren();
    if (!this.atlas) return;

    const pageTextures = this.atlas.pages.map((p) => {
      const tex = Texture.from(p.canvas);
      // 高分辨率烘焙 + mipmap：显示尺寸小于烘焙尺寸时保持锐利
      tex.source.autoGenerateMipmaps = true;
      tex.source.scaleMode = 'linear';
      return tex;
    });
    for (const piece of this.core.pieces) {
      const ref = piece.atlasRef!;
      const tex = new Texture({
        source: pageTextures[ref.page].source,
        frame: new Rectangle(ref.frameX, ref.frameY, ref.frameW, ref.frameH),
      });
      const sprite = new Sprite(tex);
      sprite.width = piece.width;
      sprite.height = piece.height;
      sprite.anchor.set(
        (piece.core.x + piece.core.width / 2) / piece.width,
        (piece.core.y + piece.core.height / 2) / piece.height
      );
      this.piecesLayer.addChild(sprite);
      this.views.set(piece, { sprite, dx: 0, dy: 0, dr: 0 });
    }
    this.syncSprites();
  }

  private refreshTextures() {
    if (!this.atlas) return;
    for (const page of this.atlas.pages) {
      const tex = Texture.from(page.canvas);
      tex.source.update();
    }
    this.markDirty();
  }

  /* ---------------- 每帧同步 ---------------- */

  markDirty() {
    this.dirty = true;
  }

  private syncSprites() {
    const dragGroup = this.core.drag?.group ?? null;
    for (const [piece, view] of this.views) {
      const s = view.sprite;
      s.visible = this.core.isPieceVisible(piece);
      if (!s.visible) continue;
      s.position.set(piece.x + view.dx, piece.y + view.dy);
      s.rotation = ((piece.angle + view.dr) * Math.PI) / 180;
      if (s.zIndex !== piece.z) s.zIndex = piece.z;
      // 拖拽视觉反馈：轻微放大
      const held = dragGroup !== null && piece.group === dragGroup;
      const targetScale = held ? 1.03 : 1;
      const base = piece.width; // sprite.width 受 scale 影响，直接控制 scale
      const cur = s.width / base;
      if (Math.abs(cur - targetScale) > 0.001) {
        s.width = piece.width * targetScale;
        s.height = piece.height * targetScale;
      }
    }
  }

  /* ---------------- 对外操作 ---------------- */

  /** 拖放结束后由输入层调用：让位置突变以回弹动画呈现 */
  animateModelJump(before: Map<Piece, { x: number; y: number }>) {
    for (const [piece, pos] of before) {
      if (piece.x === pos.x && piece.y === pos.y) continue;
      const view = this.views.get(piece);
      if (!view) continue;
      this.tweens.kill(view);
      view.dx = pos.x - piece.x;
      view.dy = pos.y - piece.y;
      this.tweens.to(view as unknown as Record<string, number>, { dx: 0, dy: 0 }, SETTLE_MS, easeOutQuad);
    }
    this.markDirty();
  }

  /** 旋转组（含补间）。pivot 默认为持有/命中块 */
  rotateGroupAnimated(piece: Piece, dir: 1 | -1) {
    if (!this.core.rotationEnabled || this.core.complete) return;
    const group = piece.group!;
    const before = new Map(
      group.pieces.map((p) => [p, { x: p.x, y: p.y, angle: p.angle }])
    );
    this.core.rotateGroup(group, piece, dir);
    for (const [p, prev] of before) {
      const view = this.views.get(p);
      if (!view) continue;
      this.tweens.kill(view);
      view.dx = prev.x - p.x;
      view.dy = prev.y - p.y;
      // 旋转方向取最短路径（±90）
      view.dr = -dir * 90;
      this.tweens.to(
        view as unknown as Record<string, number>,
        { dx: 0, dy: 0, dr: 0 },
        ROTATE_MS,
        easeOutQuad
      );
    }
    this.markDirty();
  }

  scatter(partial: boolean) {
    const before = new Map(
      this.core.pieces.map((p) => [p, { x: p.x, y: p.y }])
    );
    this.core.scatter(partial);
    // 散布用较长的补间呈现
    for (const [piece, pos] of before) {
      if (piece.x === pos.x && piece.y === pos.y) continue;
      const view = this.views.get(piece);
      if (!view) continue;
      this.tweens.kill(view);
      view.dx = pos.x - piece.x;
      view.dy = pos.y - piece.y;
      this.tweens.to(
        view as unknown as Record<string, number>,
        { dx: 0, dy: 0 },
        420,
        easeOutQuad
      );
    }
    this.markDirty();
    this.callbacks.onProgress?.(this.core.percent());
    this.callbacks.onDirty?.();
  }

  setPreview(show: boolean) {
    this.previewLayer.visible = show;
    this.markDirty();
  }

  setEdgesOnly(enabled: boolean) {
    this.core.edgesOnly = enabled;
    this.markDirty();
  }

  tidyUnsolved(opts?: { edgesOnly?: boolean; sortByColor?: boolean }) {
    const before = new Map(
      this.core.pieces.map((p) => [p, { x: p.x, y: p.y }])
    );
    if (!this.core.tidyUnsolved(opts)) return;
    for (const [piece, pos] of before) {
      if (piece.x === pos.x && piece.y === pos.y) continue;
      const view = this.views.get(piece);
      if (!view) continue;
      this.tweens.kill(view);
      view.dx = pos.x - piece.x;
      view.dy = pos.y - piece.y;
      this.tweens.to(
        view as unknown as Record<string, number>,
        { dx: 0, dy: 0 },
        380,
        easeOutQuad
      );
    }
    this.markDirty();
    this.callbacks.onDirty?.();
  }

  setTrayMode(enabled: boolean) {
    if (enabled) {
      for (const p of this.core.pieces) {
        if (!p.group || p.group.pieces.length === 1) {
          p.inTray = true;
        }
      }
    } else {
      for (const p of this.core.pieces) {
        p.inTray = false;
      }
      this.core.rebalanceZOrder();
    }
    this.markDirty();
    this.callbacks.onTrayChange?.();
  }

  returnPieceToTray(piece: Piece) {
    if (piece.group && piece.group.pieces.length > 1) return;
    piece.inTray = true;
    this.markDirty();
    this.callbacks.onTrayChange?.();
  }

  takePieceFromTray(pieceId: number, clientX?: number, clientY?: number): boolean {
    const piece = this.core.pieces.find(
      (p) => p.id === pieceId && p.inTray && (!p.group || p.group.pieces.length === 1)
    );
    if (!piece) return false;
    piece.inTray = false;
    if (!piece.group) this.core.rebalanceZOrder();

    if (clientX !== undefined && clientY !== undefined && this.app) {
      const rect = this.app.canvas.getBoundingClientRect();
      const w = this.viewport.toWorld(clientX - rect.left, clientY - rect.top);
      piece.x = w.x;
      piece.y = w.y;
      if (piece.group) this.core.keepInBounds(piece.group);
      piece.hasMoved = true;
      this.core.moves++;
      if (piece.group) {
        const settled = this.core.snapGroup(piece.group);
        this.core.rebalanceZOrder(settled);
      }
    } else if (this.app) {
      const center = this.viewport.toWorld(
        this.app.screen.width / 2,
        this.app.screen.height / 2
      );
      piece.x = center.x + (Math.random() - 0.5) * 56;
      piece.y = center.y + (Math.random() - 0.5) * 56;
      if (piece.group) {
        this.core.keepInBounds(piece.group);
        this.core.rebalanceZOrder(piece.group);
      }
      piece.hasMoved = true;
    }

    sfx.pick();
    this.markDirty();
    this.callbacks.onMove?.(this.core.moves);
    this.callbacks.onProgress?.(this.core.percent());
    this.callbacks.onDirty?.();
    this.callbacks.onTrayChange?.();
    return true;
  }

  getTrayItems(): TrayPieceItem[] {
    return this.core.pieces
      .filter((p) => p.inTray && (!p.group || p.group.pieces.length === 1))
      .map((p) => ({
        id: p.id,
        isEdge: p.isEdge,
        colorSort: p.colorSort ?? 0,
        angle: p.angle,
      }));
  }

  private getPieceThumbCrop(
    pieceId: number,
    page: AtlasResult['pages'][number],
    ref: NonNullable<Piece['atlasRef']>
  ): { sx: number; sy: number; sw: number; sh: number } {
    const cached = this.thumbCropCache.get(pieceId);
    if (cached) return cached;

    const fallback = {
      sx: ref.frameX,
      sy: ref.frameY,
      sw: ref.frameW,
      sh: ref.frameH,
    };
    const pageW = page.canvas.width;
    const pageH = page.canvas.height;
    if (pageW <= 0 || pageH <= 0 || page.alpha.length !== pageW * pageH) {
      this.thumbCropCache.set(pieceId, fallback);
      return fallback;
    }

    const x0 = Math.max(0, ref.frameX);
    const y0 = Math.max(0, ref.frameY);
    const x1 = Math.min(pageW - 1, ref.frameX + ref.frameW - 1);
    const y1 = Math.min(pageH - 1, ref.frameY + ref.frameH - 1);
    if (x0 > x1 || y0 > y1) {
      this.thumbCropCache.set(pieceId, fallback);
      return fallback;
    }

    let minX = x1 + 1;
    let minY = y1 + 1;
    let maxX = x0 - 1;
    let maxY = y0 - 1;
    for (let y = y0; y <= y1; y++) {
      const rowOffset = y * pageW;
      for (let x = x0; x <= x1; x++) {
        if (page.alpha[rowOffset + x] > 8) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (minX > maxX || minY > maxY) {
      this.thumbCropCache.set(pieceId, fallback);
      return fallback;
    }

    const sx = Math.max(x0, minX - 1);
    const sy = Math.max(y0, minY - 1);
    const ex = Math.min(x1, maxX + 1);
    const ey = Math.min(y1, maxY + 1);
    const crop = { sx, sy, sw: ex - sx + 1, sh: ey - sy + 1 };
    this.thumbCropCache.set(pieceId, crop);
    return crop;
  }

  drawPieceThumbnail(pieceId: number, canvas: HTMLCanvasElement): boolean {
    if (!this.atlas) return false;
    const piece = this.core.pieces.find((p) => p.id === pieceId);
    const ref = piece?.atlasRef;
    if (!piece || !ref) return false;
    const page = this.atlas.pages[ref.page];
    if (!page) return false;

    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    const cw = canvas.width;
    const ch = canvas.height;
    ctx.clearRect(0, 0, cw, ch);

    const crop = this.getPieceThumbCrop(pieceId, page, ref);
    const pad = 3;
    const availW = Math.max(1, cw - pad * 2);
    const availH = Math.max(1, ch - pad * 2);
    const rotated = piece.angle === 90 || piece.angle === 270;
    const drawW = rotated ? crop.sh : crop.sw;
    const drawH = rotated ? crop.sw : crop.sh;
    const scale = Math.min(availW / drawW, availH / drawH);

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(cw / 2, ch / 2);
    ctx.rotate((piece.angle * Math.PI) / 180);
    ctx.drawImage(
      page.canvas,
      crop.sx,
      crop.sy,
      crop.sw,
      crop.sh,
      (-crop.sw * scale) / 2,
      (-crop.sh * scale) / 2,
      crop.sw * scale,
      crop.sh * scale
    );
    ctx.restore();
    return true;
  }

  rotateSelected(dir: 1 | -1 = 1) {
    if (!this.core.rotationEnabled || this.core.complete) return;
    let target = this.core.drag?.piece ?? null;
    if (!target) {
      let bestZ = -Infinity;
      for (const p of this.core.pieces) {
        if (!this.core.isPieceVisible(p)) continue;
        if (p.z > bestZ) {
          bestZ = p.z;
          target = p;
        }
      }
    }
    if (target) this.rotateGroupAnimated(target, dir);
  }

  zoomBy(factor: number) {
    if (!this.app) return;
    this.viewport.zoomAt(this.app.screen.width / 2, this.app.screen.height / 2, factor);
    this.markDirty();
  }

  fitWorld() {
    if (!this.viewport) return;
    this.viewport.fitWorld();
    this.markDirty();
  }

  setPaused(paused: boolean) {
    this.paused = paused;
    if (!this.app) return;
    if (paused) this.app.ticker.stop();
    else this.app.ticker.start();
  }

  getSave(elapsed: number): SaveGameV6 {
    return serialize(this.core, elapsed);
  }

  /** 收集调试信息：图片/画布尺寸、块位置、实体重叠检测 */
  getDebugInfo(): PuzzleDebugInfo {
    const core = this.core;
    const src = this.subject.source;
    const natW =
      src instanceof HTMLImageElement
        ? src.naturalWidth
        : src instanceof ImageBitmap
          ? src.width
          : this.subject.width;
    const natH =
      src instanceof HTMLImageElement
        ? src.naturalHeight
        : src instanceof ImageBitmap
          ? src.height
          : this.subject.height;

    const pieces: DebugPieceInfo[] = core.pieces.map((p) => {
      const b = pieceBounds(p);
      return {
        id: p.id,
        row: p.row,
        col: p.col,
        x: Math.round(p.x * 100) / 100,
        y: Math.round(p.y * 100) / 100,
        angle: p.angle,
        width: p.width,
        height: p.height,
        bounds: {
          x: Math.round(b.x),
          y: Math.round(b.y),
          w: Math.round(b.w),
          h: Math.round(b.h),
        },
        group: p.group?.id ?? p.id,
        groupSize: p.group?.pieces.length ?? 1,
        hasMoved: p.hasMoved,
      };
    });

    // 实体（不透明）重叠：外接框每边收缩 MARGIN 后仍相交
    const overlaps: DebugOverlapPair[] = [];
    const bs = core.pieces.map((p) => pieceBounds(p));
    for (let i = 0; i < core.pieces.length; i++) {
      const a = bs[i];
      for (let j = i + 1; j < core.pieces.length; j++) {
        const c = bs[j];
        const ox =
          Math.min(a.x + a.w - MARGIN, c.x + c.w - MARGIN) -
          Math.max(a.x + MARGIN, c.x + MARGIN);
        const oy =
          Math.min(a.y + a.h - MARGIN, c.y + c.h - MARGIN) -
          Math.max(a.y + MARGIN, c.y + MARGIN);
        if (ox > 0.5 && oy > 0.5) {
          overlaps.push({
            a: core.pieces[i].id,
            b: core.pieces[j].id,
            depthX: Math.round(ox),
            depthY: Math.round(oy),
          });
        }
      }
    }

    return {
      image: {
        naturalWidth: natW,
        naturalHeight: natH,
        subjectWidth: this.subject.width,
        subjectHeight: this.subject.height,
        subjectCanvasWidth: this.subject.canvas.width,
        subjectCanvasHeight: this.subject.canvas.height,
      },
      board: {
        worldWidth: core.W,
        worldHeight: core.H,
        screenWidth: this.app ? Math.round(this.app.screen.width) : 0,
        screenHeight: this.app ? Math.round(this.app.screen.height) : 0,
        viewScale: Math.round(this.viewport.scale * 1000) / 1000,
        devicePixelRatio:
          typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
      },
      atlas: {
        pages: this.atlas?.pages.length ?? 0,
        bakeDpr: this.atlas?.bakeDpr ?? 1,
      },
      pieceCount: core.pieces.length,
      choice: core.choice,
      pieces,
      overlaps,
      overlapCount: overlaps.length,
      complete: core.complete,
      moves: core.moves,
      percent: core.percent(),
    };
  }

  resize(opts?: { forceFit?: boolean }) {
    if (!this.app || !this.viewport) return;
    const prevW = this.app.screen.width;
    const prevH = this.app.screen.height;
    const wasFitted = this.viewport.isAtFit();

    this.app.resize();
    const screenW = this.app.screen.width;
    const screenH = this.app.screen.height;
    if (screenW < 64 || screenH < 64) return;
    if (!opts?.forceFit && screenW === prevW && screenH === prevH) return;

    const minWorld = this.core.getMinWorldSize();
    const refScale = Math.min(
      this.viewport.maxFitScale,
      Math.max(ZOOM_MIN, Math.min(screenW / minWorld.W, screenH / minWorld.H))
    );
    const desiredW = Math.ceil(screenW / refScale);
    const desiredH = Math.ceil(screenH / refScale);
    const { dx, dy, changed } = this.core.resizeWorld(desiredW, desiredH);
    if (changed) {
      this.buildWorldFrame();
      this.updatePreviewLayout();
    }

    this.viewport.resize(screenW, screenH, this.core.W, this.core.H);
    if (opts?.forceFit || wasFitted) {
      this.viewport.fitWorld();
    } else if (changed) {
      this.viewport.shiftWorld(dx, dy);
    }
    this.markDirty();
  }

  destroy() {
    this.destroyed = true;
    this.previewSprite = null;
    this.previewBorder = null;
    this.input?.destroy();
    this.indicator?.destroy();
    this.tweens.clear();
    if (this.app) {
      if (this.contextLostHandler)
        this.app.canvas.removeEventListener('webglcontextlost', this.contextLostHandler);
      if (this.contextRestoredHandler)
        this.app.canvas.removeEventListener('webglcontextrestored', this.contextRestoredHandler);
      this.app.destroy(true, { children: true, texture: true });
      this.app = null;
    }
    if (this.atlas) {
      for (const page of this.atlas.pages) {
        page.canvas.width = 0;
        page.canvas.height = 0;
        page.alpha = new Uint8Array(0);
      }
      this.atlas = null;
    }
    this.views.clear();
    this.thumbCropCache.clear();
  }
}

/** 工厂：创建并初始化游戏实例 */
export async function createPuzzleGame(
  opts: CreateGameOptions
): Promise<PuzzleGame> {
  const game = new PuzzleGame();
  await game.init(opts);
  return game;
}

export type { PieceChoice, SaveGameV6 };
