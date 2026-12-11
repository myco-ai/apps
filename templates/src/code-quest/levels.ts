import { readLevel, type Level } from "./robot";

const plans = [
  {
    id: "relay", title: ["河岸中继", "Riverside relay"], map: ".......\n.#####.\n.S...G.\n.#####.\n.......", direction: 1,
    intro: ["把信号送到东边的中继站。", "Carry the signal to the relay station in the east."],
    hints: [
      ["先数一数机器人和信标之间的格子。", "Count the tiles between the rover and the beacon."],
      ["机器人已朝东。重复向前，一共走四格。", "The rover faces east. Repeat the same forward move four times."],
    ],
    starter: "move\nmove",
  },
  {
    id: "turning", title: ["绕过岩壁", "Around the ridge"], map: "......G\n.#####.\n.#.....\n.#.###.\n.S.....\n.......", direction: 1,
    intro: ["岩壁挡住了直路。先走向右侧通道，再向北转。", "The ridge blocks a direct route. Use the passage on the right, then turn north."],
    hints: [
      ["机器人朝右时，左转会朝上。", "Turning left from east points the rover north."],
      ["沿着最下方起点那一排向东走到最右侧，再向北走到信标。", "Follow the starting row all the way east, then travel north to the beacon."],
    ],
    starter: "repeat 3 {\n  move\n}\nleft",
  },
  {
    id: "sensor", title: ["雾中信标", "Beacon in the fog"], map: "#####\n#S..#\n###.#\n#..G#\n#####", direction: 1,
    intro: ["直路尽头有岩壁。用条件判断何时转弯。", "A wall ends the passage. Use a condition to decide when to turn."],
    hints: [
      ["if clear 会检查正前方。", "if clear checks the cell directly ahead."],
      ["前方空时走一步，否则右转。把这个判断放进循环。", "Move if the way is clear. Turn right otherwise. Put the test inside a loop."],
    ],
    starter: "repeat 6 {\n  if clear {\n    move\n  } else {\n    right\n  }\n}",
  },
] as const;

export function originals(lang: "en" | "zh"): { id: string; level: Level; starter: string }[] {
  const i = lang === "en" ? 1 : 0;
  return plans.map(({ id, starter, title, map, direction, intro, hints }) => ({
    id, starter, level: readLevel({ title: title[i], map, direction, intro: intro[i], hints: hints.map((hint) => hint[i]) })!,
  }));
}
