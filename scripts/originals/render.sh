#!/usr/bin/env bash
# Renders catalogue pictures from exported toolpaths. Needs Blender 4 and Intel's oidnDenoise.
#   scripts/originals/render.sh <paths-dir> <out-dir> <oidn-dir> <size> <samples> [slug ...]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
paths=$1 out=$2 oidn=$3 size=$4 samples=$5; shift 5
declare -A SHOT=(
  [star-knob-m8]="--view=38,34 --fill 0.66"
  [fluted-planter]="--view=38,20 --fill 0.74 --assemble 84.6,84.6,4.9"
  [phone-stand]="--view=216,18 --fill 0.72 --stand X,90"
  [control-knob-6mm]="--view=50,36 --fill 0.56 --turn 118"
  [key-tray]="--view=38,34 --fill 0.80"
  [spur-gear-24]="--view=38,40 --fill 0.66"
  [twist-pen-pot]="--view=38,22 --fill 0.74"
  [coat-hook]="--view=-38,18 --fill 0.72 --stand X,90"
  [cable-comb]="--view=62,36 --fill 0.78 --turn 180"
  [hex-key-stand]="--view=-58,32 --fill 0.76"
  [soap-rest]="--view=48,34 --fill 0.76"
  [bag-clip]="--view=62,34 --fill 0.80"
  [parts-bin]="--view=-52,28 --fill 0.72"
  [pipe-clip-25]="--view=-58,24 --fill 0.66 --stand X,90"
  [marble-maze]="--view=32,48 --fill 0.78"
  [chair-foot-25]="--view=38,40 --fill 0.58"
  [shelf-bracket]="--view=-50,16 --fill 0.74 --stand X,90"
  [plant-labels]="--view=58,46 --fill 0.82"
)
[ $# -gt 0 ] || set -- "${!SHOT[@]}"
for slug in "$@"; do
  # shellcheck disable=SC2086
  blender -b -P "$here/render.py" -- "$paths" "$out" "$slug" --size "$size" --samples "$samples" --oidn "$oidn" ${SHOT[$slug]} ${EXTRA:-} 2>&1 | grep -E "^saved|rror:|Traceback|^  File" | grep -v "freed memory" || echo "FAILED $slug"
done
