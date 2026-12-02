# Overlay, Quick-Annotate & Headless Proofs

## User Behavior
Native GTK4/Cairo overlay pill, freeze-shot selector, Quick-Annotate window, corner toast thumbnail, and pins follow the unified `$XDG_STATE_HOME/reaper/appearance.json` contract (with Kuwai & portal fallback) and keep crisp squircle alpha transparency.

## How to Drive
- `cargo test -p reaper-overlay`

## Expected Evidence
- All 77+ `reaper-overlay` tests pass, including `proof::renders_light_and_dark_visual_proofs`, `glass::tests::pill_alpha_is_zero_everywhere_outside_the_asymmetric_silhouette`, and `quick_annotate::tests::redaction_destroys_every_original_pixel_inside_and_spares_outside`.

## Failure Signals
- Any non-zero alpha pixel outside the squircle silhouette or failed redaction provenance check.
