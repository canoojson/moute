#!/usr/bin/env bash
# Monta un vídeo: fotogramas compuestos + música (con fundidos) normalizada en dos pasadas.
#   scripts/montar.sh <carpeta-fotogramas> <linea.json> <salida.mp4> [LUFS=-14] [inicio-musica-s=0]
# La música es assets/easy-lemon.mp3 (Kevin MacLeod, CC BY 4.0; ver promo/LEEME.md para descargarla).
set -euo pipefail
cd "$(dirname "$0")/.."
FOT="$1"; LINEA="$2"; OUT="$3"; LUFS="${4:--14}"; SS="${5:-0}"
MUSICA="${MUSICA:-assets/easy-lemon.mp3}"
DUR=$(node -e "console.log(JSON.parse(require('fs').readFileSync('$LINEA','utf8')).duracion)")
FPS=$(node -e "console.log(JSON.parse(require('fs').readFileSync('$LINEA','utf8')).fps)")
FIN=$(node -e "console.log($DUR - 3)")
AF="atrim=start=$SS:duration=$DUR,asetpts=PTS-STARTPTS,afade=t=in:d=0.6,afade=t=out:st=$FIN:d=3"
# 1.ª pasada: medir.
MED=$(ffmpeg -hide_banner -nostats -i "$MUSICA" -af "$AF,loudnorm=I=$LUFS:TP=-1.5:LRA=11:print_format=json" -f null - 2>&1 | sed -n '/^{/,/^}/p')
g() { echo "$MED" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s)['$1']))"; }
NORM="loudnorm=I=$LUFS:TP=-1.5:LRA=11:measured_I=$(g input_i):measured_TP=$(g input_tp):measured_LRA=$(g input_lra):measured_thresh=$(g input_thresh):offset=$(g target_offset):linear=true"
mkdir -p "$(dirname "$OUT")"
ffmpeg -v warning -y -framerate "$FPS" -start_number 1 -i "$FOT/%06d.jpg" -i "$MUSICA" \
  -filter_complex "[0:v]scale=in_range=pc:out_range=tv,format=yuv420p[v];[1:a]$AF,$NORM,aresample=48000[a]" -map "[v]" -map "[a]" \
  -c:v libx264 -preset slow -crf 17 -profile:v high -color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 -r "$FPS" \
  -c:a aac -b:a 256k -movflags +faststart -t "$DUR" "$OUT"
echo "→ $OUT"
