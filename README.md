# Requiem

A personal Telegram Serverless assistant. Its first module archives selected Chat Automation conversations. Each selected private conversation goes to a separate topic in a private forum. The owner controls capture from the bot's private chat. The bot never sends a reply on the owner's behalf.

**Experimental.** Handler tests use a local SDK double. Live delivery, timing, media reuse and quotas still need a Telegram smoke test. Use a fresh bot and a consenting test contact first.

## First run

1. Create a bot with [BotFather](https://t.me/BotFather). Enable Secretary Mode, allow groups and enable Serverless. Find the **CLI Access Token** under Serverless → CLI Access. Keep this separate from the Bot API token. Never send either token to the bot or commit it.
2. On Termux use its private home directory. Install Git and Node with `pkg update && pkg install git nodejs-lts`. If npm is missing, install the npm package. On Ubuntu use Bash, Git and Node.js 24 LTS with npm. Node 22.15+ with synchronous module hooks is needed for tests.
3. From the repository root run `npm ci`, then `npm run setup`. The script runs local tests, logs into Telegram, prints status and asks for PUSH before replacing all deployed modules on the selected bot. Use a fresh bot. No SQLite migration is needed. The CLI stores credentials under the ignored .tgcloud directory.
4. Send /id privately to the bot after push. Enter your own numeric ID in the terminal and confirm OWNER. Only the authenticated operator can initialize the owner. The first person to message the bot cannot claim it. If setup is interrupted after push, run `npx tgcloud run tasks/owner '{id:123456}'` with your own ID. Repeating the same ID is safe. Changing the ID is deliberately refused.
5. Send /start. In Telegram Settings → Chat Automation, connect this bot to **one test conversation** after ownership is set. No permissions for sending, deleting, reading receipts, payments or profile changes are needed. Reconnect if the bot was linked before ownership was set.
6. Create a new private supergroup with topics enabled. Keep only the owner and the bot. Grant the bot administrator access to manage topics. As the group creator, disable anonymous posting for yourself and send /bind in General. Never invite other members or publish an invite link.
7. In the bot's private chat check the forum ID, tap «Архив» → «Форум» → «Проверить доступ», then go back and tap «Включить запись». This covers **all** conversations selected in Telegram. Use Telegram's own exclusions to limit access. Use /pause to stop new copies. After a connection or membership change, verify and enable again.

No daemon runs on the phone. For later changes use `npx tgcloud status` and `npx tgcloud push`. Check `npx tgcloud webhook` for the handlers and delivery errors. If mismatched, run `npx tgcloud webhook sync` without dropping pending updates. CLI test runs use the real cloud environment.

## Article view

Text and supported individual media use structured Rich Messages. The author links to their Telegram profile when privacy settings allow it. Incoming and outgoing posts share the same left-aligned linked author heading. Two horizontal dividers separate the heading, content and timestamp. Native captions use blank lines instead. Public usernames use the Telegram profile deep link. Other profiles use ID mentions subject to Telegram privacy restrictions. The footer holds the localized timestamp and edit markers. Native captions use the same order when space permits. Profile photos are never requested. Albums, stickers and round videos retain native delivery. Explicit formatting rejections fall back to simpler messages.

Home shows the signed-in owner, connection status and module summaries. Refresh updates the counters on demand. Recording controls remain in the archive module. Use /profile for connection status and /archive for capture, forum settings and statistics. Use /start to refresh after upgrading. Existing archive posts are unchanged. Old numeric message mappings still work. New mappings also record direction for single deletion notices. The deletion timestamp is when the notification was received.

## Smoke test

- Exchange one text each way. Check the same topic, direction, localized date and time (UTC+4 fallback), formatting and absence of bot replies in the original conversation.
- Reply to a copied message in the original chat. Edit it twice and delete it. Check appended versions and deletion notice. The notice cannot identify who deleted it.
- Try a normal photo, voice note, sticker and two-photo album. Allow a few seconds. Check /stats for errors. Media file IDs depend on Telegram permitting reuse from a business context.
- Pause, send another synthetic message and confirm no copy appears. Test disconnection. Never use real private content to test group membership changes.

## Data and limits

- Telegram hosts both processing and storage. This is a cloud chat without end-to-end encryption. Archive posts use content protection. Removing the bot or pausing capture leaves old copies accessible. Adding anyone to the group may expose its history even if capture stops. Group checks and sending cannot be atomic.
- Serverless KV holds owner, connection, forum, topic mappings and aggregate counters until removed. Source-to-archive IDs expire after 30 days from the last successful mapping. Deduplication IDs expire after 48 hours. The last 100 handler timings are approximate under concurrency. /stats counts handled events, including queued work, separately from delivered copies.
- Normal single posts go directly to Telegram. Album assembly and recoverable delivery failures may buffer normalized text, sender labels, formatting and file IDs in KV for up to five minutes. Tasks carry routing and event IDs. No binary downloads, external HTTP calls or raw update logs. Pausing invalidates pending work. Buffered data expires even if the task fails to run. In-flight requests can still complete.
- Only use with appropriate permission. Telegram controls the original scope. Individual chat exclusions may not be observable immediately by a queued task. Disconnect or pause the whole bot before changing scope. Do not rely on complete detection of disappearing media. Protected, paid and explicitly ephemeral messages are skipped. There is no view-once recovery feature or history import.
- Every edit is appended, usually as a reply to the latest known copy. Removal batches show a count and up to 80 IDs, replying to the first if known. No text diff or permanent index. A missing original or out-of-order update can break links. Unsupported content gets a marker. Very long text and captions may omit the heading. Stickers and video notes have no captions. Quoted and forwarded content is labeled, without copying nested source messages.
- Albums are grouped over a short window. Late items may arrive separately. Delivery is best effort. Lock contention, missing topics and explicit 429s get bounded retries within the buffer lifetime. Ambiguous failures do not trigger blind resends. A crash, quota failure or very busy forum can lose messages. Use /stats and /check. No automatic replay.
- The owner can unlink the forum from the panel. This disables capture but keeps existing records. Delete archive topics in Telegram to remove copies. Unlinking is not erasure of KV data. This build has no public multi-user onboarding or complete erasure command.

## Development

Run `npm test` and `npx tgcloud status`. Test files and setup scripts are local only. See [Serverless](https://core.telegram.org/bots/serverless/), [Bot API](https://core.telegram.org/bots/api) and [Bot Platform terms](https://telegram.org/tos/bot-developers).
