#!/usr/bin/env bash
# Mide todas las salidas con ffprobe/ffmpeg/ImageMagick y comprueba los requisitos. Salida en Markdown.
#   scripts/verificar.sh > verificacion.md
set -uo pipefail
cd "$(dirname "$0")/.."
ok() { [ "$1" = 1 ] && echo "✅" || echo "❌"; }
echo "# Verificación del material ($(date '+%d-%m-%Y %H:%M'))"
echo
echo "| Vídeo | Resolución | fps | Duración | Fotogramas | Formato | Sonoridad | Pico real | Requisito |"
echo "|---|---|---|---|---|---|---|---|---|"
for f in out/mou-te-youtube.mp4 out/mou-te-vertical.mp4 out/clips/*.mp4; do
  [ -f "$f" ] || continue
  eval "$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height,r_frame_rate,nb_frames,pix_fmt -of default=nw=1 "$f" | sed -e 's/^width=/W=/' -e 's/^height=/H=/' -e 's/^r_frame_rate=/R=/' -e 's/^nb_frames=/N=/' -e 's/^pix_fmt=/PF=/')"
  D=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$f")
  L=$(ffmpeg -hide_banner -nostats -i "$f" -af ebur128=peak=true -f null - 2>&1 | awk '/Integrated loudness/{f=1} f&&/I:/{print $2; exit}')
  P=$(ffmpeg -hide_banner -nostats -i "$f" -af ebur128=peak=true -f null - 2>&1 | awk '/True peak/{f=1} f&&/Peak:/{print $2; exit}')
  case "$f" in
    *youtube*) c=$(awk -v w=$W -v h=$H -v r=$R -v d=$D -v l=$L 'BEGIN{print (w==1920&&h==1080&&r=="60/1"&&d>=60&&d<=90&&l>=-15&&l<=-13)?1:0}') ;;
    *vertical*) c=$(awk -v w=$W -v h=$H -v r=$R -v d=$D -v l=$L 'BEGIN{print (w==1080&&h==1920&&r=="60/1"&&d<=60&&l>=-14.5&&l<=-13.5)?1:0}') ;;
    *) c=$(awk -v w=$W -v h=$H -v r=$R -v d=$D -v l=$L 'BEGIN{print (w==1080&&h==1920&&r=="60/1"&&d>=15&&d<=30&&l>=-14.5&&l<=-13.5)?1:0}') ;;
  esac
  echo "| \`${f#out/}\` | ${W}×${H} | ${R%/1} | ${D%????} s | $N | $PF | $L LUFS | $P dBFS | $(ok $c) |"
done
echo
echo "| Imagen | Tamaño | Requisito |"
echo "|---|---|---|"
for f in out/youtube/*.jpg out/instagram/*.jpg out/clips/*-portada.jpg; do
  [ -f "$f" ] || continue
  S=$(identify -format '%wx%h' "$f")
  case "$f" in
    *miniatura*) e=1280x720 ;; *carrusel*) e=1080x1350 ;; *publicacion*) e=1080x1080 ;; *) e=1080x1920 ;;
  esac
  echo "| \`${f#out/}\` | ${S/x/×} | $(ok $([ "$S" = "$e" ] && echo 1 || echo 0)) |"
done
echo
echo "Subtítulos:"
for f in out/*.srt out/clips/*.srt; do [ -f "$f" ] && echo "- \`${f#out/}\`: $(grep -c -- '-->' "$f") subtítulos, último hasta $(grep -- '-->' "$f" | tail -1 | sed 's/.*--> //')"; done
