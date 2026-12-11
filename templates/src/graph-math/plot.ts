export type View = { x: number; y: number; span: number };
type Size = { width: number; height: number };

export const initialView: View = { x: 0, y: 0, span: 16 };
const clamp = (n: number, limit: number) => Math.min(limit, Math.max(-limit, n));
export const readable = (n: number) => Number.isFinite(n) ? Number(n.toPrecision(6)).toString() : "—";

export function pointOf(view: View, size: Size, x: number, y: number) {
  const units = view.span / size.width;
  return { x: view.x + (x - size.width / 2) * units, y: view.y - (y - size.height / 2) * units };
}

export function zoom(view: View, size: Size, factor: number, x: number, y: number) {
  const anchor = pointOf(view, size, x, y);
  const span = Math.max(0.01, Math.min(10_000, view.span * factor));
  const scale = span / view.span;
  return { x: clamp(anchor.x + (view.x - anchor.x) * scale, 100_000), y: clamp(anchor.y + (view.y - anchor.y) * scale, 100_000), span };
}

export function pan(view: View, width: number, dx: number, dy: number) {
  const step = view.span / width;
  return { ...view, x: clamp(view.x - dx * step, 100_000), y: clamp(view.y + dy * step, 100_000) };
}

function tickSize(span: number) {
  const ideal = span / 10;
  const base = 10 ** Math.floor(Math.log10(ideal));
  return ([1, 2, 5, 10].find((factor) => factor * base >= ideal) ?? 10) * base;
}

export function drawPlot(ctx: CanvasRenderingContext2D, { width, height }: Size, view: View, dark: boolean, at?: (x: number) => number) {
  const bg = dark ? "#191c22" : "#fbfcff";
  const grid = dark ? "#313747" : "#e5eaf4";
  const axis = dark ? "#8e9bb5" : "#8490a6";
  const labels = dark ? "#b2bfd4" : "#53627c";
  const curve = dark ? "#99b6ff" : "#284fcc";
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  const unit = width / view.span;
  const left = view.x - view.span / 2;
  const bottom = view.y - height / unit / 2;
  const tick = tickSize(view.span);
  const px = (x: number) => (x - left) * unit;
  const py = (y: number) => height - (y - bottom) * unit;
  const line = (x1: number, y1: number, x2: number, y2: number, color: string) => {
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };
  ctx.font = "12px system-ui, sans-serif";
  ctx.fillStyle = labels;
  ctx.textBaseline = "middle";
  const axisX = Math.max(30, Math.min(width - 36, px(0)));
  const axisY = Math.max(12, Math.min(height - 20, py(0)));
  const labelTick = (n: number) => readable(Math.abs(n) < tick / 2 ? 0 : n);
  for (let i = Math.ceil(left / tick); px(i * tick) <= width; i++) {
    const x = px(i * tick);
    line(x, 0, x, height, grid);
    if (i !== 0 && x > 26 && x < width - 26) ctx.fillText(labelTick(i * tick), x - 9, axisY + 12);
  }
  for (let i = Math.ceil(bottom / tick); py(i * tick) >= 0; i++) {
    const y = py(i * tick);
    line(0, y, width, y, grid);
    if (i !== 0 && y > 10 && y < height - 10) ctx.fillText(labelTick(i * tick), axisX + 6, y - 8);
  }
  if (px(0) >= 0 && px(0) <= width) line(px(0), 0, px(0), height, axis);
  if (py(0) >= 0 && py(0) <= height) line(0, py(0), width, py(0), axis);
  ctx.fillText("x", width - 15, axisY - 11);
  ctx.fillText("y", axisX - 12, 13);
  if (!at) return;

  const capped = (y: number) => Math.max(-height * 4, Math.min(height * 5, y));
  const steps = Math.min(1200, Math.ceil(width));
  ctx.beginPath();
  ctx.strokeStyle = curve;
  ctx.lineWidth = 2.4;
  let previous = py(at(left));
  for (let i = 1; i <= steps; i++) {
    const x = i * width / steps;
    const before = (i - 1) * width / steps;
    const next = py(at(left + x / unit));
    const middle = py(at(left + (before + x) / 2 / unit));
    // Do not join across non-finite samples or a jump crossing the viewport.
    if ([previous, next, middle].every(Number.isFinite) && Math.abs(next - previous) < height &&
        Math.abs(middle - (next + previous) / 2) < height / 6) {
      ctx.moveTo(before, capped(previous));
      ctx.lineTo(x, capped(next));
    }
    previous = next;
  }
  ctx.stroke();
  ctx.lineWidth = 1;
}
