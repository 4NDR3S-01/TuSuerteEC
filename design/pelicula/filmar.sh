#!/bin/bash
# Filma los cuadros que falten. Uso: BLENDER=/ruta/blender design/pelicula/filmar.sh CARPETA_DE_CUADROS
# Luego: node design/pelicula/montar.mjs CARPETA_DE_CUADROS
set -e; cd "$(dirname "$0")"; OUT=${1:?indica la carpeta}
tiempos() { python3 -c "n=$1;print(','.join(f'{1+i*239/(n-1):.1f}' for i in range(n)))"; }
for v in "movil 120" "pc 180"; do
  set -- $v; mkdir -p "$OUT/$1"
  nice -n 15 "${BLENDER:-blender}" -b -P pelicula.py -- --vista "$1" --cuadros "$(tiempos "$2")" --salida "$OUT/$1" --muestras 14 --hilos "${HILOS:-13}" > "$OUT/$1.log" 2>&1
done
