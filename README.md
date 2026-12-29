# Requiem

A multi-user Telegram assistant with a Russian interface. Bot handlers, Mini App endpoints, static files and tasks run on [Telegram Serverless](https://core.telegram.org/bots/serverless/). No external application server, analytics SDK or AI service is configured.

This branch is experimental. Local tests use a synthetic SDK. Check permissions, traffic limits, delivery, Mini App launch and payment handling with test accounts before making the service public.

## Setup

Use Bash, Git, npm and Node.js 22.15+ (24 recommended). In Termux keep the checkout under home and install Git and Node with `pkg install git nodejs-lts`. Enable groups, Secretary Mode and Serverless in BotFather. The CLI requires its own access token. Keep credentials under .tgcloud and never share either token.

For a new installation run `npm ci` and `npm run setup`. Review the selected bot before entering uppercase PUSH at the prompt. Paste the actual static site URL printed by the CLI when asked. Configure that same HTTPS URL as the Main Mini App in BotFather for profile launches.

For an existing checkout on archive/first-run pause recording with /pause, allow pending deliveries to drain first, then run

```bash
git pull --ff-only
npm ci
npm test
npx tgcloud status
npx tgcloud push
```

Register the Mini App menu once, replacing the example URL with your own deployment URL.

```bash
npx tgcloud run tasks/store '{app:"https://app123.tgcloud.ai/"}'
```

The previous single owner's config is copied on first access if the verified ID matches. Existing topic and message mappings are read lazily. Historical counters stay separate. Jobs from older deployments without an account namespace are ignored. The old owner task is for legacy installations only. Public registration needs no CLI action.

## Use

- Send /start privately. /profile, /archive, /stats, /check and /pause work without the Mini App. Connect the bot in Telegram Chat Automation for selected consenting conversations. Grant reply rights only for sending.
- Create a private forum with two members, its creator and this bot. Give the bot Manage Topics, send /bind as the creator and explicitly enable capture. Check /check after any permission change. Never invite others or publish the forum. Previously posted copies may become visible.
- Each peer gets a topic. For topics mapped during capture with reply rights, the creator can use /reply followed by text to send from their account. Ordinary notes stay in the forum. Telegram may restrict when replies are possible.
- Dialogs lists recently processed peers and exceptions. Per-chat switches override individual global defaults. Deletion events carry IDs and cannot be filtered by original content or direction. An optional limit accepts three edits per message per counter lifetime.
- Enable dot commands under Rules → Commands. They are visible to the other person. Use .help, .id, .time +4, .flip, .sw, .afk and .back in included outgoing text. To avoid a visible command set or cancel the per-chat away response in Dialogs.
- Rules apply to included new incoming messages during recording. They support exact words, prefixes, substrings and phrases. An away response takes priority. Other actions notify the owner, check for no reply after one hour or send an approved response. A five-minute cooldown applies per peer and rule, with an additional shared cooldown on replies. Changes to configuration invalidate pending deliveries and follow-ups.
- Protection can flag hidden links, buttons and executable-looking filenames. These are heuristics. The bot does not scan file contents. For separate supergroups the creator can send /moderate as themselves with the bot as admin. Configure matching in Rules → Protection. Start in count-only mode. Deletion requires explicit activation and permissions. Admin messages and anonymous senders are exempt.
- Reminders are independent of recording and run from one minute to 24 hours ahead. Start the private bot chat first. Failed sends can be removed from the list. Delivery is best effort.

## Data and access

The endpoint uses the user from platform-verified init data. Each account has a separate KV namespace. Bot updates use the current business connection owner. Archive delivery checks connection, revision, forum ownership, membership count and bot permissions. These checks cannot prevent future access to published copies. Recording and dot commands start off for new users.

Cloud chats are not end-to-end encrypted. The operator with cloud access can access stored state. There is no permanent conversation body database. Delivery retries and albums can buffer text and file references for five minutes. Protected, paid and flagged ephemeral content is skipped. Complete delivery, recovery of missed updates and exactly-once sends are not guaranteed.

Peer names, daily UTC activity, edit caps and message references expire within 30 days of their relevant write. Update deduplication lasts two days. Settings, away responses, rules, topic IDs and totals persist until reset. Reminders expire within one day after the scheduled time. Reset rotates the namespace, stops capture and queues cleanup. In-flight work may finish. A minimal account marker and billing records remain. Delete forum copies separately and revoke the connection in Telegram. Use /privacy and /terms for the user-facing summary.

## Optional Stars sales

Free includes the archive, dialog settings, warnings, group moderation, two rules, three reminder slots and seven days of activity. Plus increases limits to 20 rules, 30 slots and 30 days of activity for 30 days without recurring billing. After expiry only the first two rules run. Existing reminders stay scheduled.

Sales default to off. Before enabling, publish the operator's privacy policy and terms, ensure a real support inbox, test /paysupport and verify a purchase and refund in a controlled environment. See [Telegram Stars](https://core.telegram.org/bots/payments-stars) and [developer terms](https://telegram.org/tos/bot-developers). Setting a positive price enables real invoices. The sample price is illustrative.

```bash
npx tgcloud run tasks/store '{price:99,support:"@your_support"}'
npx tgcloud run tasks/store '{price:0}'
```

Invoice orders expire from checkout after 15 minutes and remain for settlement for 30 days. Only verified successful payment updates grant access. Keep the charge ledger for reconciliation and refunds. The operator task tasks/refund takes a JSON object with numeric id and string charge from the verified receipt. This initiates an actual refund. Keep identifiers out of support screenshots, source code and shell history.

## Verification

Run `npm test`, `node --check app/main.js` and `npx tgcloud status`. Before rollout test two independent accounts with a shared contact and different private forums. Verify opt-in, edits, deletes, album grouping, permission loss, reminders, stale controls, reset isolation, a read-only moderation trial and a test payment. Monitor Serverless usage, especially consistent KV reads, listings and Bot API calls. Do not send real conversation contents in bug reports.
