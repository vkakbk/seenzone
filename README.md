# Seenzone

Find any film or show, keep track of what you've seen, review it, and talk about it in live chat rooms. Acts 1 to 4 are built. See [docs/decisions.md](docs/decisions.md).

## Run it

You need Node.js 24 and Docker Desktop.

1. `npm install`
2. `npm run setup` starts the local database and creates `.env.local`.
3. Paste your TMDB **API read access token** after `TMDB_ACCESS_TOKEN=` in `.env.local`. It's in your TMDB account under Settings, API.
4. `npm run dev`, then open http://localhost:3100

Sign-in codes arrive in the local test inbox: http://127.0.0.1:57724

## Other commands

- `npm run make-superadmin -- yourname` makes an existing account a superadmin, who can moderate at `/mod` and open chat rooms with one click.
- `npx supabase db reset` wipes the local database, including the accounts the tests leave behind.
- `npm test` checks the filters, the database rules, and a chat room with 50 people talking at once.
- `npm run test:site` checks the site in a browser, using made-up titles. Run `npx playwright install chromium` once first.
- `npm run backup` copies the database to `backups/` and tests the copy. After it, `-- schedule` does this every day on Windows, `-- unschedule` stops that, `-- check <file>` tests an older copy, and `-- restore <file> --yes` puts one back.
- `npm run backup -- away <folder>` also puts a locked copy of each backup in a synced folder or on another disk, and shows a recovery code. `-- unlock <file> <code>` opens one.
- `npm run live` checks the online site's settings against `supabase/live-settings.jsonc`. See "Before going online" in the decisions.
- `npm run crowd` times the database with 5,000 pretend people, in a separate database it deletes afterwards.
- `npm run speed` times the main pages on a pretend slow phone. Start the site first with `npm run build` and `npm start`.
- `npx supabase stop` stops the database and keeps its data.
