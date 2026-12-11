import type { Result } from "./result";
import { summarize } from "./stats";
import { parseTimestamp, type TrackMs } from "./time";

const MIN_SPAN_MS = 3000; // landing detection needs the start and end of the loop well apart
const MAX_SEEK_LEAD_MS = 700; // TDD §9.5

export interface LoopSettings {
  readonly startMs: TrackMs;
  readonly endMs: TrackMs;
  readonly passes: number;
  readonly seekLeadMs: number;
}

export function byId(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id}`);
  return element;
}

export function inputById(id: string): HTMLInputElement {
  const element = byId(id);
  if (!(element instanceof HTMLInputElement))
    throw new Error(`#${id} is not an input`);
  return element;
}

export function buttonById(id: string): HTMLButtonElement {
  const element = byId(id);
  if (!(element instanceof HTMLButtonElement))
    throw new Error(`#${id} is not a button`);
  return element;
}

export function onClick(
  button: HTMLButtonElement,
  action: () => unknown,
  report: (message: string) => void,
): void {
  button.addEventListener("click", () => {
    Promise.resolve()
      .then(action)
      .catch((error: unknown) => {
        report(`Error: ${String(error)}`);
      });
  });
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, Math.max(0, ms));
  });
}

export function parseInteger(
  text: string,
  min: number,
  max: number,
): number | undefined {
  if (text.trim() === "") return undefined; // Number("") is 0
  const value = Number(text);
  return Number.isInteger(value) && value >= min && value <= max
    ? value
    : undefined;
}

const readInteger = (
  id: string,
  min: number,
  max: number,
): number | undefined => parseInteger(inputById(id).value, min, max);

export function readLoopSettings(): Result<LoopSettings, string> {
  const startMs = parseTimestamp(inputById("loop-start").value);
  const endMs = parseTimestamp(inputById("loop-end").value);
  const passes = readInteger("passes", 1, 1000);
  const seekLeadMs = readInteger("seek-lead", 0, MAX_SEEK_LEAD_MS);
  if (startMs === undefined || endMs === undefined)
    return { ok: false, error: "Start and end must look like 1:20.000" };
  if (endMs - startMs < MIN_SPAN_MS)
    return { ok: false, error: "The loop must be at least 3 s long" };
  if (passes === undefined)
    return { ok: false, error: "Passes must be a whole number from 1 to 1000" };
  if (seekLeadMs === undefined)
    return {
      ok: false,
      error: `Seek lead must be 0 to ${String(MAX_SEEK_LEAD_MS)} ms`,
    };
  return { ok: true, value: { startMs, endMs, passes, seekLeadMs } };
}

export function renderStats(
  tbody: HTMLElement,
  rows: Readonly<Record<string, readonly number[]>>,
): void {
  tbody.replaceChildren(
    ...Object.entries(rows).map(([label, values]) => {
      const { n, median, p95, min, max } = summarize(values);
      const row = document.createElement("tr");
      for (const text of [
        label,
        String(n),
        ...[median, p95, min, max].map(formatMs),
      ]) {
        const cell = document.createElement("td");
        cell.textContent = text;
        row.append(cell);
      }
      return row;
    }),
  );
}

function formatMs(value: number): string {
  return Number.isNaN(value) ? "–" : String(Math.round(value) + 0); // + 0 turns -0 into 0
}

export function downloadJson(fileName: string, data: unknown): void {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  // Revoking at once can cancel a download the browser starts asynchronously.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 10_000);
}
