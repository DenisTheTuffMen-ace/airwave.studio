# Airwave Studio — DMENACE & DKIDS

![Airwave Studio preview](preview.png)

Live site: **https://denisthetuffmen-ace.github.io/airwave.studio/**

A static radio website for GitHub Pages — no server, no build step, no database, no keys in the front end.

- **Two stations, ready to go** — **DMENACE** (late-night synth and house) and **DKIDS** (bright, playful songs for kids).
- **Custom transitions for every song** — tap the *After this song* pill on any track to choose a DJ link, upload a brand-new clip for that exact song, record one with your mic, or pick how the handover blends.
- **Two handover styles** — *Overlay* fades the song down while the link talks over the outro; *Between songs* plays the song out, then the link, then the next song.
- **Transitions library** — upload DJ voice links and drops, record them in the browser, preview, rename, delete.
- **Song Maker** — a 16-step drum/bass/lead sequencer with presets, tempo, key and length controls, live playback, WAV export and one-click save to your library or a station.
- **Library** — upload your own MP3/WAV/M4A/AAC/OGG/FLAC files, edit titles and artists, add them to any station.
- **Built-in demo content** — six original demo songs and six radio voice links (four for DMENACE, two for DKIDS) so the site works immediately.

Everything you change on the site lives in your browser. There is no account system and no secret key in the website code.

---

## 1. Try it locally (optional)

ES modules need a local web server — double-clicking `index.html` will not work.

```bash
# from inside this folder
npx serve .
# open the URL it prints
```

`python3 -m http.server 8080` also works for listening, but seeking and overlay timing need HTTP Range requests. GitHub Pages and `npx serve .` support them.

---

## 2. Put it on GitHub Pages

The site is already live at `https://denisthetuffmen-ace.github.io/airwave.studio/`. Use these steps for a fresh copy or another repository.

### Step 1 — Create the repository

1. Go to <https://github.com/new>.
2. Repository name: `airwave.studio` (or anything you like).
3. Visibility: **Public**.
4. Do **not** add a README or `.gitignore` — keep it empty.
5. Click **Create repository**.

### Step 2 — Create your GitHub token

The token is only needed to upload/push the files. It is **never** put in the website.

1. Go to <https://github.com/settings/personal-access-tokens/new>.
2. **Token name:** `airwave-deploy`.
3. **Expiration:** 7 days (shorter is safer).
4. **Repository access:** *Only select repositories* → your radio repository.
5. **Repository permissions:**
   - **Contents:** `Read and write` — required to push files.
   - **Pages:** `Read and write` — only if you want to turn Pages on through the API.
   - **Metadata:** `Read-only` — selected automatically.
6. Click **Generate token** and copy it.

**Token safety:** never paste the token into `index.html`, `app.js`, a commit, a screenshot or a public chat. Revoke it when you are done at <https://github.com/settings/personal-access-tokens>.

### Step 3 — Upload the site

**No terminal (easiest):** unzip the folder, then in the empty repository click **uploading an existing file**, drag in *all the contents* of the unzipped folder (including `css`, `js`, `demo`), and commit with a message like `Launch Airwave Studio`.

**Terminal:**

```bash
cd path/to/airwave-studio
git init
git add .
git commit -m "Launch Airwave Studio"
git branch -M main
git remote add origin https://github.com/YOUR_GITHUB_USERNAME/YOUR_REPO.git
git push -u origin main
```

When Git asks for a password, paste the token.

### Step 4 — Turn on GitHub Pages

1. Repository **Settings → Pages**.
2. **Source:** *Deploy from a branch*.
3. **Branch:** `main`, folder `/ (root)`. Click **Save**.
4. Wait 1–3 minutes. Your site appears at:

   `https://YOUR_GITHUB_USERNAME.github.io/YOUR_REPO/`

Every later push to `main` republishes automatically within about a minute.

---

## 3. Custom song transitions

Open a station and tap the **After this song** pill under any track. The handover editor lets you:

- **Station default** — use the station's default link and mode.
- **No transition** — go straight into the next song.
- **Any transition in your library** — pick it from the list; preview it with the play button.
- **Upload a custom link for this song** — type a name, choose an audio file, hit **Upload & use**. It is saved to your Transitions library and selected for that song.
- **Record voice** — opens the Transitions tab and starts recording with your mic.
- **How the handover plays** — *Station setting*, *Overlay · duck outro*, or *Between songs*. This is a per-song override.

The pill on each track shows the link that will play after it, plus its mode (Overlay / Between songs). Press **Save handover** to apply.

### How playback decides

1. Explicit per-song choice in the station queue, otherwise
2. The station's default transition, otherwise
3. No transition (straight to the next song).

| Mode | What happens |
|---|---|
| **Overlay** | When the song has `link length + 0.15s` left, the song ducks to about 16% and the link plays over the outro. When the link ends, the song fades out and the next track starts. |
| **Between songs** | The song finishes completely, the link plays in full, then the next track starts. |

If a link file is missing or broken, it is skipped and the next song plays. On a looping station the last song hands over to the first using its transition too.

---

## 4. Adding your own songs and transitions

### On the live website (stored in your browser)

1. **Library → Upload songs** (or **Add audio** at the top). Choose one or many files. Filenames like `Artist - Song Title.mp3` are split automatically. You can add them to a station and pick a transition in the same step.
2. **Transitions → Upload audio** for voice clips/drops, or **Record voice** to record with your microphone.
3. Open a station and use the **After this song** pill to assign transitions per song.

### Making a station public for every visitor

Audio uploaded through the website is stored privately in **that browser** (IndexedDB). It is not uploaded to GitHub and other visitors will not see it. The demo songs work for everyone because they are files inside `demo/audio`.

To publish your own songs for everyone, their audio files need to be part of the site:

- **Easiest:** send me the audio files and the titles/artists you want shown. I'll add them to `demo/audio`, register them in `js/store.js`, and push.
- **Do it yourself:** put the MP3/WAV files in `demo/audio/`, then add entries to the `tracks` array in `js/store.js`:

```js
{
  id: 'tr-my-song',
  title: 'My Song',
  artist: 'My Name',
  genre: 'Original',
  duration: 214.2,                       // seconds
  src: { kind: 'url', url: 'demo/audio/my-song.mp3' },
  cover: 2,                              // 0–7, picks a cover palette
  createdAt: 100,
}
```

Add the track id to a station's `trackIds` array, and optionally map a transition to it in that station's `transitions` object and a mode in `transitionModes`. Commit and push.

---

## 5. Song Maker tips

- **Presets:** Neon Drive, Slow Sunday, Club Pulse, Golden Hour, or Blank canvas.
- **Steps:** click any of the 16 steps per row to toggle it. Colours match the instrument.
- **Root + Scale:** bass and lead notes are generated in the chosen key, so patterns stay in tune.
- **Tempo:** 60–180 BPM. Changing tempo restarts the loop.
- **Length:** 4, 8 or 16 bars.
- **Surprise me:** creates a new random pattern in a random key.
- **Save to library:** renders the loop to audio (16-bit WAV, 44.1 kHz stereo), adds it to your library, and optionally to a station.
- **Export WAV:** downloads the rendered loop as a file.

---

## 6. Data, privacy and limits

- Station/track/transition metadata: `localStorage` key `airwave_studio_state_v2`.
- Uploaded audio blobs: IndexedDB database `airwave-studio`.
- Song Maker draft: `localStorage` key `airwave_songmaker_v1`.
- Nothing is sent to a server. The only external request is to Google Fonts for typography; the site still works if that is blocked.
- Clearing site data in your browser removes locally uploaded songs, transitions and station edits. Built-in demo content returns on reload.

---

## 7. File map

```
index.html              page shell, icons and the fixed player
css/style.css           full responsive design
js/app.js               views, modals, uploads, recorder, handover editor
js/player.js            radio engine (overlay/duck + between-songs handovers)
js/songmaker.js         16-step sequencer, synths and WAV encoder
js/store.js             DMENACE + DKIDS seed data and state helpers
js/db.js                IndexedDB audio storage + source resolver
js/utils.js             formatting and small helpers
demo/audio/             built-in demo songs and DJ links
preview.png             README screenshot (not used by the site)
.nojekyll               tells GitHub Pages to serve files as-is
.gitignore              ignores local junk
```

---

## 8. Troubleshooting

| Problem | Fix |
|---|---|
| No sound when pressing play | Browsers require a click first; press the big lime Play button. Check the volume slider and system output. |
| Song Maker has no sound | Press **Play loop** once more; browsers sometimes suspend audio until a second gesture. |
| Overlay transition does not start early locally | Your local server may not support Range requests. Use `npx serve .`; GitHub Pages is fine. |
| Microphone recording is blocked | Recording needs `https://` (GitHub Pages) or `localhost`, plus mic permission. Allow it in site settings, or upload an audio file instead. |
| GitHub Pages shows 404 | Wait 2–3 minutes, confirm **Settings → Pages** says `main / (root)`, and confirm `index.html` is at the repository root. |
| Git push returns 403/404 | The token is expired, belongs to the wrong account, or lacks **Contents: Read and write** for this repository. |
| My uploaded song is missing on another device | Uploads live in the browser that added them. To publish a song for everyone, add its audio file to `demo/audio` and register it in `js/store.js`. |

---

Made for your airwaves. Replace the demo audio whenever you are ready.
