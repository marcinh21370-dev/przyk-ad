#!/bin/sh
# Składa oba filmy w obu formatach (16:9 i 9:16) do out/MUP_*.mp4.
# Wymaga: ffmpeg, python3 z numpy, scipy, opencv-python-headless, pillow oraz fontów Inter.
# Oryginalne nagrania wycieczki wirtualnej trzeba położyć w src/kierunki.mp4 i src/praktyka.mp4.
set -e
cd "$(dirname "$0")"
mux() {  # $1 obraz, $2 dźwięk, $3 wynik; dwuprzebiegowa normalizacja do -14 LUFS / -1.5 dBTP
  m=$(ffmpeg -hide_banner -nostats -i "$2" -af loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json -f null - 2>&1 |
      python3 -c "import sys, json, re; d = json.loads(re.findall(r'\{[^{}]*\}', sys.stdin.read())[-1]); print(':'.join(f'measured_{k}={d[\"input_\" + k.lower()]}' for k in ('I', 'TP', 'LRA', 'thresh')) + ':offset=' + d['target_offset'])")
  ffmpeg -v error -y -i "$1" -i "$2" -map 0:v -map 1:a -c:v copy -af "loudnorm=I=-14:TP=-1.5:LRA=11:$m:linear=true" \
    -ar 48000 -c:a aac -b:a 192k -shortest -movflags +faststart "$3"
}
for name in ${1:-kierunki praktyka}; do
  python3 audio.py "$name"
  for fmt in land port; do
    [ "$fmt" = land ] && tag=16x9 || tag=9x16
    python3 render.py "$name" "$fmt"
    mux "out/${name}_${fmt}_video.mp4" "out/${name}_audio.wav" "out/MUP_${name}_${tag}.mp4"
  done
done
