#!/usr/bin/env bash
# Clips verticales de una función cada uno (Reels, TikTok, Shorts) con su portada.
#   scripts/clips.sh [nombre…]   (sin nombres: todos los de lineas/clips/)
set -euo pipefail
cd "$(dirname "$0")/.."
# Instante de la portada de cada clip (un momento con el título y la pantalla bien visibles).
declare -A PORTADA=([planificador]=20 [tiempo-real]=16 [metro]=9 [avisos]=13.5 [sin-conexion]=8)
NOMBRES=("$@"); [ ${#NOMBRES[@]} -eq 0 ] && NOMBRES=($(ls lineas/clips | sed 's/\.json$//'))
mkdir -p out/clips
for n in "${NOMBRES[@]}"; do
  node scripts/componer.mjs "lineas/clips/$n.json" "render/clips/$n" 2
  scripts/montar.sh "render/clips/$n" "lineas/clips/$n.json" "out/clips/mou-te-$n.mp4" -14
  node scripts/subtitulos.mjs "lineas/clips/$n.json" "out/clips/mou-te-$n"
  t=${PORTADA[$n]:-5}
  TIEMPOS=$t node scripts/componer.mjs "lineas/clips/$n.json" "render/clips/portada-$n"
  cp "render/clips/portada-$n/t$t.jpg" "out/clips/mou-te-$n-portada.jpg"
done
