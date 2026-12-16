#!/bin/sh
# Składa oba filmy w obu formatach (16:9 i 9:16) do out/MUP_*.mp4.
# Wymaga: ffmpeg, python3 z numpy, scipy, opencv-python-headless, pillow oraz fontów Inter.
# Oryginalne nagrania wycieczki wirtualnej trzeba położyć w src/kierunki.mp4 i src/praktyka.mp4.
set -e
cd "$(dirname "$0")"
for name in ${1:-kierunki praktyka}; do
  python3 audio.py "$name"
  for fmt in land port; do
    [ "$fmt" = land ] && tag=16x9 || tag=9x16
    python3 render.py "$name" "$fmt"
    ffmpeg -v error -y -i "out/${name}_${fmt}_video.mp4" -i "out/${name}_audio.wav" -map 0:v -map 1:a -c:v copy \
      -af loudnorm=I=-14:TP=-1.5:LRA=11 -ar 48000 -c:a aac -b:a 192k -shortest -movflags +faststart \
      "out/MUP_${name}_${tag}.mp4"
  done
done
