# Portfolio status

The home view lazily imports the TypeScript adapter and its base component from src/status. Vite serves these modules during development, transforms them for the configured production targets and emits a separate stylesheet for the shadow root. Keep the MIT notice with the build. Adaptations from Status 1.1.0 and 1.0.0 cover module imports, the stylesheet URL, color fallback and request timeout. Browsers without checkVisibility can still display status but skip experiment measurement.

Public requests omit credentials and referrers. The normal status and return links are independent of the optional module.
