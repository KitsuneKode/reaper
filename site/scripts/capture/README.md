# Studio captures

The site's product images are the real studio, run headlessly on sample data.
Nothing here touches the desktop: each script starts its own headless Chrome.

```sh
# from the repo root, after `bun install`
VITE_AGENTATION=0 bunx vite --port 5299 --strictPort --host 127.0.0.1 &
mkdir -p ~/.cache/reaper-site/shots-raw
for t in dark light; do
  node site/scripts/capture/all.mjs 5299 ~/.cache/reaper-site/shots-raw $t editor,annotate
  node site/scripts/capture/more.mjs 5299 ~/.cache/reaper-site/shots-raw $t
done
site/scripts/process-shots.sh ~/.cache/reaper-site/shots-raw
```

Any port but 1420 serves sample data. `VITE_AGENTATION=0` keeps the dev
toolbar out of frame. The scripts open the studio at 1440×900 and 2x, mark the
tours as seen, and save `<name>-<theme>.png`; `process-shots.sh` crops those
into AVIF and WebP under `public/shots/`.
