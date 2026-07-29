# Third-party notice

The controller and calibration protocol logic in this package (`src/controllers/*.js`,
`src/controller-manager.js`, `src/storage.js`, most of `src/utils.js`) is ported, with
minimal changes, from:

**dualshock-tools / dualshock-tools.github.io**
https://github.com/dualshock-tools/dualshock-tools.github.io
MIT License, Copyright (c) 2024 the_al — full text in `LICENSE-DUALSHOCK-TOOLS.txt`.

That project's contributors did the actual reverse-engineering of Sony's HID calibration
report protocol; this package would not exist without that work. Per the MIT license,
their copyright notice and permission notice are preserved verbatim in
`LICENSE-DUALSHOCK-TOOLS.txt` alongside this package's own code.

## What changed from upstream

- `utils.js`: the `la` analytics hook now defaults to a no-op instead of POSTing events
  to the upstream project's own telemetry endpoint (`the.al`). Call `setAnalyticsHandler()`
  if you want to route these events somewhere.
- `translations.js`: replaced with a single-function identity stub (`l(text) => text`).
  Upstream's real i18n loader is tightly coupled to its own DOM/fetch/UI setup; this
  package doesn't own presentation, so translation belongs at the app layer instead.
- `index.js` is new: a small promise-based `connectController()` wrapper around the
  upstream `ControllerManager`/`ControllerFactory` classes, replacing the jQuery-based
  connection flow in upstream's `core.js` with something usable from React.

Everything else — the actual byte offsets, report IDs, calibration begin/sample/end
sequences, NVS lock/unlock, and per-model quirks (DS4 / DS5 / DS5 Edge / VR2) — is
unchanged from upstream.
