import { useEffect, useRef } from "react";
import { t as uiText } from "../_lib/i18n";
import type { Level, RobotState } from "./robot";

export function Board({ rows, state, dark, edit, editCell }: {
  rows: Level["rows"]; state: RobotState; dark: boolean; edit: boolean; editCell(row: number, col: number): void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const columns = rows[0].length;
  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    if (!element || !ctx) return;
    const paint = () => {
      const ratio = Math.min(3, devicePixelRatio || 1);
      const w = element.clientWidth, h = element.clientHeight;
      if (!w || !h) return;
      element.width = Math.round(w * ratio);
      element.height = Math.round(h * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      const size = w / columns;
      const height = h / rows.length;
      const colors = dark
        ? { ground: "#242c2d", alternate: "#293333", wall: "#434d4f", wallLine: "#647171", line: "#3b4645", path: "#709e8f", beacon: "#ffe18a", rover: "#9ce8da", eye: "#152b29" }
        : { ground: "#eef5ef", alternate: "#e7f1ec", wall: "#a5b5ac", wallLine: "#84998e", line: "#d0dfd7", path: "#578878", beacon: "#8b5300", rover: "#175b59", eye: "#f3fffc" };
      const trail = new Set(state.trail);
      rows.forEach((row, r) => [...row].forEach((cell, c) => {
        const x = c * size, y = r * height, middleX = x + size / 2, middleY = y + height / 2;
        ctx.fillStyle = (r + c) % 2 === 0 ? colors.ground : colors.alternate;
        ctx.fillRect(x, y, size, height);
        ctx.strokeStyle = colors.line;
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, size - 1, height - 1);
        const unit = Math.min(size, height);
        if (cell === "#") {
          ctx.fillStyle = colors.wall;
          ctx.fillRect(x + 3, y + 3, size - 6, height - 6);
          ctx.strokeStyle = colors.wallLine;
          ctx.beginPath();
          for (let i = 1; i <= 3; i++) {
            ctx.moveTo(x + size / 5, y + i * height / 4);
            ctx.lineTo(x + size * 4 / 5, y + i * height / 4);
          }
          ctx.stroke();
        } else if (cell === "G") {
          ctx.strokeStyle = colors.beacon;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(middleX, middleY, unit * .28, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = colors.beacon;
          ctx.fillRect(middleX - 4, middleY - 4, 8, 8);
        } else if (cell === "S" || trail.has(`${r},${c}`)) {
          ctx.fillStyle = colors.path;
          ctx.beginPath();
          ctx.arc(middleX, middleY, unit * .07, 0, Math.PI * 2);
          ctx.fill();
        }
      }));
      const unit = Math.min(size, height);
      ctx.translate((state.col + .5) * size, (state.row + .5) * height);
      ctx.rotate(state.direction * Math.PI / 2);
      ctx.scale(unit / 50, unit / 50);
      ctx.fillStyle = colors.rover;
      ctx.fillRect(-13, -10, 26, 23);
      ctx.fillRect(-17, -8, 3, 19);
      ctx.fillRect(14, -8, 3, 19);
      ctx.beginPath();
      ctx.moveTo(-7, -13);
      ctx.lineTo(0, -20);
      ctx.lineTo(7, -13);
      ctx.fill();
      ctx.fillStyle = colors.eye;
      ctx.fillRect(-7, -4, 4, 4);
      ctx.fillRect(3, -4, 4, 4);
    };
    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(element);
    return () => observer.disconnect();
  }, [rows, state, dark, columns]);

  return <div className="quest-grid" style={{ aspectRatio: `${columns} / ${rows.length}` }}>
    <canvas ref={canvas} role="img" aria-label={uiText("机器人在第 {0} 行第 {1} 列。", state.row + 1, state.col + 1)}/>
    {edit && <div className="quest-edit-grid" style={{ gridTemplateColumns: `repeat(${columns}, 1fr)` }}>
      {rows.flatMap((row, r) => [...row].map((cell, c) => <button type="button" key={`${r}:${c}`}
        aria-label={uiText("第 {0} 行第 {1} 列：{2}", r + 1, c + 1, cell)}
        onClick={() => editCell(r, c)}>{cell !== "." ? cell : ""}</button>))}
    </div>}
  </div>;
}
