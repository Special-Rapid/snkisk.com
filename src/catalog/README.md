# Public project index

Run `npm run test:catalog` to build this entry and exercise it with synthetic responses. Run `npm run build:catalog` and then `npm run preview` to read the public catalog. Both builds use dist. The default `npm run build` still serves the existing portfolio. Keep that default until the publications and rollout are verified.

The catalog build checks the size and SHA-256 of Motion SDK 1.0.0 before bundling. A failed download fails the build. The application uses one decoder per mounted index and the SDK subscription to retire obsolete snapshots. A valid empty list has its own message. An unavailable snapshot removes project links and offers a retry. The profile, preferences, and status remain independent of the feed. The HTML fallback links to current project data without embedding an old list.

Listing order follows items. The reel order is independent. Image bytes are limited to 1 MiB and checked against the approved digest. The image is decorative and loading it never blocks access to project names or links. Removed links return keyboard focus to the heading. The index uses the existing site tokens and saved Japanese or English and System, Light or Dark preferences. Keep the static reading order in reduced motion.
