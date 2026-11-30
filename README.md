# The App Shelf

A free website for sharing apps: web apps that play in the browser, and Windows downloads.
Visitors can browse by category (Games, Utilities, Other), rate apps 1 to 5 stars, and tip in crypto.

It's a plain static website (no server). It runs on **GitHub Pages** for free.

| Page | What it is |
|---|---|
| `index.html` | The app catalog |
| `app.html?id=…` | One app's page: launch/download, rating, details |
| `donate.html` | Crypto wallet addresses with QR codes |
| `admin.html` | Where you add, edit, and remove apps (only works with your key) |
| `config.js` | **Site settings:** name, wallet addresses, ratings keys |
| `data/apps.json` | The list of apps (the admin page edits this for you) |

---

## 1. Put the site online (one time)

1. On GitHub, open the repo → **Settings** → **General** → scroll to "Danger Zone" → **Change visibility** → **Public**.
   (Free GitHub Pages needs a public repo. Your apps are free anyway.)
2. **Settings** → **Pages** → under "Build and deployment" choose **Deploy from a branch**, branch **main**, folder **/ (root)** → **Save**.
3. Wait a minute. Your site is at `https://himynameisjohnnyk.github.io/app-shelf/`.

## 2. Make your admin key (one time)

The admin page saves changes straight into your GitHub repo, so it needs a key.

1. Go to <https://github.com/settings/personal-access-tokens/new> (a "fine-grained token").
2. Name: `App Shelf admin`. Expiration: pick 1 year (you'll make a new one when it runs out).
3. **Repository access** → **Only select repositories** → pick `app-shelf`.
4. **Permissions** → **Repository permissions** → **Contents** → **Read and write**.
5. Click **Generate token** and copy it (it starts with `github_pat_`).
6. Open `…/app-shelf/admin.html`, paste the token, and click **Sign in**.

Keep the token private. Anyone who has it can change your site. If it leaks, delete it on that same GitHub page and make a new one.

## 3. Add an app

On `admin.html` click **+ Add app**, fill in the form, and click **Save and publish**.

- **Web app:** pick the folder that has your `index.html` in it. The whole folder gets uploaded.
- **Platforms:** tick every platform the app runs on (Web, Desktop, Android / Samsung, iPhone / iPad). Visitors can filter by these.
- **Android apps:** upload the `.apk` file like any other download.
- **iPhone apps:** Apple doesn't allow installing from a file, so paste your App Store or TestFlight link into "paste a download link".
- **Download:** pick the installer or zip (up to 2 GB). It's stored in GitHub Releases, which is free.
  If the upload ever fails, upload the file on GitHub yourself (repo → **Releases** → **Draft a new release** → attach the file → **Publish**),
  then right-click the file → copy link, and paste it into "paste a download link".

The site updates about a minute after you save.

## 4. Add your crypto addresses

Open `config.js` on GitHub (click the file → pencil icon ✏️), paste each wallet address between the quotes, and click **Commit changes**.
Coins with an empty address are hidden from the Donate page.

Double-check each address. A typo sends money to the wrong place, and crypto can't be refunded.

## 5. Turn on star ratings

Ratings are stored in a free **Supabase** database.

1. Sign up at <https://supabase.com> (free plan) → **New project**. Pick any name and password.
2. When it's ready, open **SQL Editor**, paste everything from `supabase-setup.sql`, and click **Run**.
3. Go to **Project Settings** → **API**. Copy the **Project URL** and the **anon public** key.
4. Paste them into `config.js` under `supabase:` and commit.

The anon key is meant to be public, so it's safe in `config.js`. Visitors can only add or change their own rating (one per app per browser) and read the averages.

Note: Supabase pauses free projects after 7 days with no visitors. If ratings stop working, log in and click **Restore project**.

## Change the site name

Edit `name:` and `tagline:` in `config.js`. If you rename the repo, also update `repo:` in `config.js`.
