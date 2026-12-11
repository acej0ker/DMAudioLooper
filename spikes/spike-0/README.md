# Spike 0: measure Spotify seeks

A throwaway experiment (TDD §16). It answers whether looping by seeking sounds acceptable on Spotify, and gives numbers for the design. Delete this folder and `callback.html` once the results are recorded in the TDD. If no other tests exist by then, add `--passWithNoTests` back to the `test` script in `package.json`, or CI will fail.

**What it measures:**

| Measure | Meaning | Feeds |
|---|---|---|
| **Seek landing delay** | Time from calling `seek()` to the first position report back at the loop start (polled every 20 ms) | The default seek lead (TDD §9.5) |
| **Landing offset** | How far past the loop start that first report already was | How much of the delay is the report, not the audio |
| **Timer lateness** | How late a plain `setTimeout` fired compared with the plan | Whether a tighter timer is needed (TDD §9.4) |
| **Poll scatter** | How far each 200 ms position report is from the extrapolated estimate | Whether smoothing is needed (TDD §9.3) |
| **Audible gap** | What you actually hear at each jump, measured from a recording | The go/no-go against NFR-2 (median ≤ 150 ms, p95 ≤ 300 ms) |

**You need:**
- Spotify Premium.
- Chrome or Edge on a desktop computer.
- Node.js 24.
- A phone that can record audio, and [Audacity](https://www.audacityteam.org/) or another audio editor.
- For the Jam test, a second device or a friend.

---

## 1. Create your Spotify developer app (once)

I couldn't open the developer dashboard from my session, so its wording may differ slightly from these steps.

1. Go to <https://developer.spotify.com/dashboard> and log in with your Premium account. Accept the developer terms if asked.
2. Click **Create app** and fill in:
   - **App name:** `DM Audio Looper (dev)`.
   - **App description:** anything, e.g. "Personal music looper".
   - **Redirect URI:** `http://127.0.0.1:5173/callback`, exactly. Click **Add**.
   - **APIs used:** tick **Web Playback SDK**. Also tick **Web API** if the form requires it.
3. Agree to the terms and click **Save**.
4. Open the app's **Settings** and copy the **Client ID**. You don't need the client secret; never paste it anywhere.

## 2. Start the spike

```sh
nvm use          # Node 24, from .nvmrc
npm install
npm run dev      # serves http://127.0.0.1:5173
```

Open <http://127.0.0.1:5173/spikes/spike-0/> in Chrome or Edge. Use `127.0.0.1`, not `localhost`.

## 3. Sign in and pick the device

1. Paste your Client ID and click **Connect Spotify**, then approve the app. The page remembers the Client ID in this browser.
2. Click **Start session**. The browser needs a click before it will play audio.
3. In your Spotify app on your phone or computer, choose **DM Audio Looper** as the device, then play your test track. The page shows what's playing.

## 4. Choose the loop span

Pick a part of the track where the sound is **continuous across the loop end**, such as a sustained pad, strings or a drone. A gap is easy to see and hear there. Avoid parts that end on silence, which would hide the gap.

Play to just before that part and click **Use next 10 s**. Or type a start and end, at least 3 s apart.

## 5. Run 1: seek lead 0 ms

1. Start a recording on your phone, about 20–30 cm from the speaker, in a quiet room.
2. Leave **Passes** at 100 and **Seek lead** at 0, then click **Run**. A pass takes as long as the span, so 100 passes of 10 s take about 17 minutes.
3. When it finishes, stop the recording and click **Download JSON**.

## 6. Run 2: seek lead = Run 1's median landing delay

Set **Seek lead** to Run 1's **Seek landing delay** median, rounded. Then repeat step 5. This shows whether sending the seek early makes the jump land on time.

## 7. Measure the audible gaps in Audacity

1. Copy the recordings to your computer and open each one (**File → Import → Audio**).
2. Jumps happen once per span, e.g. every 10 s. Zoom in around a jump (**View → Zoom → Zoom In**). The gap shows as a dip towards silence or a stutter in the waveform. If it's hard to see, switch the track to **Spectrogram** view.
3. Select the gap with the mouse. Set the selection toolbar to show milliseconds, then read the selection length.
4. Measure about **20 jumps per run**. Note the median and the worst, and what it sounds like: a click, a stutter, silence, or repeated audio.

## 8. Jam test (optional)

1. While the track plays on DM Audio Looper, start a **Jam** in your phone's Spotify app.
2. Join from the second device or the friend's account.
3. Run 10 passes, and listen on the guest device: does it jump back when the host does, and roughly how much later?
4. If starting the Jam moves playback off DM Audio Looper, note that. It answers the question too.

## 9. Embed player test

This checks whether Spotify's embed player could replace the developer-app setup (TDD R6). It needs no Client ID.

1. In the same browser, sign in at <https://open.spotify.com>.
2. Open <http://127.0.0.1:5173/spikes/spike-0/embed.html>. The track link is prefilled with our test track. If you used a different track in Runs 1 and 2, paste its link instead (**Share → Copy song link**). Click **Load**.
3. Press play inside the embedded player. Check the info line: **full track** or **preview**.
4. Set the same span, 20 passes and seek lead 0, then click **Run**. Record and measure a few gaps as in step 7.
5. Click **Download JSON**.

## 10. Report the results

Paste this into our conversation or a PR comment. If you'd like me to analyse the raw data, upload the JSON files too; rename them to `.txt` if GitHub refuses `.json`.

```
Date:                     Browser + version:          OS:
Speakers (wired/Bluetooth):
Track and span:

|                                    | Run 1 (lead 0) | Run 2 (lead __ ms) | Embed |
|------------------------------------|----------------|--------------------|-------|
| Seek landing delay median / p95    |                |                    |       |
| Landing offset median              |                |                    |       |
| Timer lateness median / p95        |                |                    |       |
| Poll scatter median / p95          |                |                    |       |
| Audible gap median / worst (20)    |                |                    |       |
| What it sounds like                |                |                    |       |
| Full track in the embed?           | –              | –                  |       |

Jam: did the guest follow the jumps? yes / no / partly. Delay vs host:
Anything surprising:
```

---

## Troubleshooting

| Message | Fix |
|---|---|
| `INVALID_CLIENT: Invalid redirect URI` | The redirect URI in your app must be exactly `http://127.0.0.1:5173/callback`, and the page must be opened at `127.0.0.1` |
| Your account isn't registered for the app | In the dashboard, open your app's **User Management** and add your Spotify account's email |
| `account_error` | The Web Playback SDK needs a Premium account |
| "Nothing is playing on DM Audio Looper" | Choose DM Audio Looper as the device in your Spotify app, and press play |
| The device doesn't appear in the Spotify app | Click **Start session**, keep the tab open, and reload the Spotify app's device list |
| The first seek never lands | Make sure the track is playing (not paused) on DM Audio Looper, then run again |

**Privacy:** the access token stays in the page's memory and is never stored or downloaded. The JSON files contain only timings, the track name and URI, your settings, and your browser's user-agent string.
