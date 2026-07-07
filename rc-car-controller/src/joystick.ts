/**
 * joystick.ts — Canvas-based virtual joystick.
 *
 * Provides proportional speed + 8-way direction control.
 * The thumb snaps back to centre on release with a spring animation.
 */

/* ---- Direction enum (matches ESP32 firmware) ---- */
export const Direction = {
  STOP:       0,
  FORWARD:    1,
  BACKWARD:   2,
  LEFT:       3,
  RIGHT:      4,
  FWD_LEFT:   5,
  FWD_RIGHT:  6,
  BACK_LEFT:  7,
  BACK_RIGHT: 8,
} as const;

export type DirectionValue = (typeof Direction)[keyof typeof Direction];

const DIRECTION_LABELS: Record<number, string> = {
  [Direction.STOP]:       '—',
  [Direction.FORWARD]:    '↑  Forward',
  [Direction.BACKWARD]:   '↓  Backward',
  [Direction.LEFT]:       '←  Left',
  [Direction.RIGHT]:      '→  Right',
  [Direction.FWD_LEFT]:   '↖  Fwd-Left',
  [Direction.FWD_RIGHT]:  '↗  Fwd-Right',
  [Direction.BACK_LEFT]:  '↙  Back-Left',
  [Direction.BACK_RIGHT]: '↘  Back-Right',
};

export function directionLabel(dir: number): string {
  return DIRECTION_LABELS[dir] ?? '—';
}

/* ---- State emitted on every change ---- */
export interface JoystickState {
  direction: DirectionValue;
  speed: number;          // 0–255
  speedPercent: number;   // 0–100
  angle: number;          // radians
  distance: number;       // 0–1
  active: boolean;        // is the user touching?
}

export type JoystickListener = (state: JoystickState) => void;

/* ---- Colour palette ---- */
const CYAN        = 'rgba(0, 212, 255, ';
const PURPLE      = 'rgba(124, 92, 252, ';
const RING_IDLE   = `${CYAN}0.14)`;
const RING_ACTIVE = `${CYAN}0.32)`;
const GUIDE_CLR   = `${CYAN}0.06)`;
const TRAIL_CLR   = `${CYAN}0.18)`;
const LABEL_CLR   = `${CYAN}0.22)`;

/* ---- Config ---- */
const DEAD_ZONE     = 0.12;   // fraction of radius
const SPRING_FACTOR = 0.18;   // snap-back speed
const THUMB_RATIO   = 0.19;   // thumb radius / base radius

/* ======================================================== */

export class VirtualJoystick {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;

  // Layout (in CSS pixels; canvas backing is DPR-scaled)
  private size = 0;
  private cx = 0;
  private cy = 0;
  private radius = 0;
  private thumbR = 0;

  // State
  private thumbX = 0;
  private thumbY = 0;
  private dragging = false;
  private pointerId: number | null = null;
  private animId = 0;
  private listener: JoystickListener | null = null;

  constructor(container: HTMLElement) {
    this.canvas = document.getElementById('joystick') as HTMLCanvasElement;
    this.ctx = this.canvas.getContext('2d')!;

    this.measure(container);
    this.resetThumb();
    this.setupEvents();
    this.render();

    // Re-measure on resize
    window.addEventListener('resize', () => {
      this.measure(container);
      this.resetThumb();
      this.render();
    });
  }

  /* ---- Public ---- */

  set onStateChange(fn: JoystickListener) {
    this.listener = fn;
  }

  /** Force the joystick to the centre / stopped state. */
  resetThumb(): void {
    this.thumbX = this.cx;
    this.thumbY = this.cy;
  }

  /* ---- Sizing ---- */

  private measure(container: HTMLElement): void {
    const rect = container.getBoundingClientRect();
    const s = Math.min(rect.width, rect.height, 360);
    this.size = s;
    this.cx = s / 2;
    this.cy = s / 2;
    this.radius = s / 2 - 16;   // small padding
    this.thumbR = this.radius * THUMB_RATIO;

    const dpr = window.devicePixelRatio || 1;
    this.canvas.width  = s * dpr;
    this.canvas.height = s * dpr;
    this.canvas.style.width  = `${s}px`;
    this.canvas.style.height = `${s}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /* ---- Events ---- */

  private setupEvents(): void {
    const c = this.canvas;

    // Pointer events (unified touch + mouse)
    c.addEventListener('pointerdown',   this.onDown,   { passive: false });
    c.addEventListener('pointermove',   this.onMove,   { passive: false });
    c.addEventListener('pointerup',     this.onUp,     { passive: false });
    c.addEventListener('pointercancel', this.onUp,     { passive: false });
    c.addEventListener('pointerleave',  this.onUp,     { passive: false });

    // Prevent long-press context menu
    c.addEventListener('contextmenu', e => e.preventDefault());
  }

  private onDown = (e: PointerEvent): void => {
    e.preventDefault();
    if (this.pointerId !== null) return; // already tracking a pointer
    this.pointerId = e.pointerId;
    this.canvas.setPointerCapture(e.pointerId);
    this.dragging = true;
    cancelAnimationFrame(this.animId);
    this.updateThumb(e);
  };

  private onMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointerId) return;
    e.preventDefault();
    this.updateThumb(e);
  };

  private onUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointerId) return;
    e.preventDefault();
    this.dragging = false;
    this.pointerId = null;
    this.emitState();          // emit STOP immediately
    this.animateRelease();     // spring back to centre
  };

  /* ---- Thumb position ---- */

  private updateThumb(e: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    let dx = (e.clientX - rect.left) - this.cx;
    let dy = (e.clientY - rect.top)  - this.cy;
    const dist = Math.hypot(dx, dy);

    // Clamp to base circle
    if (dist > this.radius) {
      dx = (dx / dist) * this.radius;
      dy = (dy / dist) * this.radius;
    }

    this.thumbX = this.cx + dx;
    this.thumbY = this.cy + dy;

    this.render();
    this.emitState();
  }

  /* ---- Spring-back animation ---- */

  private animateRelease(): void {
    const animate = (): void => {
      this.thumbX += (this.cx - this.thumbX) * SPRING_FACTOR;
      this.thumbY += (this.cy - this.thumbY) * SPRING_FACTOR;

      if (Math.abs(this.thumbX - this.cx) < 0.4 &&
          Math.abs(this.thumbY - this.cy) < 0.4) {
        this.thumbX = this.cx;
        this.thumbY = this.cy;
        this.render();
        return;
      }

      this.render();
      this.animId = requestAnimationFrame(animate);
    };

    this.animId = requestAnimationFrame(animate);
  }

  /* ---- State calculation ---- */

  private calcState(): JoystickState {
    const dx = this.thumbX - this.cx;
    const dy = this.thumbY - this.cy;
    const rawDist = Math.hypot(dx, dy);
    const normDist = Math.min(rawDist / this.radius, 1);

    if (normDist < DEAD_ZONE || !this.dragging) {
      return {
        direction: Direction.STOP,
        speed: 0,
        speedPercent: 0,
        angle: 0,
        distance: 0,
        active: this.dragging,
      };
    }

    // Angle: 0 = right, π/2 = up (canvas Y is inverted)
    const angle = Math.atan2(-dy, dx);
    const deg = ((angle * 180) / Math.PI + 360) % 360;

    // 8-way direction from angle
    const dir = this.degToDirection(deg);

    // Speed: remap [deadzone..1] → [0..255]
    const mapped = (normDist - DEAD_ZONE) / (1 - DEAD_ZONE);
    const speed = Math.round(mapped * 255);
    const pct   = Math.round(mapped * 100);

    return {
      direction: dir,
      speed,
      speedPercent: pct,
      angle,
      distance: normDist,
      active: true,
    };
  }

  private degToDirection(deg: number): DirectionValue {
    // 8 sectors of 45° each, centred on cardinal/diagonal directions
    if (deg >=  67.5 && deg < 112.5) return Direction.FORWARD;
    if (deg >= 112.5 && deg < 157.5) return Direction.FWD_LEFT;
    if (deg >= 157.5 && deg < 202.5) return Direction.LEFT;
    if (deg >= 202.5 && deg < 247.5) return Direction.BACK_LEFT;
    if (deg >= 247.5 && deg < 292.5) return Direction.BACKWARD;
    if (deg >= 292.5 && deg < 337.5) return Direction.BACK_RIGHT;
    if (deg >= 337.5 || deg <  22.5) return Direction.RIGHT;
    return Direction.FWD_RIGHT; // 22.5..67.5
  }

  private emitState(): void {
    if (this.listener) this.listener(this.calcState());
  }

  /* ---- Canvas rendering ---- */

  render(): void {
    const { ctx, cx, cy, radius, thumbR, thumbX, thumbY, dragging } = this;
    const s = this.size;
    ctx.clearRect(0, 0, s, s);

    // 1. Ambient glow
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * 1.1);
    glow.addColorStop(0, `${CYAN}0.04)`);
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, s, s);

    // 2. Outer ring
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = dragging ? RING_ACTIVE : RING_IDLE;
    ctx.lineWidth = 2;
    ctx.stroke();

    // 3. Cross-hair guides
    ctx.save();
    ctx.strokeStyle = GUIDE_CLR;
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 8]);
    ctx.beginPath();
    ctx.moveTo(cx - radius + 24, cy); ctx.lineTo(cx + radius - 24, cy);
    ctx.moveTo(cx, cy - radius + 24); ctx.lineTo(cx, cy + radius - 24);
    ctx.stroke();
    ctx.restore();

    // 4. Direction arrows — large, visible triangles INSIDE the ring
    this.drawDirectionArrows(ctx, dragging);

    // 5. Dead-zone circle
    ctx.beginPath();
    ctx.arc(cx, cy, radius * DEAD_ZONE, 0, Math.PI * 2);
    ctx.strokeStyle = `${CYAN}0.08)`;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 5]);
    ctx.stroke();
    ctx.setLineDash([]);

    // 6. Trail line (centre → thumb)
    const dx = thumbX - cx;
    const dy = thumbY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > 2) {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(thumbX, thumbY);
      ctx.strokeStyle = TRAIL_CLR;
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    // 7. Centre dot
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fillStyle = `${CYAN}0.25)`;
    ctx.fill();

    // 8. Thumb
    ctx.save();
    ctx.beginPath();
    ctx.arc(thumbX, thumbY, thumbR, 0, Math.PI * 2);

    const tGrad = ctx.createRadialGradient(
      thumbX, thumbY, 0,
      thumbX, thumbY, thumbR
    );
    const intensity = dragging ? 0.85 : 0.5;
    tGrad.addColorStop(0, `${CYAN}${intensity})`);
    tGrad.addColorStop(1, `${PURPLE}${intensity * 0.7})`);
    ctx.fillStyle = tGrad;

    // Glow
    ctx.shadowColor = `${CYAN}0.45)`;
    ctx.shadowBlur = dragging ? 22 : 10;
    ctx.fill();
    ctx.restore();

    // Thumb ring
    ctx.beginPath();
    ctx.arc(thumbX, thumbY, thumbR, 0, Math.PI * 2);
    ctx.strokeStyle = `${CYAN}${dragging ? 0.5 : 0.2})`;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  /** Draw arrow triangles at the 4 cardinal points inside the ring. */
  private drawDirectionArrows(ctx: CanvasRenderingContext2D, active: boolean): void {
    const { cx, cy, radius } = this;
    const arrowSize = Math.max(10, radius * 0.09);  // responsive arrow size
    const offset = radius - arrowSize - 6;           // inside the ring
    const opacity = active ? 0.55 : 0.35;
    const labelOpacity = active ? 0.45 : 0.25;

    ctx.save();
    ctx.fillStyle = `${CYAN}${opacity})`;
    ctx.font = `600 ${Math.max(10, radius * 0.085)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // ▲ Forward (top)
    ctx.beginPath();
    ctx.moveTo(cx, cy - offset - arrowSize);
    ctx.lineTo(cx - arrowSize * 0.7, cy - offset + arrowSize * 0.3);
    ctx.lineTo(cx + arrowSize * 0.7, cy - offset + arrowSize * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = `${CYAN}${labelOpacity})`;
    ctx.fillText('FWD', cx, cy - offset + arrowSize + 10);

    // ▼ Backward (bottom)
    ctx.fillStyle = `${CYAN}${opacity})`;
    ctx.beginPath();
    ctx.moveTo(cx, cy + offset + arrowSize);
    ctx.lineTo(cx - arrowSize * 0.7, cy + offset - arrowSize * 0.3);
    ctx.lineTo(cx + arrowSize * 0.7, cy + offset - arrowSize * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = `${CYAN}${labelOpacity})`;
    ctx.fillText('REV', cx, cy + offset - arrowSize - 8);

    // ◀ Left
    ctx.fillStyle = `${CYAN}${opacity})`;
    ctx.beginPath();
    ctx.moveTo(cx - offset - arrowSize, cy);
    ctx.lineTo(cx - offset + arrowSize * 0.3, cy - arrowSize * 0.7);
    ctx.lineTo(cx - offset + arrowSize * 0.3, cy + arrowSize * 0.7);
    ctx.closePath();
    ctx.fill();

    // ▶ Right
    ctx.beginPath();
    ctx.moveTo(cx + offset + arrowSize, cy);
    ctx.lineTo(cx + offset - arrowSize * 0.3, cy - arrowSize * 0.7);
    ctx.lineTo(cx + offset - arrowSize * 0.3, cy + arrowSize * 0.7);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }
}
