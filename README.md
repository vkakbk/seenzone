# Seenzone

Find any film or show, keep track of what you've seen, review it, and talk about it in live chat rooms. Acts 1 to 3 are built. See [docs/decisions.md](docs/decisions.md).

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
- `npx supabase stop` stops the database and keeps its data.
