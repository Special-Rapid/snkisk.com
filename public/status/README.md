# Portfolio status

Keep the MIT notice, local adapter 1.1.0, base module 1.0.0 and matching stylesheet together. The public home footer mounts the indicator only while the home view is visible. The original status and return links remain independent. Locale and theme follow the portfolio preferences.

The public feed and display requests omit credentials and referrers. Active experiments count visible impressions and the first details click per page without page URLs.

Vite compiles the pinned TypeScript modules from src/status. SHA-256 checks compare the generated module bodies with the published distribution, omitting its compiler banner. A mismatch stops the build.
