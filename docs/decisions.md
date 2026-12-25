# Seenzone decisions

The full plan is the "Seenzone Build Plan" artifact. This file records what was decided after it.

## Decided 25 December 2026

| Topic | Decision | Act |
| --- | --- | --- |
| Where it runs | Local only for Act 1. No cloud accounts. | 1 |
| Film and TV data | TMDB for both. TVDB only if TMDB's episode data proves weak. | 1 |
| TV tracking | By episode, from the start. | 1 |
| Region filter | Hot or latest films in cinemas in a chosen region. | 1 |
| Minimum age | 18 for now, until a lawyer checks it. | 1 |
| Spoilers | Blurred until tapped, like Reddit. Used on unseen episodes now, reviews next. | 1, 2 |
| Room language | English only at first. Store a language on each room so others can be added. | 3 |
| Opening rooms | Opens at an adjustable number of requests (10 to start), or when a superadmin clicks to open it. | 3 |
| Seen status | Self-declared. It triggers a spoiler warning and is not a lock. | 3 |

## Still open

- Is the Seenzone name free?
- Who is the first audience?
- Whether it ever earns. Until TMDB agrees in writing, it must not (see below).

## Before going online

- TMDB data can't be cached for more than 6 months. `titles.refreshed_at` tracks this, but nothing refreshes old rows yet.
- Sign-in requests all reach Supabase from the site's own address, so its per-address limits would be shared by everyone. Add per-visitor limits.
- `supabase/config.jsonc` has raised limits for local testing. Don't copy them to a live project.
- Block disposable email addresses (planned for Act 2).

## Non-commercial rule

Seenzone uses TMDB's free Developer plan, which is for personal, non-commercial use only. So: no ads, payments, subscriptions, donations, sponsorships, affiliate links or selling data. The "Making money" stage in the build plan is on hold. Get TMDB's written approval before changing any of this, and check with them before a public launch.

## Private preview on Vercel

A browse-only copy (`SEENZONE_BROWSE_ONLY=1`, no database) runs on Vercel behind a Vercel login. It isn't connected to GitHub, so updates are deployed by hand. Vercel's login lock did not cover the project's short production address, so that address was removed. After every deploy, open each address while signed out and confirm it asks for a login.

## Act 2: reviews

| Topic | Decision |
| --- | --- |
| Who can review | Anyone who marked the film, or at least one episode of the season, as seen. One review per film or season, and it can be edited. |
| Spoilers | Select words to hide them, or mark the whole review. Moderators can mark one too, and the author can't undo that. |
| Swearing | Allowed. Slurs, threats, links and contact details wait for a moderator. The filter reads English only. |
| New accounts | For the first 24 hours, votes don't count and limits are a third of normal. |
| Limits | 10 review saves an hour, 60 votes per 10 minutes, 15 reports an hour. |
| Vote brigades | A score is hidden and sent to a moderator when, within 10 minutes, 10 votes go one way and half are from accounts under a week old, or 25 downvotes arrive from anyone. |
| Throwaway emails | Refused, using a public list of about 12,700 domains from December 2026. It needs refreshing now and then. |

The numbers for new accounts and brigades are in the `moderation_settings` table. Moderators can't ban from the site yet; that comes with the dashboard in Act 4. Slow brigades, spread over hours or using older accounts, aren't caught.
