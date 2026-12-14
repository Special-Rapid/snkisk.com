# Daily public GitHub digest

Deploy index.mts separately as a scheduled-only Worker. Use a local, untracked Wrangler config with compatibility date 2026-07-28, workers_dev and preview_urls disabled, a PROFILE_DB binding to the matching D1 and cron `25 15 * * *` (00:25 JST). Keep the OPENAI_API_KEY secret only on the production Worker. Do not place a Wrangler config at the Pages root. Redeploy this worker explicitly when changing its code.

A scheduled invocation selects the previous JST day. Unauthenticated GitHub searches collect public non-merge commits from non-fork repositories owned by the configured account, plus public issues and pull requests authored by that account. Verify numeric account IDs and match commit links to repository metadata before summarizing. This is evidence of work, not GitHub's full contribution graph. Search incompleteness or failed sources abort generation. Up to 24 distinct first lines per project for at most five projects go to GPT-6 Luna with low reasoning effort and storage disabled. Source links come from GitHub, never the model. The compact card links to the leading example. Detailed cards link to each featured project’s example.

D1 reserves each date with a 15-minute lease. Only its holder may finalize one validated document. If the request fails, review Worker logs and retry the same scheduled day after expiry. A crash between inference and persistence can incur another inference charge on retry. With no verified activity there is no AI call and no card. Hiding the GitHub account link suppresses the feed and future runs. To stop publication remove the cron trigger.

## Publication switches ([#49](https://github.com/Special-Rapid/snkisk.com/issues/49))

The published D1 profile controls both timeline and digest availability. Missing flags retain the old enabled behavior. Both must allow publication, AI generation must be enabled and the owner's GitHub link must be visible. Check before search, before sending evidence to OpenAI and at finalization. An already sent request may be billed. A conditional update checks the day lease and the latest eligible profile revision together, so disabling during inference suppresses publication. A concurrent revision change after the last read can skip a day. Retry only after lease expiry and with publication enabled. Deploy the Worker before enabling the editor controls. Keep the compatible Worker and write guards in place during rollback.

[AI generation](https://github.com/Special-Rapid/snkisk.com/issues/54) defaults to enabled. Setting githubAiEnabled to false skips search and inference without deleting existing digests. Layout selection never triggers inference.

[Reader-facing summaries](https://github.com/Special-Rapid/snkisk.com/issues/56) prioritize changes supported by public titles, distinguish proposals from verified outcomes and avoid repeating repository names. This affects future generation only.
