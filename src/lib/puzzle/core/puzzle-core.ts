/**
 * PuzzleCore —— 拼图主控（框架无关，无渲染依赖）
 * 移植自 jigsaw-engine.ts 的 Puzzle 类，减去 render/paintPiece/hitPiece；
 * 命中测试通过可插拔 alphaAt 钩子由渲染层提供。
 * 新增：FSM 状态、rotateGroup、事件发射、jigex 式散布集成。
 */
import { BOUNDS_PAD, DRAG_THRESHOLD, SNAP_FACTOR, SNAP_MIN } from './constants';
import { Utils } from './utils';
import { Group, groupBounds, pieceBounds } from './group';
import { buildPieces } from './knife';
import { ensureScatterCapacity, scatter } from './scatter';
import type { SubjectData } from './subject';
import type { Piece, PieceChoice, PuzzleEvents, SnapEvent } from './types';
import { PieceState } from './types';

/** 渲染层提供：世界坐标点在某块位图内的 alpha 是否超过命中阈值 */
export type AlphaAtFn = (piece: Piece, worldX: number, worldY: number) => boolean;

export class PuzzleCore {
  /** 世界尺寸（可能大于屏幕，配合视口缩放） */
  W = 0;
  H = 0;
  initialW = 0;
  initialH = 0;
  pieces: Piece[] = [];
  choice: PieceChoice | null = null;
  subject: SubjectData | null = null;
  seed = 0;
  zCounter = 0;
  moves = 0;
  complete = false;
  rotationEnabled = false;
  edgesOnly = false;
  snapDistance = SNAP_MIN;
  events: PuzzleEvents = {};
  alphaAt: AlphaAtFn | null = null;
  private zOrderDirty = true;
  private zSorted: Piece[] = [];
  private groupTouchSeq = 0;
  private groupTouchMap = new WeakMap<Group, number>();

  drag: {
    piece: Piece;
    group: Group;
    offsetX: number;
    offsetY: number;
    startX: number;
    startY: number;
    moved: boolean;
  } | null = null;

  /** 参考图（成品区）在世界中的矩形（居中） */
  get previewRect() {
    const sw = this.subject?.width ?? 0;
    const sh = this.subject?.height ?? 0;
    return {
      x: this.W / 2 - sw / 2,
      y: this.H / 2 - sh / 2,
      w: sw,
      h: sh,
    };
  }

  /** 初始化：切图 + 计算世界尺寸 + 散开 */
  init(
    subject: SubjectData,
    choice: PieceChoice,
    seed: number,
    boardW: number,
    boardH: number,
    rotationEnabled = false
  ) {
    this.subject = subject;
    this.choice = choice;
    this.seed = seed;
    this.rotationEnabled = rotationEnabled;
    this.pieces = buildPieces(subject, choice, seed);
    this.snapDistance = Math.max(SNAP_MIN, Math.round(choice.size * SNAP_FACTOR));
    const world = ensureScatterCapacity(
      boardW,
      boardH,
      subject.width,
      subject.height,
      this.pieces
    );
    this.W = world.W;
    this.H = world.H;
    this.initialW = world.W;
    this.initialH = world.H;
    this.complete = false;
    this.moves = 0;
    this.zCounter = 0;
    this.scatter(false);
    this.invalidateZOrder();
  }

  /** 计算保证参考图、所有拼块与初始容量的最小对称世界尺寸 */
  getMinWorldSize(): { W: number; H: number } {
    const cx = this.W / 2;
    const cy = this.H / 2;
    let maxHalfW = (this.subject?.width ?? 0) / 2;
    let maxHalfH = (this.subject?.height ?? 0) / 2;

    for (const p of this.pieces) {
      const b = pieceBounds(p);
      maxHalfW = Math.max(maxHalfW, cx - b.x, b.x + b.w - cx);
      maxHalfH = Math.max(maxHalfH, cy - b.y, b.y + b.h - cy);
    }

    return {
      W: Math.max(this.initialW, Math.ceil(maxHalfW * 2)),
      H: Math.max(this.initialH, Math.ceil(maxHalfH * 2)),
    };
  }

  /**
   * 居中调整世界尺寸，同步平移所有拼块以保持与居中参考底图的相对位置不变。
   */
  resizeWorld(
    targetW: number,
    targetH: number
  ): { dx: number; dy: number; changed: boolean } {
    const min = this.getMinWorldSize();
    const nextW = Math.max(min.W, Math.round(targetW));
    const nextH = Math.max(min.H, Math.round(targetH));
    if (nextW === this.W && nextH === this.H) {
      return { dx: 0, dy: 0, changed: false };
    }

    const dx = (nextW - this.W) / 2;
    const dy = (nextH - this.H) / 2;
    this.W = nextW;
    this.H = nextH;

    for (const p of this.pieces) {
      p.x += dx;
      p.y += dy;
    }
    if (this.drag) {
      this.drag.startX += dx;
      this.drag.startY += dy;
    }

    return { dx, dy, changed: true };
  }

  invalidateZOrder() {
    this.zOrderDirty = true;
  }

  isPieceVisible(p: Piece): boolean {
    if (p.inTray && (!p.group || p.group.pieces.length === 1)) return false;
    if (!this.edgesOnly) return true;
    if (p.group) return p.group.pieces.some((m) => m.isEdge);
    return p.isEdge;
  }

  /**
   * 散布。partial = true 时只散布未动的单块（不打乱玩家进度）。
   * 旋转模式下给被散布的块赋随机量化角度。
   */
  scatter(partial: boolean) {
    let toScatter: Piece[];
    let fixed: Piece[];
    if (partial) {
      toScatter = this.pieces.filter(
        (p) => !p.inTray && !p.hasMoved && (!p.group || p.group.pieces.length === 1)
      );
      fixed = this.pieces.filter((p) => !p.inTray && toScatter.indexOf(p) === -1);
    } else {
      toScatter = this.pieces;
      fixed = [];
      for (const p of this.pieces) {
        p.group = null;
        p.inTray = false;
      }
    }
    for (const p of toScatter) {
      if (!p.group || p.group.pieces.length !== 1) p.group = new Group([p]);
      p.angle = this.rotationEnabled ? 90 * Math.floor(Math.random() * 4) : 0;
      p.hasMoved = false;
      p.state = PieceState.FREE;
      p.z = ++this.zCounter;
    }
    scatter({
      pieces: toScatter,
      fixed,
      W: this.W,
      H: this.H,
      subjectW: this.subject!.width,
      subjectH: this.subject!.height,
    });
    this.rebalanceZOrder();
  }

  /**
   * 整理/排序未拼合的单块（含已拖拽过的散块），避开已拼合拼组并按色系排列。
   */
  tidyUnsolved(opts: { edgesOnly?: boolean; sortByColor?: boolean } = {}): boolean {
    const toTidy = this.pieces.filter(
      (p) =>
        !p.inTray &&
        (!p.group || p.group.pieces.length === 1) &&
        (!opts.edgesOnly || p.isEdge)
    );
    if (toTidy.length === 0) return false;

    const tidySet = new Set(toTidy);
    const fixed = this.pieces.filter((p) => !p.inTray && !tidySet.has(p));

    if (opts.sortByColor) {
      toTidy.sort((a, b) => (a.colorSort ?? 0) - (b.colorSort ?? 0));
    }

    for (const p of toTidy) {
      if (!p.group || p.group.pieces.length !== 1) p.group = new Group([p]);
      p.state = PieceState.FREE;
    }

    scatter({
      pieces: toTidy,
      fixed,
      W: this.W,
      H: this.H,
      subjectW: this.subject!.width,
      subjectH: this.subject!.height,
      preserveOrder: Boolean(opts.sortByColor),
    });
    this.rebalanceZOrder();
    return true;
  }

  /* ---------------- 拾取与拖拽 ---------------- */

  pick(worldX: number, worldY: number): Piece | null {
    if (!this.alphaAt) return null;
    if (this.zOrderDirty) {
      this.zSorted = this.pieces.slice().sort((a, b) => b.z - a.z);
      this.zOrderDirty = false;
    }
    for (const p of this.zSorted) {
      if (!this.isPieceVisible(p)) continue;
      const b = pieceBounds(p);
      if (
        worldX < b.x ||
        worldX > b.x + b.w ||
        worldY < b.y ||
        worldY > b.y + b.h
      )
        continue;
      if (this.alphaAt(p, worldX, worldY)) return p;
    }
    return null;
  }

  pointerDown(worldX: number, worldY: number): Piece | null {
    if (this.complete) return null;
    const piece = this.pick(worldX, worldY);
    if (!piece) return null;
    this.raiseGroup(piece.group!);
    piece.state = PieceState.HOLDING;
    this.drag = {
      piece,
      group: piece.group!,
      offsetX: worldX - piece.x,
      offsetY: worldY - piece.y,
      startX: worldX,
      startY: worldY,
      moved: false,
    };
    return piece;
  }

  pointerMove(worldX: number, worldY: number): boolean {
    if (!this.drag) return false;
    const d = this.drag;
    const tx = worldX - d.offsetX,
      ty = worldY - d.offsetY;
    const dx = tx - d.piece.x,
      dy = ty - d.piece.y;
    if (dx || dy) this.translateGroup(d.group, dx, dy);
    if (
      !d.moved &&
      Utils.hypot(worldX - d.startX, worldY - d.startY) > DRAG_THRESHOLD
    ) {
      d.moved = true;
      d.piece.state = PieceState.DRAGGING;
    }
    return true;
  }

  /** 抬起：返回本次是否发生了有效移动（供步数/音效判断） */
  pointerUp(): boolean {
    if (!this.drag) return false;
    const d = this.drag;
    this.drag = null;
    d.piece.state = PieceState.FREE;
    if (d.moved) {
      this.moves++;
      for (const p of d.group.pieces) p.hasMoved = true;
      const settled = this.snapGroup(d.group);
      this.rebalanceZOrder(settled);
      this.events.onMove?.();
      this.events.onProgress?.(this.percent());
      return true;
    }
    this.rebalanceZOrder(d.group);
    return false;
  }

  /* ---------------- 分组操作 ---------------- */

  raiseGroup(group: Group) {
    this.groupTouchMap.set(group, ++this.groupTouchSeq);
    let z = 1_000_000_000 + ++this.zCounter * 10;
    for (const p of group.pieces) p.z = z++;
    this.invalidateZOrder();
  }

  /**
   * 防遮挡分层：大拼组自动沉底，小拼组与单块永远浮在上方；同尺寸按最近操作先后排序。
   */
  rebalanceZOrder(priorityGroup?: Group) {
    if (priorityGroup) {
      this.groupTouchMap.set(priorityGroup, ++this.groupTouchSeq);
    }
    const groups = this.uniqueGroups();
    groups.sort((a, b) => {
      const sizeDiff = b.pieces.length - a.pieces.length;
      if (sizeDiff !== 0) return sizeDiff;
      return (this.groupTouchMap.get(a) ?? 0) - (this.groupTouchMap.get(b) ?? 0);
    });
    let z = 10;
    for (const g of groups) {
      for (const p of g.pieces) p.z = z++;
    }
    this.invalidateZOrder();
  }

  translateGroup(group: Group, dx: number, dy: number, clamp = true) {
    for (const p of group.pieces) {
      p.x += dx;
      p.y += dy;
    }
    if (clamp) this.keepInBounds(group);
  }

  keepInBounds(group: Group) {
    const b = groupBounds(group.pieces);
    let dx = 0,
      dy = 0;
    if (b.x < BOUNDS_PAD) dx = BOUNDS_PAD - b.x;
    if (b.x + b.w > this.W - BOUNDS_PAD) dx = this.W - BOUNDS_PAD - (b.x + b.w);
    if (b.y < BOUNDS_PAD) dy = BOUNDS_PAD - b.y;
    if (b.y + b.h > this.H - BOUNDS_PAD) dy = this.H - BOUNDS_PAD - (b.y + b.h);
    if (dx || dy)
      for (const p of group.pieces) {
        p.x += dx;
        p.y += dy;
      }
  }

  /**
   * 组绕 pivot 块旋转 ±90°（量化）。模型即时更新，渲染层负责补间。
   */
  rotateGroup(group: Group, pivot: Piece, dir: 1 | -1) {
    if (!this.rotationEnabled || this.complete) return;
    const deg = dir * 90;
    for (const p of group.pieces) {
      const rel = Utils.rotate(p.x - pivot.x, p.y - pivot.y, deg);
      p.x = pivot.x + rel.x;
      p.y = pivot.y + rel.y;
      p.angle = (((p.angle + deg) % 360) + 360) % 360;
      p.hasMoved = true;
    }
    this.keepInBounds(group);
    // 拖拽中旋转后指针偏移需重算（pivot 位置不变，其余块位置变了）
    this.events.onMove?.();
  }

  /* ---------------- 吸附与合并 ---------------- */

  findSnap(group: Group) {
    let best: {
      piece: Piece;
      other: Piece;
      dx: number;
      dy: number;
      err: number;
    } | null = null;
    for (const piece of group.pieces) {
      if (!this.isPieceVisible(piece)) continue;
      for (const other of piece.neighbors) {
        if (!other || other.group === group || !this.isPieceVisible(other)) continue;
        if (piece.angle !== other.angle) continue;
        const expected = Utils.rotate(
          piece.refX - other.refX,
          piece.refY - other.refY,
          piece.angle
        );
        const dx = expected.x - (piece.x - other.x);
        const dy = expected.y - (piece.y - other.y);
        const err = Utils.hypot(dx, dy);
        if (err <= this.snapDistance && (!best || err < best.err)) {
          best = { piece, other, dx, dy, err };
        }
      }
    }
    return best;
  }

  snapGroup(group: Group): Group {
    let active = group;
    let joins = 0;
    let firstSnap: SnapEvent | null = null;
    while (true) {
      const snap = this.findSnap(active);
      if (!snap) break;
      this.translateGroup(active, snap.dx, snap.dy, false);
      if (!firstSnap) {
        firstSnap = {
          piece: snap.piece,
          other: snap.other,
          jointX: (snap.piece.x + snap.other.x) / 2,
          jointY: (snap.piece.y + snap.other.y) / 2,
          horizontal: snap.piece.row === snap.other.row, // 左右相邻 = 竖直接缝
        };
      }
      const og = snap.other.group!;
      if (active.pieces.length >= og.pieces.length) active.absorb(og);
      else {
        og.absorb(active);
        active = og;
      }
      this.raiseGroup(active);
      for (const p of active.pieces) p.hasMoved = true;
      joins++;
    }
    if (joins) {
      if (firstSnap) {
        firstSnap.groupSize = active.pieces.length;
        firstSnap.joins = joins;
        this.events.onSnap?.(firstSnap);
      }
      this.events.onProgress?.(this.percent());
    }
    if (!this.complete && active.pieces.length === this.pieces.length) {
      this.complete = true;
      this.events.onComplete?.();
    }
    return active;
  }

  percent() {
    if (this.complete) return 100;
    if (this.pieces.length <= 1) return 0;
    const groups = new Set<Group>();
    let standalone = 0;
    for (const p of this.pieces) {
      if (p.group) groups.add(p.group);
      else standalone++;
    }
    const groupCount = groups.size + standalone;
    const merged = this.pieces.length - groupCount;
    return Math.min(99, Math.max(0, Math.round((merged / (this.pieces.length - 1)) * 99)));
  }

  uniqueGroups(): Group[] {
    const set = new Set<Group>();
    for (const p of this.pieces) if (p.group) set.add(p.group);
    return [...set];
  }
}
