# Requiem

Multi-user assistant on Telegram Serverless. Keep archive actions inside the archive module. Keep source and technical documentation in English and the bot interface in Russian.

- Read README.md and the relevant Telegram Serverless and Bot API references before changing event handling.
- Server modules live under tgcloud/ and Mini App assets under app/. Use SDK imports and relative modules with explicit .js extensions. Keep npm packages, Node APIs and shell tooling outside the deployed runtime.
- Treat every Telegram update as untrusted. Scope data by verified Telegram user. Keep store and refund operations operator-only. Check the current connection and destination before delivery. Invalidate queued work on pause, rebind or connection changes.
- Keep secrets out of Git. Never print real payloads, identifiers, captions, file references or credentials in logs or tests. Use synthetic fixtures.
- Run npm ci, npm test and npx tgcloud status. Verify changes in retention, retries and failure handling with tests. Report any untested live behavior.
- Cloud operations including tgcloud run can affect real data. Only run them with explicit authorization for the selected bot.
