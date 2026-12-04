/**
 * SnapIndicator —— 0ms 即时吸附爽感反馈
 * 吸附发生瞬间在接缝处：
 * 1. 暖金色光环扩散闪光
 * 2. 6 颗微光粒子放射消散
 * 3. 双侧聚拢箭头即时提示接缝方向
 */
import { Container, Graphics } from 'pixi.js';
import { TweenRunner, easeOutQuad } from './tween';
import type { SnapEvent } from '@/lib/puzzle/core/types';

const RING_MS = 320;
const SPARK_MS = 340;
const ARROW_MS = 320;
const MOVE_DIST = 12;
const OFFSET = 18;
const ARROW_SIZE = 11;

export class SnapIndicator {
  private layer: Container;
  private tweens: TweenRunner;
  private destroyed = false;
  private isPaused?: () => boolean;
  private onSpawn?: () => void;

  constructor(
    layer: Container,
    tweens: TweenRunner,
    opts?: { isPaused?: () => boolean; onSpawn?: () => void }
  ) {
    this.layer = layer;
    this.tweens = tweens;
    this.isPaused = opts?.isPaused;
    this.onSpawn = opts?.onSpawn;
  }

  /** 0ms 即时在世界坐标接缝处播放暖金闪光、微粒子与箭头 */
  show(e: SnapEvent, scale = 1) {
    if (this.destroyed || this.isPaused?.()) return;
    this.spawn(e, scale);
    this.onSpawn?.();
  }

  private spawn(e: SnapEvent, scale: number) {
    const s = Math.max(0.6, Math.min(2, 1 / scale));

    // 1. 暖金色光环脉冲
    const ring = new Graphics();
    ring
      .circle(0, 0, 14 * s)
      .fill({ color: 0xffefc2, alpha: 0.28 })
      .stroke({ color: 0xf4c451, width: 2.4 * s, alpha: 0.95 });
    ring.position.set(e.jointX, e.jointY);
    ring.scale.set(0.45);
    this.layer.addChild(ring);

    const ringScale = ring.scale as unknown as Record<string, number>;
    const ringObj = ring as unknown as Record<string, number>;
    this.tweens.to(ringScale, { x: 1.8, y: 1.8 }, RING_MS, easeOutQuad);
    this.tweens.to(ringObj, { alpha: 0 }, RING_MS, easeOutQuad, () => {
      if (!ring.destroyed) ring.destroy();
    });

    // 2. 6 颗微光粒子向四周轻微爆散
    const sparkCount = 6;
    for (let i = 0; i < sparkCount; i++) {
      const angle = (Math.PI * 2 * i) / sparkCount + (e.horizontal ? 0.25 : 0);
      const dist = (18 + (i % 2) * 8) * s;
      const spark = new Graphics();
      spark.circle(0, 0, 2.6 * s).fill({ color: i % 2 === 0 ? 0xf7d26a : 0xfff8e1, alpha: 0.95 });
      spark.position.set(e.jointX, e.jointY);
      this.layer.addChild(spark);
      const sparkObj = spark as unknown as Record<string, number>;
      this.tweens.to(
        sparkObj,
        {
          x: e.jointX + Math.cos(angle) * dist,
          y: e.jointY + Math.sin(angle) * dist,
          alpha: 0,
        },
        SPARK_MS,
        easeOutQuad,
        () => {
          if (!spark.destroyed) spark.destroy();
        }
      );
    }

    // 3. 接缝双侧箭头即时聚拢
    const mkArrow = (dir: 1 | -1) => {
      const g = new Graphics();
      const a = ARROW_SIZE * s;
      g.moveTo(a / 2, 0)
        .lineTo(-a / 2, -a * 0.6)
        .lineTo(-a / 2, a * 0.6)
        .closePath()
        .fill({ color: 0xffffff, alpha: 0.95 })
        .stroke({ color: 0x10202f, width: 1.4 * s, alpha: 0.85 });
      if (e.horizontal) {
        g.position.set(e.jointX - dir * OFFSET * s, e.jointY);
        g.rotation = dir === 1 ? 0 : Math.PI;
      } else {
        g.position.set(e.jointX, e.jointY - dir * OFFSET * s);
        g.rotation = dir === 1 ? Math.PI / 2 : -Math.PI / 2;
      }
      this.layer.addChild(g);
      const target: Record<string, number> = e.horizontal
        ? { x: g.x + dir * MOVE_DIST * s, alpha: 0 }
        : { y: g.y + dir * MOVE_DIST * s, alpha: 0 };
      const obj = g as unknown as Record<string, number>;
      this.tweens.to(obj, target, ARROW_MS, easeOutQuad, () => {
        if (!g.destroyed) g.destroy();
      });
    };
    mkArrow(1);
    mkArrow(-1);
  }

  destroy() {
    this.destroyed = true;
  }
}
