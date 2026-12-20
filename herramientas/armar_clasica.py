# =====================================================================
# armar_clasica.py — Kit "Batería clásica": las grabaciones reales CC0 de
# Sonic Pi casi tal cual, para que suene a batería acústica sin efectos.
#
#   python armar_clasica.py <carpeta_flac> <carpeta_salida> <ride.wav>
#
# Lo único que se hace con cada muestra (nada de EQ, saturación ni reverb):
#   - se quita la componente continua (DC) para que no haya "clics"
#   - se recorta el silencio del principio y se dejan 2 ms antes del golpe
#     (la app arranca cada muestra 2 ms antes del tiempo)
#   - se recorta la cola cuando ya no se oye (-60 dB) y se funde 10 ms
#   - se normaliza a -1 dBFS (el volumen de cada cuerpo lo pone la app)
# El ride no existe en la biblioteca de Sonic Pi: se usa el sintetizado.
# =====================================================================
import shutil
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

SR = 44100

CUERPOS = {
    'bombo':      'drum_heavy_kick',
    'redoblante': 'drum_snare_hard',
    'hhCerrado':  'drum_cymbal_closed',
    'hhAbierto':  'drum_cymbal_open',
    'crash':      'drum_cymbal_hard',
    'tomAgudo':   'drum_tom_hi_hard',
    'tomGrave':   'drum_tom_lo_hard',
}


def limpiar(x):
    x = x - np.mean(x)                                  # fuera la continua
    env = np.abs(x)
    pico = env.max()
    ini = max(0, int(np.argmax(env > pico * 0.02)) - int(0.0005 * SR))
    fin = int(np.nonzero(env > pico * 1e-3)[0][-1]) + 1
    x = x[ini:fin]
    x = np.concatenate([np.zeros(int(0.002 * SR)), x])
    f = min(len(x), int(0.01 * SR))
    x[-f:] *= np.linspace(1, 0, f)
    return x / (np.abs(x).max() + 1e-9) * 10 ** (-1 / 20)


if __name__ == '__main__':
    origen, destino, ride = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
    destino.mkdir(parents=True, exist_ok=True)
    for pista, archivo in CUERPOS.items():
        x, sr = sf.read(origen / f'{archivo}.flac', always_2d=True)
        assert sr == SR, f'{archivo}: {sr} Hz'
        y = limpiar(x.mean(axis=1))
        sf.write(destino / f'{pista}.wav', y.astype(np.float32), SR, subtype='PCM_16')
        print(f'{pista:11} <- {archivo:19} {len(y) / SR:.2f} s')
    shutil.copyfile(ride, destino / 'ride.wav')
    print(f'{"ride":11} <- sintetizado (copia de {ride.name})')
