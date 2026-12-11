export const parameters = ["a", "b", "c"] as const;
export type Parameter = (typeof parameters)[number];
export type Parameters = Record<Parameter, number>;
type Values = Parameters & { x: number };
type Term = (values: Values) => number;

const functions = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, abs: Math.abs,
  sqrt: Math.sqrt, ln: Math.log, log: Math.log10, exp: Math.exp,
};
const finite = (value: number) => Number.isFinite(value) ? value : NaN;
const operators = { "+": 1, "-": 1, "*": 2, "/": 2, "^": 4 } as const;
type Operator = keyof typeof operators;
const apply = {
  "+": (a: number, b: number) => a + b,
  "-": (a: number, b: number) => a - b,
  "*": (a: number, b: number) => a * b,
  "/": (a: number, b: number) => a / b,
  "^": Math.pow,
};

export const MAX_EXPRESSION = 240;
export const PARAMETER_LIMIT = 10;

export class ExpressionError extends Error {
  constructor(readonly column: number) {
    super("Invalid expression");
  }
}

export function compile(source: string) {
  if (source.length > MAX_EXPRESSION) throw new ExpressionError(MAX_EXPRESSION + 1);
  const tokens = Array.from(source.matchAll(/\s+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z]+|./gs))
    .filter(([value]) => value.trim());
  if (tokens.length > 120) throw new ExpressionError((tokens[120].index ?? 0) + 1);
  let cursor = 0;
  const used = new Set<Parameter>();
  const peek = () => tokens[cursor]?.[0];
  const fail = (at = cursor): never => { throw new ExpressionError((tokens[at]?.index ?? source.length) + 1); };
  const take = (expected: string) => {
    if (peek() !== expected) fail();
    cursor++;
  };

  function parse(minimum: number, depth: number): Term {
    if (depth > 24) fail();
    const start = cursor;
    const token = peek();
    if (!token) return fail();
    cursor++;
    let term: Term;
    if (token === "+" || token === "-") {
      const child = parse(3, depth + 1);
      term = token === "-" ? (v) => -child(v) : child;
    } else if (token === "(") {
      term = parse(1, depth + 1);
      take(")");
    } else if (/^[.\d]/.test(token) && Number.isFinite(Number(token))) {
      term = () => Number(token);
    } else if (token === "pi" || token === "e") {
      term = () => token === "pi" ? Math.PI : Math.E;
    } else if (token === "x" || token === "a" || token === "b" || token === "c") {
      if (token !== "x") used.add(token);
      term = (v) => v[token];
    } else if (Object.prototype.hasOwnProperty.call(functions, token)) {
      const fn = functions[token as keyof typeof functions];
      take("(");
      const inside = parse(1, depth + 1);
      take(")");
      term = (v) => finite(fn(inside(v)));
    } else {
      return fail(start);
    }

    while (Object.prototype.hasOwnProperty.call(operators, peek() ?? "")) {
      const op = peek() as Operator;
      const precedence = operators[op];
      if (precedence < minimum) break;
      cursor++;
      const right = parse(precedence + (op === "^" ? 0 : 1), depth + 1);
      const left = term;
      term = (v) => {
        const l = left(v), r = right(v);
        return Number.isNaN(l) || Number.isNaN(r) ? NaN : finite(apply[op](l, r));
      };
    }
    return term;
  }

  const root = parse(1, 0);
  if (cursor !== tokens.length) fail();
  return {
    used: parameters.filter((name) => used.has(name)),
    at(x: number, values: Parameters) {
      const result = root({ ...values, x });
      return Number.isFinite(result) ? result : NaN;
    },
  };
}

export type Experiment = { title: string; expression: string; a: number; b: number; c: number; explanation: string };
export function readExperiment(value: unknown): Experiment | null {
  if (!value || typeof value !== "object") return null;
  const { title, expression, a, b, c, explanation } = value as Partial<Experiment>;
  if (typeof title !== "string" || !title.trim() || title.length > 80 ||
      typeof expression !== "string" || typeof explanation !== "string" || explanation.length > 2000 ||
      ![a, b, c].every((n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= PARAMETER_LIMIT)) return null;
  try { compile(expression); } catch { return null; }
  return { title: title.trim(), expression, a: a!, b: b!, c: c!, explanation };
}
