# Public project index

Run `npm run test:catalog` to build this entry and exercise it with synthetic responses. Run `npm run build:catalog` and then `npm run preview` to read the public catalog. Both builds use dist. The default `npm run build` still serves the existing portfolio. Keep that default until the publications and rollout are verified.

The catalog build checks the size and SHA-256 of Motion SDK 1.0.0 before bundling. A failed download fails the build. The application uses one decoder per mounted index and the SDK subscription to retire obsolete snapshots. A valid empty list has its own message. An unavailable snapshot removes project links and offers a retry. The profile, preferences, and status remain independent of the feed. The HTML fallback links to current project data without embedding an old list.

Listing order follows items. The reel order is independent. Image bytes are limited to 1 MiB and checked against the approved digest. The image is decorative and loading it never blocks access to project names or links. Removed links return keyboard focus to the heading. The index uses the existing site tokens and saved Japanese or English and System, Light or Dark preferences. Keep the static reading order in reduced motion.

The optional build also pins the transition module by size and SHA-256. Playback follows the reel IDs, using approved clips when available and standard scenes for the opening, closing and projects without a usable download. The linked caption uses the current catalog language. Pause holds the animation clock. Focusing a caption link also holds playback until focus leaves it. Skipping cancels playback and focuses the list. A new catalog generation or an unavailable feed retires the player. Playback checks publication before each transition and before showing the next scene. A deep link suppresses autoplay. Reduced motion removes the player and leaves the list accessible.

After playback the static wordmark keeps the stage in place without retaining a scene. Captions show a short excerpt. Read the full description in the list. The catalog entry uses only preference labels and does not import the legacy project descriptions.

## Gallery images

[Issue 89](https://github.com/Special-Rapid/snkisk.com/issues/89) keeps the v1 subscription authoritative. For a nonempty listing, read the optional v2 catalog and require its epoch, works, reel and transitions to match the decoded listing. On a new epoch, withdrawal or failed gallery read, remove obsolete images. An unavailable gallery leaves the descriptions, links and legacy preview usable.

The list renders up to four images in publication order with localized alternatives. They inherit the existing appearance and language preferences, fit one or two columns, and need no animation. Verify delayed withdrawal, desktop and narrow layouts, enlarged text and language changes with the catalog browser tests before enabling the entry.

When a catalog update or a decoded image changes the layout, keep the previously visible focused link in view. A removed item returns focus to the index heading. Scrolling away while an image loads leaves the reader at their chosen position.

Each work reserves one media area while the optional gallery is pending. A verified gallery shares that area across up to four images without cropping. Empty or unavailable gallery metadata releases the reservation. The service links remain usable throughout.

## Script-free service list

Both home builds expose a link to `/projects` inside `noscript`. Only that route
runs the list function. GET and HEAD check the public v1 feed twice within one
1.5-second deadline. Each response must fit in 256 KiB, pass the catalog decoder
and match the other response. Redirects are rejected. An empty list is valid.
Availability or consistency failures return 503 with a retry link and no service
links. Neither response is cached by this handler.

The initial language follows Accept-Language with Japanese as the fallback.
Language and appearance choices persist in the page URL, including on reload.
Without scripts the page cannot read the home page's local storage. An open
page reflects changes on reload. If the publisher serves the same older snapshot
twice, this stateless page cannot detect that rollback.

Run `npm test` for the response contract. Use a local Pages runtime to check
the compiled route and both home builds before release.
