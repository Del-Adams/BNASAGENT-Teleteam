# BUENAS CSR Portal (Railway)

One website for the admin portal and the agents' phone dialer.
The admin uploads numbers once; each agent signs in on their phone with their name + PIN and sees only their own numbers.
Calls the agents log show up in the admin portal within a few seconds.

## Files
| File | What it is |
|---|---|
| `server.js` | The server (website + data) |
| `package.json`, `package-lock.json` | Tells Railway what to install |
| `public/index.html` | The portal and the dialer |
| `public/rail.js` | Sign-in screen and data sync |

Never upload the CSV/Excel files with customer numbers to GitHub.

## Setup (one time, about 10 minutes)

### 1. Put the files on GitHub
1. In your repo, upload `server.js`, `package.json`, `package-lock.json`, `README.md` and the whole `public` folder
   (Add file → Upload files → drag the files **and** the `public` folder → Commit changes).
2. Delete the old `index.html` at the top level of the repo if it is still there.
3. Turn off GitHub Pages (Settings → Pages → Unpublish), because the site now runs on Railway.

### 2. Create the Railway project
1. Go to https://railway.com → **New Project** → **Deploy from GitHub repo** → pick your repo.
2. In the same project click **+ Create** (or **+ New**) → **Database** → **PostgreSQL**.
3. Click your website service (not Postgres) → **Variables** → add:
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}`
   - `ADMIN_PASSWORD` = a strong password only you know
4. Website service → **Settings** → **Networking** → **Generate Domain**.
   You get a link like `https://something.up.railway.app`.

### 3. First use
1. Open the link → **I am the admin** → type your `ADMIN_PASSWORD`.
2. **Allotment → + Add numbers** → upload `1 Day Retention.csv`, then `3 Days Retention.csv`, then `7 Days Retention.csv`.
   Tick the staff who should get them (or keep everyone ticked to split evenly).
3. In **Allotment**, click **Set PIN** next to each agent and give them their PIN.
4. Agents open the same link on their phone, choose their name, type their PIN. Their numbers are there.

Change a PIN any time (Allotment → Change). The agent is signed out and needs the new PIN.

## Notes
- Railway charges by usage (check your plan on railway.com). This app is small and uses very little.
- Back up: Submissions → Export (CSV).
- Without `DATABASE_URL` the server saves to `data.json` (only for trying it on a computer: `npm install` then `ADMIN_PASSWORD=test npm start`).
