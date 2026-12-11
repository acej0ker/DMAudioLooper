import {
  buttonById,
  byId,
  downloadJson,
  inputById,
  onClick,
  readLoopSettings,
  renderStats,
  sleep,
} from "./page";
import type { LoopSettings } from "./page";
import { buildAuthorizeUrl, createPkcePair, exchangeCode } from "./pkce";
import type { Result } from "./result";
import {
  estimatePosition,
  formatTimestamp,
  nowMs,
  perfMs,
  trackMs,
} from "./time";
import type { Anchor, PerfMs, TrackMs } from "./time";

const SPIKE_PATH = "/spikes/spike-0/";
const POLL_MS = 200; // the app's poll interval (TDD §9.3)
const LANDING_POLL_MS = 20; // finer than the app, only to time each seek precisely
const LANDING_TIMEOUT_MS = 2000;
const LANDING_TOLERANCE_MS = 1000;
const SETUP_SETTLE_MS = 1000;
const KEYS = {
  clientId: "spike0.clientId",
  verifier: "spike0.verifier",
  state: "spike0.state",
} as const;

interface Sample {
  readonly anchor: Anchor;
  readonly track: Spotify.Track;
  readonly durationMs: TrackMs;
}

interface Landing {
  readonly delayMs: number;
  readonly offsetMs: number;
}

interface PassRecord {
  readonly pass: number;
  readonly latenessMs: number | undefined; // undefined: the boundary had already passed, so no timer ran
  readonly landing: Landing | undefined;
}

const redirectUri = (): string => `${location.origin}/callback`;

async function startSignIn(clientId: string): Promise<void> {
  localStorage.setItem(KEYS.clientId, clientId);
  const { verifier, challenge } = await createPkcePair();
  const state = crypto.randomUUID();
  sessionStorage.setItem(KEYS.verifier, verifier);
  sessionStorage.setItem(KEYS.state, state);
  location.assign(buildAuthorizeUrl(clientId, redirectUri(), challenge, state));
}

async function finishSignIn(): Promise<Result<string, string> | undefined> {
  const params = new URLSearchParams(location.search);
  const code = params.get("code");
  const error = params.get("error");
  if (code === null && error === null) return undefined;
  history.replaceState(null, "", SPIKE_PATH);
  const verifier = sessionStorage.getItem(KEYS.verifier);
  const expectedState = sessionStorage.getItem(KEYS.state);
  const clientId = localStorage.getItem(KEYS.clientId);
  sessionStorage.removeItem(KEYS.verifier);
  sessionStorage.removeItem(KEYS.state);
  if (error !== null)
    return { ok: false, error: `Spotify sign-in failed: ${error}` };
  if (
    code === null ||
    verifier === null ||
    clientId === null ||
    params.get("state") !== expectedState
  ) {
    return {
      ok: false,
      error: "Sign-in state didn't match. Click Connect again.",
    };
  }
  return exchangeCode(clientId, redirectUri(), code, verifier);
}

function loadSdk(): Promise<void> {
  return new Promise((resolve) => {
    window.onSpotifyWebPlaybackSDKReady = resolve;
    const script = document.createElement("script");
    script.src = "https://sdk.scdn.co/spotify-player.js";
    document.head.append(script);
  });
}

function createPlayer(
  token: string,
  report: (message: string) => void,
): Spotify.Player {
  const player = new Spotify.Player({
    name: "DM Audio Looper",
    getOAuthToken: (callback) => {
      callback(token);
    },
  });
  player.addListener("ready", () => {
    report("Device ready. Click Start session.");
  });
  player.addListener("not_ready", () => {
    report("The device went offline.");
  });
  for (const event of [
    "initialization_error",
    "authentication_error",
    "account_error",
    "playback_error",
  ] as const) {
    player.addListener(event, ({ message }) => {
      report(`${event}: ${message}`);
    });
  }
  return player;
}

async function readSample(player: Spotify.Player): Promise<Sample | undefined> {
  const state = await player.getCurrentState();
  const receivedAtMs = nowMs();
  if (!state) return undefined;
  return {
    anchor: {
      positionMs: trackMs(state.position),
      receivedAtMs,
      paused: state.paused,
    },
    track: state.track_window.current_track,
    durationMs: trackMs(state.duration),
  };
}

function describe(sample: Sample | undefined): string {
  if (!sample)
    return "Nothing is playing on DM Audio Looper. Choose it as the device in your Spotify app.";
  const { anchor, track, durationMs } = sample;
  const artists = track.artists.map((artist) => artist.name).join(", ");
  const position = formatTimestamp(estimatePosition(anchor, nowMs()));
  return `${track.name} · ${artists} · ${position} / ${formatTimestamp(durationMs)} · ${anchor.paused ? "paused" : "playing"}`;
}

async function waitForBoundary(
  player: Spotify.Player,
  settings: LoopSettings,
  scatterMs: number[],
  isStopped: () => boolean,
): Promise<{ readonly latenessMs: number | undefined } | undefined> {
  let previous: Anchor | undefined;
  while (!isStopped()) {
    const sample = await readSample(player);
    if (!sample) return undefined;
    const { anchor } = sample;
    if (previous && !previous.paused && !anchor.paused) {
      scatterMs.push(
        Math.abs(
          anchor.positionMs - estimatePosition(previous, anchor.receivedAtMs),
        ),
      );
    }
    previous = anchor;
    const fireAtMs = perfMs(
      anchor.receivedAtMs +
        (settings.endMs - anchor.positionMs) -
        settings.seekLeadMs,
    );
    const waitMs = fireAtMs - nowMs();
    if (anchor.paused || waitMs > POLL_MS) {
      await sleep(POLL_MS);
      continue;
    }
    if (waitMs < 0) return { latenessMs: undefined };
    await sleep(waitMs);
    return { latenessMs: nowMs() - fireAtMs };
  }
  return undefined;
}

async function waitForLanding(
  player: Spotify.Player,
  startMs: TrackMs,
  seekCalledMs: PerfMs,
): Promise<Landing | undefined> {
  while (nowMs() - seekCalledMs < LANDING_TIMEOUT_MS) {
    const sample = await readSample(player);
    if (
      sample &&
      Math.abs(sample.anchor.positionMs - startMs) < LANDING_TOLERANCE_MS
    ) {
      return {
        delayMs: sample.anchor.receivedAtMs - seekCalledMs,
        offsetMs: sample.anchor.positionMs - startMs,
      };
    }
    await sleep(LANDING_POLL_MS);
  }
  return undefined;
}

async function runLoop(
  player: Spotify.Player,
  settings: LoopSettings,
  records: PassRecord[],
  scatterMs: number[],
  onPass: () => void,
  isStopped: () => boolean,
): Promise<string> {
  // The setup seek isn't measured. A fixed settle avoids mistaking a start near the playhead for a landing.
  await player.seek(settings.startMs);
  await sleep(SETUP_SETTLE_MS);
  for (let pass = 1; pass <= settings.passes; pass++) {
    const boundary = await waitForBoundary(
      player,
      settings,
      scatterMs,
      isStopped,
    );
    if (boundary === undefined)
      return isStopped()
        ? "Stopped."
        : "Playback stopped or moved to another device.";
    const seekCalledMs = nowMs();
    await player.seek(settings.startMs);
    const landing = await waitForLanding(
      player,
      settings.startMs,
      seekCalledMs,
    );
    const { latenessMs } = boundary;
    records.push({ pass, latenessMs, landing });
    console.info("Spike 0 pass", { pass, latenessMs, ...landing });
    onPass();
  }
  return "Done. Download the JSON, then start the next run.";
}

async function main(): Promise<void> {
  const status = byId("status");
  const report = (message: string): void => {
    status.textContent = message;
  };
  const clientIdInput = inputById("client-id");
  clientIdInput.value =
    localStorage.getItem(KEYS.clientId) ??
    import.meta.env.VITE_SPOTIFY_CLIENT_ID ??
    "";
  onClick(
    buttonById("connect"),
    () => startSignIn(clientIdInput.value.trim()),
    report,
  );

  const signIn = await finishSignIn();
  if (!signIn) {
    report("Paste your Client ID and click Connect Spotify.");
    return;
  }
  if (!signIn.ok) {
    report(signIn.error);
    return;
  }

  await loadSdk();
  const player = createPlayer(signIn.value, report);
  if (!(await player.connect())) {
    report("The Spotify player failed to connect.");
    return;
  }

  const startSession = buttonById("start-session");
  const next10s = buttonById("next-10s");
  const run = buttonById("run");
  const stop = buttonById("stop");
  const download = buttonById("download");
  let latest: Sample | undefined;
  const flags = { running: false, stopRequested: false };
  let records: PassRecord[] = [];
  let scatterMs: number[] = [];
  let lastRun:
    { settings: LoopSettings; track: Sample["track"] | undefined } | undefined;

  startSession.disabled = false;
  onClick(
    startSession,
    async () => {
      await player.activateElement();
      next10s.disabled = false;
      run.disabled = flags.running;
      report(
        "Session started. In your Spotify app, choose DM Audio Looper as the device and play your test track.",
      );
    },
    report,
  );

  onClick(
    next10s,
    () => {
      if (!latest) {
        report("Nothing is playing yet.");
        return;
      }
      const startMs = trackMs(
        Math.ceil((estimatePosition(latest.anchor, nowMs()) + 2000) / 1000) *
          1000,
      );
      if (startMs + 10_000 > latest.durationMs) {
        report("Too close to the end of the track. Pick an earlier point.");
        return;
      }
      inputById("loop-start").value = formatTimestamp(startMs);
      inputById("loop-end").value = formatTimestamp(trackMs(startMs + 10_000));
    },
    report,
  );

  const stats = byId("stats");
  const progress = byId("progress");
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
      "Poll scatter": scatterMs,
    });
    progress.textContent = `Pass ${String(records.length)} of ${String(lastRun?.settings.passes ?? 0)}`;
  };

  onClick(
    run,
    async () => {
      const settings = readLoopSettings();
      if (!settings.ok) {
        report(settings.error);
        return;
      }
      if (latest && settings.value.endMs > latest.durationMs) {
        report("The loop end is past the end of the track.");
        return;
      }
      records = [];
      scatterMs = [];
      lastRun = { settings: settings.value, track: latest?.track };
      flags.running = true;
      flags.stopRequested = false;
      run.disabled = true;
      stop.disabled = false;
      report("Running…");
      const outcome = await runLoop(
        player,
        settings.value,
        records,
        scatterMs,
        showStats,
        () => flags.stopRequested,
      );
      flags.running = false;
      run.disabled = false;
      stop.disabled = true;
      download.disabled = false;
      report(outcome);
    },
    report,
  );

  onClick(
    stop,
    () => {
      flags.stopRequested = true;
    },
    report,
  );

  onClick(
    download,
    () => {
      downloadJson(
        `spike-0-sdk-lead-${String(lastRun?.settings.seekLeadMs ?? 0)}.json`,
        {
          kind: "spike-0-sdk",
          createdAt: new Date().toISOString(),
          userAgent: navigator.userAgent,
          track: lastRun?.track && {
            uri: lastRun.track.uri,
            name: lastRun.track.name,
          },
          settings: lastRun?.settings,
          passes: records,
          scatterMs,
        },
      );
    },
    report,
  );

  const nowPlaying = byId("now-playing");
  for (;;) {
    if (!flags.running) {
      latest = await readSample(player);
      nowPlaying.textContent = describe(latest);
    }
    await sleep(POLL_MS);
  }
}

main().catch((error: unknown) => {
  byId("status").textContent = `Error: ${String(error)}`;
});
