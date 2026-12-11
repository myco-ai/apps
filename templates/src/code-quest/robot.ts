type Move = "move" | "left" | "right";
type Instruction =
  | { kind: Move; line: number }
  | { kind: "repeat"; line: number; count: number; body: Instruction[] }
  | { kind: "if"; line: number; yes: Instruction[]; no: Instruction[] };

export const MAX_SOURCE = 2400;
export const MAX_STEPS = 240;
export type Direction = 0 | 1 | 2 | 3;
export type Position = { row: number; col: number; direction: Direction };
export type Level = {
  title: string; map: string; direction: Direction; intro: string; hints: string[];
  rows: string[]; start: Position;
};
export type Outcome = "ready" | "stepping" | "goal" | "blocked" | "finished" | "limit";
export type RobotState = Position & { steps: number; line: number; outcome: Outcome; trail: string[] };

export class ProgramError extends Error {
  constructor(readonly line: number) { super("Invalid robot program"); }
}

export function parseProgram(source: string): Instruction[] {
  if (source.length > MAX_SOURCE) throw new ProgramError(1);
  const tokens = source.split("\n").flatMap((part, index) =>
    Array.from(part.split("#", 1)[0].matchAll(/[a-z]+|\d+|[^\s]/gi), ([word]) => ({ word, line: index + 1 })),
  );
  let cursor = 0;
  let count = 0;
  const peek = () => tokens[cursor]?.word;
  const line = () => tokens[cursor]?.line ?? tokens.at(-1)?.line ?? 1;
  const fail = (): never => { throw new ProgramError(line()); };
  function take(word: string) {
    if (peek() !== word) fail();
    cursor++;
  }
  function block(depth: number): Instruction[] {
    if (depth > 6) fail();
    take("{");
    const list = [];
    while (peek() && peek() !== "}") list.push(instruction(depth));
    if (!list.length) fail();
    take("}");
    return list;
  }
  function instruction(depth: number): Instruction {
    if (++count > 100) fail();
    const at = line(), word = peek();
    switch (word) {
      case "move": case "left": case "right":
        cursor++;
        return { kind: word, line: at };
      case "repeat": {
        cursor++;
        const count = Number(peek());
        if (!Number.isInteger(count) || count < 1 || count > 12) fail();
        cursor++;
        return { kind: word, line: at, count, body: block(depth + 1) };
      }
      case "if": {
        cursor++;
        take("clear");
        const yes = block(depth + 1);
        const no = peek() === "else" ? (take("else"), block(depth + 1)) : [];
        return { kind: word, line: at, yes, no };
      }
      default: return fail();
    }
  }
  if (!tokens.length) fail();
  const result = [];
  while (peek()) result.push(instruction(0));
  return result;
}

export function readLevel(input: unknown): Level | null {
  if (!input || typeof input !== "object") return null;
  const { title, map, direction, intro, hints } = input as Partial<Level>;
  if (typeof title !== "string" || !title.trim() || title.length > 80 ||
    typeof map !== "string" || map.length > 80 || typeof direction !== "number" ||
    !Number.isInteger(direction) || direction < 0 || direction > 3 ||
    typeof intro !== "string" || intro.length > 700 || !Array.isArray(hints) || hints.length > 3 ||
    hints.some((hint) => typeof hint !== "string" || !hint.trim() || hint.length > 280)) return null;
  const rows = map.split("\n");
  const width = rows[0].length;
  if (rows.length < 4 || rows.length > 8 || width < 4 || width > 8 ||
    rows.some((row) => row.length !== width || !/^[.#SG]+$/.test(row)) ||
    (map.match(/S/g) ?? []).length !== 1 || (map.match(/G/g) ?? []).length !== 1) return null;
  const row = rows.findIndex((row) => row.includes("S"));
  return { title: title.trim(), map, direction, intro, hints, rows, start: { row, col: rows[row].indexOf("S"), direction } };
}

export function initialState(level: Level): RobotState {
  return { ...level.start, steps: 0, line: 0, outcome: "ready", trail: [] };
}

const offsets = [[-1, 0], [0, 1], [1, 0], [0, -1]];

export function* simulate(level: Level, program: Instruction[]): Generator<RobotState, RobotState> {
  let robot = initialState(level);
  const next = () => {
    const [dy, dx] = offsets[robot.direction];
    return { row: robot.row + dy, col: robot.col + dx };
  };
  const tile = ({ row, col }: { row: number; col: number }) => level.rows[row]?.[col] ?? "#";

  function* visit(list: Instruction[]): Generator<RobotState> {
    for (const node of list) {
      if (robot.outcome !== "ready" && robot.outcome !== "stepping") return;
      if (robot.steps >= MAX_STEPS) {
        robot = { ...robot, outcome: "limit" };
        yield robot;
        return;
      }
      robot = { ...robot, line: node.line, steps: robot.steps + 1, outcome: "stepping" };
      switch (node.kind) {
        case "move": {
          const position = next();
          const cell = tile(position);
          if (cell === "#") robot.outcome = "blocked";
          else robot = { ...robot, ...position, outcome: cell === "G" ? "goal" : "stepping", trail: [...robot.trail, `${robot.row},${robot.col}`] };
          yield robot;
          break;
        }
        case "left": case "right":
          robot.direction = ((robot.direction + (node.kind === "left" ? 3 : 1)) % 4) as Direction;
          yield robot;
          break;
        case "if": {
          const branch = tile(next()) !== "#" ? node.yes : node.no;
          yield robot;
          yield* visit(branch);
          break;
        }
        case "repeat":
          yield robot;
          for (let i = 0; i < node.count && robot.outcome === "stepping"; i++) yield* visit(node.body);
          break;
      }
    }
  }

  yield* visit(program);
  return robot.outcome === "stepping" ? { ...robot, outcome: "finished" } : robot;
}

export function validChallenge(value: unknown): Level | null {
  const level = readLevel(value);
  const solution = (value as { solution?: unknown } | null)?.solution;
  if (!level || typeof solution !== "string" || level.hints.length < 2) return null;
  try {
    for (const step of simulate(level, parseProgram(solution))) if (step.outcome === "goal") return level;
  } catch { /* A malformed or unreachable shared challenge is not playable. */ }
  return null;
}

export function reachable(level: Level) {
  const cells = [level.start];
  const seen = new Set([`${level.start.row},${level.start.col}`]);
  for (const { row, col } of cells) {
    for (const [dy, dx] of offsets) {
      const r = row + dy, c = col + dx;
      const tile = level.rows[r]?.[c];
      if (tile === "G") return true;
      const key = `${r},${c}`;
      if (tile && tile !== "#" && !seen.has(key)) {
        seen.add(key);
        cells.push({ row: r, col: c, direction: 0 });
      }
    }
  }
  return false;
}
