# BUENAS CSR Portal

Telemarketing portal + phone dialer for the BUENAS CSR team.
One static file (`index.html`). No login, no server, no Firebase.

- **Portal** (`index.html`): submissions, My numbers, Allotment, Users, Summary, Activity.
- **Dialer** (`index.html#dialer`): pick your name, tap a number to call (+63).

## Put it online (GitHub Pages)
1. Upload `index.html` (and `.nojekyll`) to the repo.
2. Repo → **Settings → Pages** → Source: **Deploy from a branch** → `main` / `/ (root)` → Save.
3. Open `https://<username>.github.io/<repo-name>/` (portal) or add `#dialer` at the end (phone dialer).

## Important: where the data is saved
Data is saved **in the browser of each device** (localStorage).
- Each phone/computer keeps its own copy. Data is **not shared** between devices.
- Clearing browser data deletes it. Use **Export** in Submissions to keep a backup.
- To give numbers to a staff member, open the site on **their** phone and add their numbers there
  (Allotment → Add numbers, or Import CSV).
