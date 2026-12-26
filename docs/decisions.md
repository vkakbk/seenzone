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

In this order:

1. Create the online database project. Put `SUPABASE_ACCESS_TOKEN`, `LIVE_PROJECT_REF` and `LIVE_SITE_URL` in `.env.live`, which git ignores.
2. Add the database changes with `npx supabase link`, then `npx supabase db push`. **Never run `supabase config push`.** It would copy this computer's loose test limits online.
3. Connect an email service in Supabase, under Authentication, Emails. Without one, only the project's own team gets codes.
4. Run `npm run live -- apply --yes` to set the strict limits, 8-digit codes and private chat channels from `supabase/live-settings.jsonc`.
5. Turn on invite only (Moderate, Invites) before anyone else can reach the site. It's off by default. Turn on encrypted-only database connections too.
6. On the web host, set the three `SUPABASE_` values, the TMDB token, `SITE_URL` (the full address, for link previews), `CONTACT_EMAIL`, `COMPLAINTS_NAME` (the person who answers complaints) and `ALERT_WEBHOOK`. Leave `SEENZONE_LISTED` out until the site opens to everyone: it lets search engines in when it's `1`. Rebuild after changing any of them. Turn on the "daily" schedule if it isn't on already.
7. Add a firewall rule for each visitor: 300 requests a minute to `/search`, `/browse`, `/tonight` and `/credits`.
8. Have an outside uptime service open `/health` every 5 minutes.
9. Decide on database backups. Supabase's free plan doesn't provide any to download.
10. Run `npm run live` until nothing says FIX.
11. Have about 50 people, or 50 pretend ones, talk in one room on the real service before inviting anyone.

`npm run live` only reads. It has been tested against a pretend Supabase, not a real one.

## Ready for hosting

- **Limits for each visitor** are counted in the database: 10 codes per 15 minutes and 40 a day, and 20 guesses per 15 minutes. One email address can be sent 10 codes an hour and tried 40 times per 15 minutes, whoever is asking. People on one phone network can share an address, so these are higher than one person needs.
- **Pages that ask TMDB** allow 240 a minute for each visitor, and typing in the search box another 240. Each server counts in its own memory, so the firewall rule above is the firm limit.
- **Visitors are told apart** by the last address in `x-forwarded-for`. Vercel fills that in itself. Behind any other host, check that visitors can't write it.
- **Codes have 8 digits,** not 6, which makes guessing one 100 times harder.
- **Asking for a code twice in a minute** used to be refused only when the address had an account, which gave away who's a member. Now both look the same.
- **Problems** are listed for admins at `/mod?show=problems`. The same one is listed once, with a count. Emails, addresses and codes are taken out first.
- **Alerts** go to `ALERT_WEBHOOK` (Discord, Slack, or plain text for something like ntfy): once when a problem is new, once a day while it goes on, and again if it comes back after being ticked off. They say where, not what. Reports from browsers never set one off, because anyone could send them.
- **The daily job** is `/daily`, set up in `vercel.json` for 3 am in India. The database refuses a second run within 6 hours, so calling it by hand does no harm. `/health` fails if it hasn't finished for 50 hours.

## Lighter rooms

- **Why:** Supabase's free plan allows 100 live updates a second, averaged over a minute, and counts each one once for every person who gets it. In a room of 50 that's two a second. Past it, people are cut off and have to reconnect.
- **Messages, edits and removals** still go out at once. **Small news** (reactions, poll votes, who's here, who's typing, who's watching along) is saved up and sent together as one update called `news`.
- **Up to 10 people** there's no waiting. After that the gap is a twentieth of a second for each person, so 2.5 seconds for 50. That caps small news at about 20 updates a second for any one room, whatever people do. Your own reactions still show at once to you.
- **No timer runs.** What's left over goes with the next reaction, or when any open page next asks about its room, which each does twice a minute.
- **"Someone is typing"** isn't sent in rooms of more than 20, where somebody always is.
- **A tab nobody has looked at for 5 minutes** stops listening, and catches up when they come back.
- **While the live connection is down,** the page asks for new messages every 10 seconds instead of 30.
- **What this doesn't fix:** messages themselves. 50 people sending 60 a minute between them is 50 updates a second. Several full rooms at once need the paid plan.

## Terms and complaints

- **`/terms`** is in plain words, and not checked by a lawyer. It doesn't say which country's law applies.
- **`/complaint`** is for anyone, with or without an account: 5 a day each. The reply goes on a private page whose address only they have, so the site doesn't need to send emails. An email address is optional.
- **Time to answer:** 24 hours for something private, a threat, someone pretending to be them, or someone under 18. 7 days for the rest. These follow what's been reported about India's rules, which a lawyer should confirm.
- **Admins and superadmins only** see them, under Moderate, Complaints. The answer can't be changed once it's sent. Nothing goes in the moderation log, because it can't be edited.
- **Alerts:** one when a complaint comes in, unless another did in the last 10 minutes, and one a day from the daily job while any has less than a day left.
- **To ask a lawyer:** India's rules may also want removed posts and sign-up details kept for 180 days. Seenzone erases them as soon as someone deletes their account.

## A year for moderation records

- **The daily job deletes** log entries after a year, strikes after a year, and mutes, bans, reports, appeals and complaints a year after they end or are answered. Also what a message said before it was edited, and messages their author deleted that were kept only because of a report.
- **A ban still running stays,** with its strike and appeal. So does the answer to an appeal about something that's still removed, because it can only be appealed once.
- **The log still can't be edited,** and the database refuses to delete anything in it that's under a year old, whoever asks.
- **On this computer** nothing is deleted, because the daily job only runs online.

## Links in chats, and search engines

- **A pasted link** shows the film's name, year, picture and description. A review's words stay out, because they could give the story away. A room shows which film it's about and nothing said inside.
- **Search engines are asked to stay away** on every page until `SEENZONE_LISTED` is `1`. `robots.txt` doesn't close anything before then, because a search engine that can't open a page can't read that it shouldn't list it.
- **Once listed,** search, Tonight, filtered Browse pages, accounts and moderation stay closed. Profiles, lists and rooms are never listed.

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

The numbers for new accounts and brigades are in the `moderation_settings` table. Slow brigades, spread over hours or using older accounts, aren't caught.

## Act 3: chat rooms

| Topic | Decision |
| --- | --- |
| Opening | A room opens by itself at 10 asks from people who've marked the film or episode as seen. A superadmin can open any room with one click. |
| Being told | Everyone who asked sees a number next to "Rooms" at the top. No emails are sent. |
| TV | One room per episode. |
| Joining | Anyone signed in. People who haven't seen it get a full-screen spoiler warning first, and the database refuses to show them messages until they accept. |
| Going quiet | After 72 hours without a message a room is read-only. Ten new asks reopen it. |
| Messages | Text only, up to 500 characters. Slurs, threats, links and contact details wait for a moderator. Accounts under a day old can't post links at all. |
| Slow mode | Always at least 2 seconds between one person's messages, which the message box waits out itself. Moderators can raise it per room. |
| Limits | 30 messages a minute, a third of that for new accounts. |
| Blocking | Hides someone's chat messages from you. It doesn't hide their reviews. |
| Muting | One hour or one day, in every room. Moderators can't be muted. |
| Off switches | Moderators can lock (read-only) or close a room. Admins and superadmins can switch every room off at once at `/mod?show=rooms`. |
| Delivery | Messages are saved first, then sent to everyone listening. Browsers can listen but can't send directly. Every 30 seconds each browser also checks for anything it missed. |

Asks needed, quiet hours and the starting slow mode are in the `moderation_settings` table. Rooms have a language column, always English for now.

The 50-person test runs 50 separate connections against the local database and message service. It hasn't been tried on hosted Supabase, whose free plan has its own limits on connections and messages. Check those before going online.

## Act 4: closed beta

| Topic | Decision |
| --- | --- |
| Rules | Seven short rules at `/rules`, linked from the footer and the join form. Minimum age is 18. |
| Strikes | A warning, then 1 day, then 7 days, then for good. A strike counts for 90 days. The person sees the rule, the note and what they wrote. |
| Straight bans | Admins and superadmins only: 1, 7 or 30 days, or for good. |
| Banned people | Can sign in, look around and appeal. They can't post, vote, ask, report, mark titles or enter rooms. |
| Appeals | One per strike, ban or removed review, and the answer is final. Whoever made the decision can't judge the appeal, except the superadmin, who may be the only one here. Accepting a strike appeal also ends the ban that came with it. |
| Being told | A number next to your username, and a bar across the top while banned. No emails. |
| Roles | Only a superadmin can change roles, and only from the site up to admin. Moderators handle reports, strikes and appeals. Admins can also ban, undo penalties, make invites, choose featured titles and switch rooms off. |
| Staff | Can't act on themselves or each other. Only a superadmin can. Someone banned loses their moderator powers at once. |
| Log | Everything staff do, with names, at `/mod?show=log`. It can't be edited. It leaves out what people wrote. |
| Invites | Each code has a number of uses and lasts 30 days. The database refuses sign-ups without one while invite only is on. A use is spent when the code email is asked for, not when it's typed in. |
| Big releases | Up to two titles at the top of the home page. |
| Measuring the beta | The dashboard counts rooms that opened from asks against rooms opened by hand. |

Act 4's finish line, "rooms fill without us begging anyone", needs real people. It can't be tested on one computer.

## New look, and what came with it

| Topic | Decision |
| --- | --- |
| Look | Near-black navy, so posters bring the colour. Yellow is for the main button, ticks and stars. Only the name keeps the poster lettering. |
| Home | One big title (the one staff feature, or else the week's top film), then rows. The full catalogue and its filters are at `/browse`. |
| Trending rooms | Open rooms ordered by how many people talked in the last 24 hours, then by messages, so one person can't talk a room to the top. Below them, titles trending worldwide on TMDB and how close each film's room is. |
| Chat on the home page | Never quoted, because it could spoil the film. Only counts are shown. |
| Country | Set by the visitor and kept in a cookie. Before that, the host's guess, then India. It decides "in cinemas" and "where to watch". |
| Trailers | TMDB supplies the YouTube video, so no YouTube key is needed. It plays in YouTube's own player, which isn't loaded until someone presses play. |
| Cast and crew | Everyone TMDB lists, once per department with all their jobs. No photo means initials. |
| Where to watch | From JustWatch through TMDB, which must be credited. TMDB gives one page per country rather than a link per service, so a service links straight to the title only when the title's official page is on that service. |

## Privacy and contact

`/privacy` lists what the database really stores, so update it whenever that changes. `/contact` shows the address in `CONTACT_EMAIL`, read when the site is built.

Still to do before a public launch:

- Set `CONTACT_EMAIL`.
- Name the person who answers complaints, in `COMPLAINTS_NAME`.
- Check the page against where the database ends up being hosted, and against the privacy law that applies.

## Account controls and star ratings

- **Deleting an account** erases what the person wrote and did, and empties the profile under a random name. Strikes, bans and staff decisions keep pointing at that shell. Erasing is logged by record number only. Older log entries stay until they're a year old.
- **Banned people** can still download and delete. A SHA-256 fingerprint of their address is kept until the ban ends, so deleting isn't a way around a ban. They can't change their name or email first.
- **The only superadmin can't delete their account.**
- **Usernames** change once every 30 days (`rename_days`). The old name is held for the same time, and moderators see past names.
- **Changing email** needs a code from both inboxes. If the new address already has an account we don't say so.
- **Ratings** run from 1 to 10 so they compare with TMDB. A film gets one, a show gets one per season. You must have marked it as seen, and unmarking everything removes the rating.
- **Seenzone's score** appears after 5 people (`ratings_to_show`). Each person counts once. Accounts under a day old and banned accounts don't count.

## Profiles, favourites and "want to watch"

- **Pictures** are either a letter on one of 8 colours, or the poster of one of your favourites. No uploads: every uploaded photo would need checking.
- **Always public:** username, colour or picture, joining date, favourites, visible reviews with their rating. **Only if you switch it on:** the seen list, the numbers and all ratings. Off by default.
- **Six favourites**, chosen from things you've seen. Unmarking a title drops it from favourites.
- **"Seen this year"** goes by the day a film was watched.
- **Want to watch** is private to you. Marking a title as seen takes it off. Things that aren't out yet can go on it. Limit 2,000.
- Profile pages ask search engines not to list them.

## People pages and search as you type

- **A person's page** groups everything they've done by kind of work, newest first, with their main line of work on top. Appearances as themselves get their own tab. Anything TMDB marks as adult is left out.
- **"You've seen 3 of 65"** counts every listed title once, including appearances as themselves.
- **Suggestions** come from our own server, so TMDB never sees who is typing. They start at two letters, after a 0.18 second pause. Enter still searches for exactly what was typed.
- **Search results** put people or titles first depending on which the best match is.

## Livelier rooms and finishing touches

- **Reactions** are six fixed emoji, shown as counts. Nobody sees who reacted, so there's no pile-on to watch.
- **Replies** quote one message from the same room. If that message is removed, erased or from someone you blocked, the quote says "A message that isn't here any more".
- **"3 people here now"** is counted on the server, once per person, from anyone seen in the last 75 seconds. The notes behind it are cleared after about 10 minutes, and names are never shown.
- **Emails** use the site's colours and carry the code only: no links, no tracking pictures.
- **Home screen app:** it can be installed where the site has https. Offline shows one plain page and nothing else is stored, so nothing private stays on a shared phone.
- **Accessibility:** the browser tests run axe over every page at phone and desktop size, and walk the main pages by keyboard.

## Buttons, rows and hover

- **Sideways rows** all use `components/shelf.tsx`: no scroll bar, and a round arrow on the tile at each edge while there's more that way. The row keeps 12px spare all round, because a scrolling row cuts off anything that sticks out.
- **The picture behind a title** takes its size from the window alone, never from what is written over it, so it does not zoom or shift when a rating or a date appears.
- **After marking something seen**, the way to its room is a message floating over the page (`components/after-seen.tsx`), not a box in the row of buttons. It leaves by itself after 12 seconds, but not while the mouse or keyboard is on it, and the same choice stays on the page.
- **Scroll bars** are slim and in our colours everywhere. Firefox only lets us choose the colours.
- **Links that stand alone are buttons.** Underlined links are kept for words inside a sentence, names and titles.
- **Hover:** a tile lifts and gets a yellow ring, buttons and menu lines lighten, and text links turn yellow. Nothing lifts on touch screens, and nothing animates if the device asks for less motion.

## Bringing in a history

- **Letterboxd and IMDb.** Letterboxd's whole .zip, or IMDb's .csv files. The browser reads the file; only titles, years, ratings and dates reach the server, 25 at a time.
- **Nothing is saved until you've checked it.** Same name and a year at most one apart counts as sure. Anything else is listed on its own, unticked.
- **What you already have always wins:** no rating, date or entry is overwritten, so bringing the same file in twice changes nothing.
- **Dates:** the day you watched it if the file has it, otherwise the day you logged or rated it. With neither, it has no date.
- **Shows:** IMDb's rating for a whole show doesn't say which episodes were watched, so those are listed for you to mark yourself. Single rated episodes are marked as seen.
- **Reviews aren't brought in.** They'd skip the rule that a review is written here, and flood the word filter.
- **Limits:** 5,000 titles a file, 600 batches an hour.

## Watch dates and the diary

- **The day** is today when you mark something, by your own clock. You can change it, or say you don't remember, which leaves it out of the diary and the year in review.
- **Watching again** adds another day. It doesn't change your rating, your review or how many films you've seen, but it does add to your hours.
- **Shows** have one control for a whole season, because setting every episode by hand would take ages. Marking episodes as you go still gives each its own day.
- **Unmarking** also removes the other days, after asking.
- **Letterboxd's diary** brings every day you logged a film.
- **Private.** Nobody else sees your dates.

## Suggestions

- **Based on** favourites (which count most) and anything rated 8 or more, using TMDB's "similar" lists. Titles that several of them point to come first. Nothing is worked out from other people's lists.
- **Left out:** what you've seen or already want.
- **"Not for me"** was taken off for now (26 December 2026), as it wasn't useful. The database part (`not_for_me`, `skip_title`, `my_skips`) is still there but nothing on the site uses it.
- **The home page** shows one row, "Because you liked…", with a different favourite each day. The full list is under My list, For you.

## What should I watch tonight?

- **The order:** your want list first (up to 4), then suggestions from what you like, then popular titles rated 6.8 or more. Each pick says why it's there.
- **"Have it" means** it's part of a subscription or free in your country. To rent or buy doesn't count.
- **Services** are the 20 biggest in your country, without shops and channels sold inside other services. Your choice stays in a cookie, so it works without an account and in Browse.
- **"Show me something else"** changes the number in the address, so going back shows the same picks.
- At most 30 titles from each source are looked up, so a long want list doesn't mean hundreds of questions to TMDB.
- Works in the browse-only preview too, without the personal parts.

## Browse filters

- **Streaming on, length, and hide what I've seen.** They're off with "In cinemas in", because a film in cinemas isn't streaming.
- **Hiding** joins three of TMDB's pages into one, so a page doesn't come out nearly empty.

## Pick together

- **Both must follow each other, and both must say yes.** Want lists are private, so nothing is shared by default.
- **Only the overlap shows.** Neither person sees the rest of the other's list, not even how long it is.
- **Saying no is silent**, and so is stopping. Being asked again after a no doesn't ring a second time.
- Unfollowing, removing a follower, blocking and deleting an account all end it. This hangs off the follow itself being removed, so no path can miss it.
- "Pick another" goes through every title once before it repeats, and both people see the same order.

## Polls in rooms

- **A poll is a chat message with 2 to 4 choices.** So holding, reporting, removing, blocking, replying and account deletion all work the way they do for messages. Moderators see the choices as well as the question.
- **Only people who've marked it as seen** can start one or vote. People who came in past the spoiler warning can watch the result.
- One vote each, changeable, open for a day. Five polls an hour each.
- **How it's going is hidden until you vote**, so early votes don't sway later ones.
- Votes are counted without names, to everyone including moderators.

## From "seen" to the room

- **Right after marking a film or episode as seen**, a box on the spot leads to its room, or says how many more people are needed and offers to ask. Marking a whole season points at its last episode.
- **"For what you've seen"** at the top of Rooms, and first in the row on the home page: open rooms, then the ones closest to opening. Rooms you've already asked for stay in their own list.

## Watch together

- **A shared countdown, then a shared clock.** Everyone presses play on their own screen when it reaches zero. Nothing is played, streamed or linked, so there's no licence to worry about.
- **Anyone in an open room can start one,** 2 to 15 minutes ahead, one at a time per room. Room nights are the obvious moment for it.
- **Messages from people who are in say how far into it they were sent,** like "42 min in". That stays on the message, so somebody watching next month can follow along. People who aren't in get no minute, because it would be wrong.
- **Whoever started it can pause, carry on and end it for everyone.** Moderators can too. If they leave, it ends by itself.
- **The clock is the server's,** corrected for the difference on each device, so phones that are a few seconds out still agree.
- The length comes from TMDB. It closes 15 minutes after the credits, after 4 hours if TMDB doesn't give a length, or after 3 hours on pause.
- Only a count of who's in is shown, plus who started it. Who took part is deleted within a couple of days, the next time anyone starts one.

## Someone is typing

- **Never by name,** like "3 people here now". Each open page makes up a random word for itself, so a page can tell its own typing from others' and count two people as two.
- It's sent at most once every 3 seconds each, only from people in the room who are allowed to talk, and it fades after 6 seconds. Not in rooms of more than 20. What's being typed is never sent.

## Where you left off

- **A room opens at the first message you haven't read,** under a line that says "New since you were here". Your own messages never count as new, and on a first visit there's no line.
- **"Your rooms"** at the top of Rooms lists the open rooms you've been in, with how many new messages each has, up to 99+. Those with something new also come first on the home page.
- A message counts as read once the newest one is on your screen and the tab is in front. Looking away starts a new line.
- More than 50 behind, a button goes back to where you left off, up to 500 messages.
- Only you can see this. Nobody is told what somebody else has read.

## Hidden words in chat

- **Same marks as reviews:** select words, press the crossed-out eye, and they're blurred until tapped. It matters most in episode rooms, when talk drifts to later ones.
- Quotes, reply previews and the bell show "[spoiler]" instead of the words. The word filter reads what's under the blur, and so do moderators.
- The button takes the poll button's place once there's something typed, so the box stays wide on a phone.

## Fixing your own messages

- **Edit:** for 15 minutes, from the message's menu or by pressing the up arrow in an empty box. It says "edited" next to the time. Polls can't be edited, because people have already voted on the words.
- **The word filter looks again**, so a clean message can't be turned into something else. An edit that names somebody new doesn't ring their bell.
- **Delete:** any time, even in a locked room or while muted. The words leave the room, other people's quotes, the live copies and the log.
- **If someone has reported it,** deleting takes it out of the room, but moderators can still see it until they've decided. They also see what an edited message said at first.

## Room nights

- **Anyone who's seen it can pick a time**, from half an hour to a month away. Three planned per room at once, at least 3 hours apart, and three a day each. There's no title or note to write, so there's nothing to moderate.
- **Anyone signed in can say they're coming**, seen it or not: they have until then to watch it. The spoiler warning still applies at the door.
- **A room that isn't open yet opens for its night if 5 people are coming.** That's fewer than the usual 10 asks because they'll all be there at once. It's `nights_to_open` in `moderation_settings`. A locked or closed room stays that way.
- **No timer runs.** Whether a night is on is worked out when someone looks. The first person in makes the opening real, and the room then lasts like any other. If nobody walks in within 3 hours, nothing changes.
- **The bell** rings an hour before, and when a night is called off. People who'd asked for that room hear when one is planned. Only a count of who's coming is shown, never names.
- The person who planned it can call it off until it starts, and so can moderators.

## Light look

- **Dark is still what everyone sees first.** Light, and "Match device", are in the account menu and at the bottom of every page.
- **Kept in the browser,** not in the account, so a phone and a laptop can differ, and visitors can choose too.
- **The top of a film's page stays dark in both,** because its words sit on a picture.
- **Yellow** stays behind buttons in both looks. As words and outlines it turns dark gold on the light one, since yellow on white can't be read.
- **How it's built:** every colour that changes is written once as `light-dark(light, dark)`. Browsers from before mid-2024 don't know it.
- The picture you save from your year is always the dark one.

## Following actors and directors

- **Anyone TMDB lists** can be followed from their page, except people who have died. Up to 200 each. Only you can see who.
- **The bell rings when** a new film or show appears on their page, and again on the day it's out. Not for what was already there when you followed them, chat shows, appearances as themselves, or thank-yous. One day's news is five notices per person at most.
- **They're checked once a day,** by the same quiet check that keeps film details fresh. A new season of a running show isn't noticed, because TMDB gives one date per show.
- **If TMDB leaves a title out for a day or two,** it isn't announced again when it's back. It's forgotten after two weeks.
- Someone nobody follows any more is dropped.

## Film series

- **`/series/123`** shows every film TMDB puts in the same collection, in the order they came out, with undated ones at the end. A film's page has a row of the others.
- **"Next"** is the first one out after the furthest you've seen. If you've seen the latest, it's the first one you skipped. It doesn't show before you've started.
- **"You've seen 2 of 3"** only counts films that are out, so you can be caught up while one is still coming.
- TMDB decides what's in a series, so spin-offs are often in one of their own.

## Keeping details fresh

- **Names, posters and years are looked up again after 150 days,** a month inside TMDB's six-month limit. Running times and genres are cleared at the same moment and asked for again when someone opens their year.
- **It works without a timer.** While anyone signed in has a page open, the server checks for old titles every 10 minutes, after answering them, 20 at a time.
- **Titles nobody uses any more are dropped** instead of looked up.
- **If TMDB has removed a title,** its poster goes and its name stays, so people's reviews still make sense. If TMDB just doesn't answer, nothing changes and it's tried again an hour later.
- **Online, a daily job does the same,** so nothing gets too old when nobody visits. See "Ready for hosting".

## Taste match

- **It needs its own yes from both people,** apart from picking together, because it shows ratings and not want lists. Ratings are private unless someone turns them on.
- **Only titles both have rated count.** A show counts once for each season.
- **The percentage** is how close the ratings are on average: identical is 100%, and 1 against 10 on everything is 0%. The page also says the average gap in plain numbers.
- **It takes five shared titles.** With fewer, it says how many there are and nothing else.
- **"You both rate these highly"** means 7 or more from both. **"Where you differ most"** starts at 2 apart.
- There's no ranking of strangers by taste, because that would show people's ratings without asking them.

## Shared lists

- **The maker invites people who follow them back,** up to 10. They have to say yes. A no isn't reported to the maker, and asking again doesn't ring a second time.
- **Everyone on it can add, move and take off titles.** Only the maker can rename it, make it public, invite people or delete it.
- **Private still means private:** only the people on it can see it. Its words are checked when the first person is invited, because until then nobody else could read them. A shared list with held words disappears for the others until a moderator has looked.
- **A moderator can only open a private shared list if someone on it has reported it,** or the filter held it.
- **On a public list,** the names of the people on it show, but who added what is only for them.
- **Leaving, or deleting your account, leaves the titles you added.** Blocking takes the two of you off each other's lists. Unfollowing doesn't, because you both agreed to this list.

## Replies to reviews

- **Short and flat:** up to 500 characters, in order of time, with no replies to replies and no votes. Rooms are the place for a long back and forth.
- **You don't need to have seen it to reply,** because asking a question about a review is fine. Anyone can read them; only members can write.
- **Spoilers:** a tick covers a reply, and every reply under a review that's marked as a spoiler is covered.
- **The same rules as reviews and messages:** the word filter, reports, a moderator queue, strikes with a copy of the words. 20 an hour each. A blocked person can't reply to you, and you don't see each other's.
- **`/review/123`** is a page for one review and its replies. The bell leads there, and it doesn't quote a reply that has a spoiler.
- Deleting your own reply removes it for good. Once a moderator has removed one, its author can't delete the record.

## Mentions

- **`@name` rings the bell** for someone who has already said something in that room. Anyone else's name stays plain text, so a mention can't be used to pester a stranger or to check whether somebody exists.
- Up to 5 people a message. A reply that also names the same person rings once. Blocking, either way, silences it.
- Typing `@` offers names from the room, whoever spoke last first. A message held for a moderator only rings once it's approved.

## Highlights from a room

- **When a room goes quiet or is locked,** up to 3 of its best-liked messages show on the title's page, so a good conversation leaves something behind. While a room is open, nothing from it is shown outside.
- A message needs reactions from at least 2 people other than its author. Polls and replies are left out, because they make little sense alone.
- **Only signed-in members see them,** the same people who could read the room, and they stay covered until tapped if you haven't seen it. People you've blocked are left out.
- **The author can take theirs off** without removing it from the room. Removed messages disappear from here too, and reports work as they do in the room.

## Welcome

- New people land on it after joining, unless they were on their way to a page. Everyone else who hasn't marked anything yet sees a link to it on the home page.
- **The films picked become favourites, marked as seen with no date.** The page says so, because favourites show on your profile. No star rating is made up for them.
- Up to 6, the same as favourites. The films offered are half from everywhere and half from your country.

## Going through the site like an attacker

What it turned up, all fixed:

- **No rules about framing or outside scripts.** Pages now tell the browser what may load, and that no other site may show them inside its own. Set in `proxy.ts` and `next.config.ts`.
- **Page scripts could read the sign-in cookies.** They can't now.
- **The join form gave things away:** whether an address went with a username, and whether an address was banned. Both now get the ordinary answer.
- **A name could be held for ever** by asking to join and never entering the code. It's free again after a day.
- **Moderators could read who reported whom, and a banned person which moderator it was,** by asking the database directly. Those tables are closed, and the moderator pages use their own questions.
- **Invisible characters** could post a blank message, slip past the word filter, or flip the text around them. They're taken out. Emoji and Indian scripts keep the joining marks they need.
- **A broken address** like `/movie/%E0%A4%A` was a server error. It's "not found" now.

What held: reading or changing other people's things, promoting yourself, acting as staff, going around the join rules, listening in on a room, code in reviews and searches, links that lead off the site, and other sites pressing buttons for you.

`tests/attack.test.mjs` lists every database function that's open and to whom, so a new one can't be opened by accident.

One known limit: inline scripts are allowed, because pages are partly built ahead of time. React already turns anything people write into plain text.

## Following

- **What you see** is what's already on someone's profile: new reviews, favourites and public lists. What they've marked as seen isn't in it, even if they show that on their profile, because a busy week would bury everything else.
- **Who sees what:** who you follow and who follows you is private to you. Nobody's profile shows a follower count, so it doesn't turn into a contest. The person is told once, by name, when you follow them.
- **Blocking** is now on profiles as well as in rooms. It ends any following between the two of you, both ways, and stops it starting again. Removing a follower is quieter: they aren't told, and could follow again.
- **Limits:** 1,000 people, 60 new follows an hour.

## Lists

- **Private unless you choose.** A list is only yours until you tick Public. 100 lists each, 200 titles a list.
- **Public lists** go through the same checks as reviews: the word filter reads the name and description, anyone signed in can report one, moderators approve or remove it, and a removal can be appealed once.
- **The moderation log** only notes public lists and changes of status, so private lists never end up in it.
- **Order** is yours: move titles up or down. New ones go to the end.

## The bell and "Up next"

- **The bell** covers replies to your messages, rooms you asked for opening, and moderator decisions. It only shows inside the site: no emails. It looks again on every page, when you come back to the tab, and once a minute.
- **Reading:** opening `/notifications` marks what was on the page. Being in a room marks that room's replies. Replies that were removed, or came from someone you blocked, disappear from it.
- **Up next** is the episode after the furthest one you've marked, not the first gap, because people often skip or forget. Specials don't count. "Stop watching" takes a show off until you mark another episode.
- **Coming up** has dated episodes of your shows, and films and shows from your want list that have a date or came out in the last two weeks.

## Sorting and searching My list

- **Seen** sorts by recently added (as before), date watched, your rating, title, newest or oldest. **Want to watch** has the ones that make sense there. Both can show only films or only TV.
- **Titles skip "The", "A" and "An"**, so The Matrix is under M. Things without a date, year or rating go last.
- **Search** finds every word you type in any order, and accents don't matter: "amelie" finds Amélie. It only looks through your own list.
- **Posters say what you gave them**, or the day you watched when sorting by date. A show's rating is the average of the seasons you rated.

## All-time stats

- **Where:** My list, then Your stats. "All time" comes first, with a button for each year beside it.
- **What counts** is everything on your list, with or without a date. Hours include watching something again.
- **How you rate** counts every rating you've given, films and seasons alike.
- **Most-watched directors** are for films only. **Actors** are the first ten names in the cast, for films and shows. Both need at least two titles, and ties go to the one you rate higher.
- **Something made in two countries counts for both.** Countries open Browse for that country.
- **Private**, like the year in review.

## Your year in review

- **What counts** is everything marked as seen with a date in that year. Hours use TMDB's running times; if a show has none, its episodes are counted but add no hours.
- **Private.** Only you can open `/year`. The picture is drawn in your browser and goes nowhere unless you save or share it.
- **Favourite directors** come from films only, since a show's episodes have many.
- **Running times and directors** are fetched the first time, 60 titles per visit, then kept. The page says so while it's still adding titles.

## Going over every screen

Every page was photographed on a phone and a computer, in both looks, with a full account and an empty one. What changed:

- **Rooms on a phone** have the back button and the name on one line, and a slimmer room night, so more of the talk fits.
- **My list and Following** keep their choices on one line on a phone, sliding sideways, with the chosen one in view.
- **A film's buttons** line up in two columns on a phone, and joining the chat comes straight after marking it seen.
- **Somebody new** sees what Seenzone is for at the top of the home page.
- **Empty pages** always have a button for what to do next.
- **Charts and big numbers are navy in the light look.** The darker gold is for words, and looked muddy in large areas.
- **"Rooms waiting to open"** used to be called "Trending around the world", which sounded the same as "Trending now". Rooms you asked for leave that list once they're open.
- **"Bring in your history"** is on My list while it has fewer than 20 things. After that it's in your account.

## Backups

- **Every day at 9 pm**, or when the computer is next on. Each copy is tested by building a practice database from it and counting every row. The newest 14 are kept in `backups/`, which git and Vercel ignore. `backups/log.txt` says how each one went.
- **Putting one back** needs `--yes`, tests the file first, and saves what was there before.
- **The gap:** the copies sit on the same disk as the database until you run `npm run backup -- away <folder>`, with a folder that syncs to the cloud or is on another disk. After that a locked copy of each one goes there too.
- **Locked copies** can only be opened with the recovery code shown when you turn this on. The code is also in `backups/away.json`, so keep it somewhere that isn't this computer.
- **Deleted accounts** stay in older copies until those are replaced. After putting a copy back, delete again any account that was deleted since.
- **These only cover this computer's database.** The online one needs its own.

## Trial crowd and speed

- **`npm run crowd`** makes 5,000 pretend people in a separate database, times the questions the site asks, and deletes it. Page questions should take under 100 ms; rare ones, such as downloading your data, under 400 ms.
- **`npm run speed`** opens the main pages as a slow phone on slow 4G. The main picture should be there within 2.5 seconds, and nothing should jump.
- **Full cast and crew** are fetched when someone opens the list. A long show has hundreds, and carrying them in the page made it four times bigger.
