<div align="center">

<img src="public/grademate_logo.png" alt="GradeMate" width="120" />

# GradeMate

**A faster, friendlier grade dashboard for Frisco ISD students: a modern front end over Home Access Center, with GPA projection, transcript view, and a public REST API.**

[**Live Demo**](https://grademate.tanushchauhan.com/) · [API](#api) · [Run Locally](#run-locally)

`Next.js 14` · `React 18` · `Tailwind CSS` · `TanStack Query` · `Cheerio` · `Node-RSA`

<img src="screenshots/3.png" alt="GradeMate dashboard showing per-course grades" width="820" />

</div>

---

## What it does

Home Access Center (HAC) is the grade portal Frisco ISD students are stuck with. It's slow, hard to read on a phone, and won't tell you the one thing you actually want to know: *what happens to my GPA if I get an 88 on this test?*

GradeMate logs into HAC on your behalf, scrapes your grades, and gives you:

- **Per-course grades at a glance**, with assignment-level breakdowns and category weights
- **GPA projection**, weighted and unweighted, computed against Frisco ISD's official course-weight catalog
- **Transcript view** across all marking periods
- **Schedule and calendar** pulled from HAC
- **A REST API** (`/api/hac/v2`) that backs both the web app and the GradeMate mobile app

> **Try it without an account:** the [live demo](https://grademate.tanushchauhan.com/) accepts username `demo` / password `Demo@8790`.

## How it works

There's no official HAC API, so GradeMate authenticates as a real user and parses the HTML.

The **v1** API (`/api/hac/courses`) did this with Puppeteer, launching a headless Chrome instance per request to drive the login form. It worked, but a browser per request is heavy and slow.

The **v2** API (`/api/hac/v2/*`) replaces that entirely. It holds an `axios` session with a `tough-cookie` jar, posts the login form directly with the extracted `__RequestVerificationToken`, and parses responses with `cheerio`. No browser process, no page rendering, just HTTP and HTML parsing.

```
v1   request → launch headless Chrome → render login → scrape DOM → close browser
v2   request → axios session + cookie jar → POST login form → cheerio parse
```

v2 also splits the single monolithic v1 endpoint into focused routes (`classes`, `transcript`, `schedule`, `gpa`, `studentinfo`), so a client fetches only what it needs.

### Measured

| Metric | Value |
|---|---|
| v2 endpoint response, local | **2-7 ms** |
| v2 endpoint response, production | **115-236 ms** |
| Cold `next build` | ~11 s |
| First Load JS (dashboard) | 162 kB |

<sub>Endpoint timings are measured against the demo account, which is served from fixture data, so they reflect the routing and serialization path rather than live HAC scraping. A like-for-like v1-vs-v2 benchmark on a real HAC account is still to be published.</sub>

## API

Base URL: `https://grademate.tanushchauhan.com/api/hac/v2`

Every endpoint accepts both `GET` and `POST`.

### Authentication

Credentials are accepted three ways, in order of preference:

```bash
# 1. Authorization header (preferred)
curl -u demo:demo https://grademate.tanushchauhan.com/api/hac/v2/classes

# 2. JSON POST body
curl -X POST https://grademate.tanushchauhan.com/api/hac/v2/classes \
  -H "Content-Type: application/json" \
  -d '{"username":"demo","password":"demo"}'

# 3. Query parameters (DEPRECATED)
curl "https://grademate.tanushchauhan.com/api/hac/v2/classes?username=demo&password=demo"
```

> **Method 3 is deprecated.** Credentials in a URL end up in server access logs, proxy and CDN logs, browser history, and `Referer` headers. It still works so that already-shipped clients keep running, and responses served that way carry a `Deprecation: true` header. Once your clients have migrated, set `ALLOW_LEGACY_QUERY_AUTH=false` to reject it outright.

### Endpoints

| Endpoint | Extra params | Returns |
|---|---|---|
| `/` | none | Service status and supported auth methods |
| `/classes` | none | Current courses, grades, assignments |
| `/otherclasses` | `mp` | Courses for a specific marking period |
| `/transcript` | none | Full transcript |
| `/schedule` | none | Class schedule |
| `/gpa` | none | Weighted + unweighted GPA |
| `/studentinfo` | none | Student profile |

`mp` is the marking period, an integer from `1` to `4`, sent as a query param or a JSON body field. Requests missing it return `400`.

The demo account for **v2** is `demo` / `demo` (note: this differs from the web app's demo login, which uses `Demo@8790`).

## Run Locally

**Requirements:** Node.js ≥ 18.17 (see `.nvmrc`).

### 1. Clone and install

```bash
git clone https://github.com/tanushchauhan/GradeMate.git
cd GradeMate
npm install
```

> `npm install` also downloads a Chromium binary (~150 MB) into `~/.cache/puppeteer`, because the legacy v1 API still uses Puppeteer. This is expected and only needed for the v1 route.

### 2. Set up environment variables (required)

**The app will build and start without this step, but nobody will be able to log in.** Sign-in fails with `Cannot read properties of undefined (reading 'keyByteLength')`.

GradeMate needs an RSA key pair to encrypt HAC credentials between the browser and the server:

| Variable | Purpose |
|---|---|
| `PUBKEY` | RSA public key. Encrypts credentials in the browser |
| `PRIKEY` | RSA private key. Decrypts them in the API route |

Generate a pair and write your `.env` in one command:

```bash
node -e "const R=require('node-rsa');const k=new R({b:2048});\
require('fs').writeFileSync('.env',\
'PUBKEY=\"'+k.exportKey('public').replace(/\n/g,'\\\\n')+'\"\n'+\
'PRIKEY=\"'+k.exportKey('private').replace(/\n/g,'\\\\n')+'\"\n')"
```

> **Careful:** a PEM key is multi-line, but it must be stored on a **single line with literal `\n` escapes inside double quotes**, or it will not parse and login will fail with no useful error. The command above handles this. See `.env.example`.

`.env` is gitignored. Never commit it: it contains your private key.

### 3. Run

```bash
npm run dev     # development, hot reload, http://localhost:3000
```

Or build and serve a production bundle:

```bash
npm run build
npm start
```

Then open [http://localhost:3000](http://localhost:3000) and sign in with `demo` / `Demo@8790`.

## Screenshots

<details>
<summary>Landing page, dashboard, transcript, and more</summary>

<br />

| | |
|---|---|
| ![Landing page](screenshots/1.png) | ![Features](screenshots/2.png) |
| ![Dashboard](screenshots/3.png) | ![Course detail](screenshots/4.png) |
| ![Assignments](screenshots/5.png) | ![GPA](screenshots/6.png) |
| ![Transcript](screenshots/7.png) | ![Schedule](screenshots/8.png) |

</details>

## Credits

The landing page started from the open-source [Startup Next.js template](https://github.com/NextJSTemplates/startup-nextjs). The HAC scraping layer, API, dashboard, and GPA engine are original work.

## Author

[@tanushchauhan](https://www.github.com/tanushchauhan)

## License

[MIT](LICENSE)
