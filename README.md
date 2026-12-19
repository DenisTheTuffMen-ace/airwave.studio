# Airwave Studio — your own radio stations

![Airwave Studio preview](preview.png)

A complete, static radio website that runs on GitHub Pages with no server, no build step and no database.

- **Stations** — create as many as you like, each with its own colour theme, description, queue and transition rules.
- **Transitions** — upload DJ voice links and drops, or record them in the browser. Assign a link after any song, or set a station default.
- **Two handover styles** — *Overlay / duck* fades the song down while the link talks over the outro; *Between songs* plays the song out, then the link, then the next song.
- **Song Maker** — a 16-step drum/bass/lead sequencer with presets, tempo and key controls, live playback, WAV export and one-click save to your library.
- **Library** — upload your own MP3/WAV/M4A/AAC/OGG/FLAC files, edit titles and artists, add them to any station.
- **Built-in demo content** — three stations, six original demo songs and six radio-style voice links so the site works immediately.

Everything lives in the browser. There is no account system and no secret key in the website code.

---

## 1. Try it locally (optional)

ES modules need a local web server — double-clicking `index.html` will not work.

```bash
# from inside this folder
python3 -m http.server 8080
# open http://localhost:8080
```

For local previews where seeking and overlay transitions should behave exactly like production, use a server that supports HTTP Range requests:

```bash
npx serve .
# open the URL it prints
```

> GitHub Pages supports Range requests, so the live site is fine. Plain `python3 -m http.server` is fine for listening, but seeking may not work there.

---

## 2. Put it on GitHub Pages

You need a GitHub account and a new **empty** repository. A good name is `airwave-studio`.

### Step 1 — Create the repository

1. Go to <https://github.com/new>.
2. Repository name: `airwave-studio` (or anything you like).
3. Visibility: **Public** (GitHub Pages is free for public repositories on free accounts).
4. Do **not** tick “Add a README file” or add a `.gitignore` — keep the repository empty.
5. Click **Create repository**.

### Step 2 — Create your GitHub token

The token is only needed to upload/push the files. It is **never** put in the website.

1. Go to <https://github.com/settings/personal-access-tokens/new> (Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token).
2. **Token name:** `airwave-deploy`.
3. **Resource owner:** your GitHub account.
4. **Expiration:** 7 days (or 30 days — shorter is safer).
5. **Repository access:** *Only select repositories* → choose `airwave-studio`.
6. **Permissions → Repository permissions:**
   - **Contents:** `Read and write` — required to upload the files.
   - **Metadata:** `Read-only` — GitHub selects this automatically.
   - **Pages:** `Read and write` — optional, only needed if you want to enable Pages through the API instead of the Settings page.
7. Click **Generate token** and copy it.

**Token safety**

- Never paste the token into `index.html`, `app.js`, a commit, a screenshot or a public chat.
- Do not commit it to the repository.
- Revoke it when you are done: <https://github.com/settings/personal-access-tokens>.
- If you ever want me to push the site for you, save the token through the secure card in the chat — not as plain text.

### Step 3 — Upload the site

#### Option A — No terminal (easiest)

1. Unzip `airwave-studio.zip`. You get a folder containing `index.html`, `css/`, `js/`, `demo/`, etc.
2. In your empty GitHub repository, click **uploading an existing file**.
3. Open the unzipped folder, select **all of its contents** (not the folder itself) and drag them into the GitHub upload area.
   - Make sure the `css`, `js` and `demo` folders come along with their contents.
4. Commit message: `Launch Airwave Studio`.
5. Click **Commit changes**.

#### Option B — Terminal / Git

```bash
cd path/to/airwave-studio

git init
git add .
git commit -m "Launch Airwave Studio"
git branch -M main
git remote add origin https://github.com/YOUR_GITHUB_USERNAME/YOUR_REPO.git
git push -u origin main
```

When Git asks for a username, enter your GitHub username. When it asks for a password, **paste the token** (not your GitHub password). The token is not saved in the repository.

> The token only works for the repository you selected in Step 2. If you get a 403/404, check the repository name and that **Contents: Read and write** is enabled.

#### Option C — I push it for you

Save the token through the secure card in our chat (never as a message), then tell me the repository URL. The token needs **Contents: Read and write** on that repository. I will push these exact files and confirm the Pages URL.

### Step 4 — Turn on GitHub Pages

1. In the repository, open **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **Deploy from a branch**.
3. Branch: **main**, folder: **/ (root)**. Click **Save**.
4. Wait 1–3 minutes. Your site appears at:

   `https://YOUR_GITHUB_USERNAME.github.io/YOUR_REPO/`

5. Open the URL, click **Play station**, and you should hear the demo station immediately.

Every later push to `main` republishes the site automatically (usually within a minute).

---

## 3. Adding your own songs and transitions

### On the live website (stored in your browser)

1. **Library → Upload songs** (or the **Add audio** button at the top).
   - Choose one or many audio files.
   - Optionally pick a station and a transition to use after each song.
   - Filenames like `Artist - Song Title.mp3` are split into artist and title automatically.
2. **Transitions → Upload audio** for voice clips/drops, or **Record voice** to record a link with your microphone.
3. **Stations → pick a station → After this song** dropdown under a track:
   - *Station default* — uses the station’s default link.
   - *No transition* — goes straight to the next song.
   - Any uploaded transition — plays that link after this specific song.
4. **Settings** on a station sets the default link, the handover style and looping.
5. Press **Play station**. The **Next** button triggers the same transition handover manually.

### Making a station public for every visitor

Audio uploaded through the website is stored privately in **that browser** (IndexedDB) — it is not uploaded to GitHub and other visitors will not see it. The demo songs work for everyone because they are files inside `demo/audio`.

To make your own songs public, their audio files need to be part of the site:

- **Easiest:** send me the audio files (and the titles/artists you want shown). I will add them to `demo/audio`, register them in `js/store.js`, and push.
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

Add the track id to a station’s `trackIds` array (and optionally map a transition to it in that station’s `transitions` object), then commit and push. `preview.png` is only for this README and is not needed by the site.

---

## 4. How the transition engine works

For each song, the player looks up the transition to use **after** it:

1. An explicit per-song choice in the station queue, otherwise
2. The station’s default transition, otherwise
3. No transition (straight to the next song).

When a transition is found and there is a next song:

| Station mode | What happens |
|---|---|
| **Overlay / duck** | When the song has `link length + 0.15s` left, the song volume ducks to about 16% and the link plays over the outro. When the link ends, the song fades out and the next track starts. If the link is longer than the song, it starts immediately. |
| **Between songs** | The song finishes completely, the link plays in full, then the next track starts. |

If a link file is missing or broken, it is skipped and the next song plays. On a looping station the last song hands over to the first song using its transition too. If looping is off, the station stops after the last song.

---

## 5. Song Maker tips

- **Vibe presets:** Neon Drive, Slow Sunday, Club Pulse, Golden Hour, or Blank canvas.
- **Steps:** click any of the 16 steps per row to toggle it. Colours match the instrument.
- **Root + Scale:** bass and lead notes are generated in the chosen key, so patterns stay musical.
- **Tempo:** 60–180 BPM. Changing tempo restarts the loop.
- **Length:** 4, 8 or 16 bars.
- **Surprise me:** creates a new random pattern in a random key.
- **Save to library:** renders the loop to audio (16-bit WAV, 44.1 kHz stereo) and adds it to your library; pick a station to add it there too.
- **Export WAV:** downloads the rendered loop as a file you can keep or upload elsewhere.
- The current pattern and title are saved in this browser as a draft.

---

## 6. Data, privacy and limits

- Station/track/transition metadata: `localStorage` key `airwave_studio_state_v1`.
- Uploaded audio blobs: IndexedDB database `airwave-studio`.
- Song Maker draft: `localStorage` key `airwave_songmaker_v1`.
- Nothing is sent to a server. The only external request is to Google Fonts for typography; the site still works if that is blocked.
- Clearing site data in your browser removes locally uploaded songs, transitions and stations. The built-in demo content can always be restored by clearing site data and reloading.
- There are no tokens, API keys or analytics in the front end.

---

## 7. File map

```
index.html              page shell, icons and the fixed player
css/style.css           full responsive design
js/app.js               views, modals, uploads, recorder, event wiring
js/player.js            radio engine (overlay/duck + between-songs handovers)
js/songmaker.js         16-step sequencer, synths and WAV encoder
js/store.js             seed stations/tracks/transitions + state helpers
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
| No sound when pressing play | Browsers require a click first; press the big lime Play button. Check the volume slider and your system output. |
| Song Maker has no sound | Press **Play loop** once more; browsers sometimes suspend audio until a second gesture. Check that at least one step is active. |
| Overlay transition does not start early when previewing locally | Your local server may not support Range requests. Use `npx serve .`; GitHub Pages is fine. |
| Microphone recording is blocked | Recording needs `https://` (GitHub Pages) or `localhost`, plus mic permission. Allow it in the browser’s site settings, or upload an audio file instead. |
| GitHub Pages shows 404 | Wait 2–3 minutes, confirm **Settings → Pages** says `main / (root)`, and confirm `index.html` is at the repository root (not inside another folder). |
| Git push returns 403/404 | The token is expired, belongs to the wrong account, or lacks **Contents: Read and write** for this repository. Create a new fine-grained token for this repo. |
| My uploaded song is missing on another device | Uploads live in the browser that added them. To publish a song for everyone, add its audio file to `demo/audio` and register it in `js/store.js` (see section 3). |
| A station shows 0 tracks after I deleted songs | Add songs from the library with **Add songs**, or upload new ones. |

---

Made for your airwaves. Replace the demo audio whenever you are ready.
