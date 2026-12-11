import {
  buttonById,
  byId,
  downloadJson,
  inputById,
  onClick,
  readLoopSettings,
  renderStats,
} from "./page";
import type { LoopSettings } from "./page";
import {
  estimatePosition,
  formatTimestamp,
  nowMs,
  perfMs,
  trackMs,
} from "./time";
import type { Anchor, PerfMs } from "./time";
import { toTrackUri } from "./track-uri";

const LANDING_TOLERANCE_MS = 1000;
const LANDING_TIMEOUT_MS = 2000;
const PREVIEW_MAX_MS = 31_000; // signed-out embeds play 30 s previews

// Minimal shape of Spotify's iFrame API, from its public reference; events are validated in readUpdate.
interface EmbedController {
  addListener(
    event: "playback_update",
    listener: (event: unknown) => void,
  ): void;
  loadUri(uri: string): void;
  seek(seconds: number): void;
}

interface IFrameApi {
  createController(
    element: HTMLElement,
    options: { uri: string; height: number },
    callback: (controller: EmbedController) => void,
  ): void;
}

declare global {
  interface Window {
    onSpotifyIframeApiReady?: (api: IFrameApi) => void;
  }
}

interface Update {
  readonly positionMs: number;
  readonly durationMs: number;
  readonly paused: boolean;
}

type Run =
  | { readonly kind: "idle" }
  | { readonly kind: "waiting"; readonly pass: number }
  | {
      readonly kind: "landing";
      readonly pass: number;
      readonly seekCalledMs: PerfMs;
      readonly latenessMs: number | undefined;
    };

interface Landing {
  readonly delayMs: number;
  readonly offsetMs: number;
}

interface PassRecord {
  readonly pass: number;
  readonly latenessMs: number | undefined; // undefined: the boundary had already passed, so no timer ran
  readonly landing: Landing | undefined;
}

function readUpdate(event: unknown): Update | undefined {
  if (typeof event !== "object" || event === null || !("data" in event))
    return undefined;
  const { data } = event;
  if (typeof data !== "object" || data === null) return undefined;
  if (!("position" in data) || !("duration" in data) || !("isPaused" in data))
    return undefined;
  const { position, duration, isPaused } = data;
  if (
    typeof position !== "number" ||
    typeof duration !== "number" ||
    typeof isPaused !== "boolean"
  )
    return undefined;
  return { positionMs: position, durationMs: duration, paused: isPaused };
}

function loadIframeApi(): Promise<IFrameApi> {
  return new Promise((resolve) => {
    window.onSpotifyIframeApiReady = resolve;
    const script = document.createElement("script");
    script.src = "https://open.spotify.com/embed/iframe-api/v1";
    document.head.append(script);
  });
}

function createController(
  api: IFrameApi,
  uri: string,
): Promise<EmbedController> {
  return new Promise((resolve) => {
    api.createController(byId("embed"), { uri, height: 160 }, resolve);
  });
}

async function main(): Promise<void> {
  const status = byId("status");
  const report = (message: string): void => {
    status.textContent = message;
  };
  const api = await loadIframeApi();
  const run = buttonById("run");
  const stop = buttonById("stop");
  const download = buttonById("download");
  const trackInfo = byId("track-info");
  const stats = byId("stats");
  const progress = byId("progress");

  let controller: EmbedController | undefined;
  let uri: string | undefined;
  let settings: LoopSettings | undefined;
  let state: Run = { kind: "idle" };
  let previous: Anchor | undefined;
  let lastDurationMs = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let landingTimer: ReturnType<typeof setTimeout> | undefined;
  let records: PassRecord[] = [];
  let scatterMs: number[] = [];
  let updateIntervalsMs: number[] = [];

  const showStats = (): void => {
    renderStats(stats, {
      "Timer lateness": records.flatMap((record) =>
        record.latenessMs === undefined ? [] : [record.latenessMs],
      ),
      "Seek landing delay": records.flatMap((record) =>
        record.landing ? [record.landing.delayMs] : [],
      ),
      "Landing offset": records.flatMap((record) =>
        record.landing ? [record.landing.offsetMs] : [],
      ),
      "Update scatter": scatterMs,
      "Update interval": updateIntervalsMs,
    });
    progress.textContent = `Pass ${String(records.length)} of ${String(settings?.passes ?? 0)}`;
  };

  const finish = (message: string): void => {
    clearTimeout(timer);
    clearTimeout(landingTimer);
    state = { kind: "idle" };
    run.disabled = false;
    stop.disabled = true;
    download.disabled = false;
    report(message);
  };

  const completeLanding = (landing: Landing | undefined): void => {
    if (state.kind !== "landing" || !settings) return;
    clearTimeout(landingTimer);
    const { pass, latenessMs } = state;
    if (pass > 0) {
      records.push({ pass, latenessMs, landing });
      console.info("Spike 0 embed pass", { pass, latenessMs, ...landing });
      showStats();
    }
    if (pass >= settings.passes) {
      finish("Done. Download the JSON.");
      return;
    }
    state = { kind: "waiting", pass: pass + 1 };
  };

  const seekToStart = (pass: number, latenessMs: number | undefined): void => {
    if (!controller || !settings) return;
    state = { kind: "landing", pass, seekCalledMs: nowMs(), latenessMs };
    controller.seek(settings.startMs / 1000);
    // Updates can stop after a seek, so the timeout can't rely on them.
    landingTimer = setTimeout(() => {
      report(
        "A seek didn't land within 2 s. If the player stopped, press play.",
      );
      completeLanding(undefined);
    }, LANDING_TIMEOUT_MS);
  };

  const scheduleJump = (anchor: Anchor): void => {
    clearTimeout(timer);
    if (state.kind !== "waiting" || !settings || anchor.paused) return;
    const fireAtMs = perfMs(
      anchor.receivedAtMs +
        (settings.endMs - anchor.positionMs) -
        settings.seekLeadMs,
    );
    const waitMs = fireAtMs - nowMs();
    const pass = state.pass;
    timer = setTimeout(
      () => {
        seekToStart(pass, waitMs < 0 ? undefined : nowMs() - fireAtMs);
      },
      Math.max(0, waitMs),
    );
  };

  const onUpdate = (event: unknown): void => {
    const update = readUpdate(event);
    if (!update) return;
    const anchor: Anchor = {
      positionMs: trackMs(update.positionMs),
      receivedAtMs: nowMs(),
      paused: update.paused,
    };
    if (previous)
      updateIntervalsMs.push(anchor.receivedAtMs - previous.receivedAtMs);
    lastDurationMs = update.durationMs;
    const kind =
      update.durationMs > PREVIEW_MAX_MS
        ? "full track"
        : "probably a 30-second preview";
    trackInfo.textContent = `${formatTimestamp(anchor.positionMs)} / ${formatTimestamp(trackMs(update.durationMs))} · ${kind} · ${anchor.paused ? "paused" : "playing"}`;
    if (
      state.kind === "waiting" &&
      previous &&
      !previous.paused &&
      !anchor.paused
    ) {
      scatterMs.push(
        Math.abs(
          anchor.positionMs - estimatePosition(previous, anchor.receivedAtMs),
        ),
      );
    }
    previous = anchor;
    if (!settings) return;

    switch (state.kind) {
      case "idle":
        return;
      case "landing": {
        const offsetMs = anchor.positionMs - settings.startMs;
        if (Math.abs(offsetMs) >= LANDING_TOLERANCE_MS) return;
        completeLanding({
          delayMs: anchor.receivedAtMs - state.seekCalledMs,
          offsetMs,
        });
        scheduleJump(anchor);
        return;
      }
      case "waiting":
        scheduleJump(anchor);
        return;
      default: {
        const unreachable: never = state;
        throw new Error(`Unknown run state: ${JSON.stringify(unreachable)}`);
      }
    }
  };

  onClick(
    buttonById("load"),
    async () => {
      if (state.kind !== "idle") {
        report("Stop the run before loading another track.");
        return;
      }
      uri = toTrackUri(inputById("track-link").value);
      if (uri === undefined) {
        report("That doesn't look like a Spotify track link.");
        return;
      }
      if (controller) {
        controller.loadUri(uri);
      } else {
        controller = await createController(api, uri);
        controller.addListener("playback_update", onUpdate);
      }
      run.disabled = false;
      report("Press play inside the player, then click Run.");
    },
    report,
  );

  onClick(
    run,
    () => {
      const read = readLoopSettings();
      if (!read.ok) {
        report(read.error);
        return;
      }
      if (lastDurationMs > 0 && read.value.endMs > lastDurationMs) {
        report("The loop end is past the end of the track.");
        return;
      }
      settings = read.value;
      records = [];
      scatterMs = [];
      updateIntervalsMs = [];
      run.disabled = true;
      stop.disabled = false;
      report("Running…");
      seekToStart(0, 0);
    },
    report,
  );

  onClick(
    stop,
    () => {
      finish("Stopped.");
    },
    report,
  );

  onClick(
    download,
    () => {
      downloadJson(
        `spike-0-embed-lead-${String(settings?.seekLeadMs ?? 0)}.json`,
        {
          kind: "spike-0-embed",
          createdAt: new Date().toISOString(),
          userAgent: navigator.userAgent,
          track: {
            uri,
            durationMs: lastDurationMs,
            fullTrack: lastDurationMs > PREVIEW_MAX_MS,
          },
          settings,
          passes: records,
          scatterMs,
          updateIntervalsMs,
        },
      );
    },
    report,
  );

  report("Paste a track link and click Load.");
}

main().catch((error: unknown) => {
  byId("status").textContent = `Error: ${String(error)}`;
});
