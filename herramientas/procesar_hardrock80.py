# =====================================================================
# procesar_hardrock80.py — Convierte las muestras CC0 de Sonic Pi en un
# kit "hard rock de los 80" (WAV 44,1 kHz 16 bits mono) para el cancionero.
#
#   python procesar_hardrock80.py <carpeta_flac> <carpeta_salida>
#
# Procesos (sólo numpy):
#   - EQ con filtros biquad (fórmulas del "Audio EQ Cookbook" de R. Bristow-Johnson)
#   - saturación suave (tanh) para "apretar" bombo y redoblante
#   - reverb con compuerta ("gated reverb"): sala densa que se corta de golpe,
#     el sello del redoblante y los toms de los discos de los 80
#   - 2 ms de silencio al principio (la app arranca cada muestra 2 ms antes)
#   - fundido final de 10 ms y normalización a -1 dBFS
# =====================================================================
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

SR = 44100
rng = np.random.default_rng(1980)       # semilla fija: siempre sale igual


# ---- Filtros biquad ----------------------------------------------------
def biquad(x, b, a):
    """Aplica un filtro IIR de 2.º orden (forma directa I) muestra por muestra."""
    b0, b1, b2 = b / a[0]
    a1, a2 = a[1] / a[0], a[2] / a[0]
    y = np.zeros_like(x)
    x1 = x2 = y1 = y2 = 0.0
    for i, xi in enumerate(x):
        yi = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        x2, x1, y2, y1 = x1, xi, y1, yi
        y[i] = yi
    return y


def pico(x, f, db, q=1.0):
    """Campana: realza o recorta db alrededor de f."""
    A, w = 10 ** (db / 40), 2 * np.pi * f / SR
    al = np.sin(w) / (2 * q)
    b = np.array([1 + al * A, -2 * np.cos(w), 1 - al * A])
    a = np.array([1 + al / A, -2 * np.cos(w), 1 - al / A])
    return biquad(x, b, a)


def estante(x, f, db, tipo):
    """Shelf grave ('bajo') o agudo ('alto')."""
    A, w = 10 ** (db / 40), 2 * np.pi * f / SR
    c, al = np.cos(w), np.sin(w) / 2 * np.sqrt(2)
    s = 2 * np.sqrt(A) * al
    if tipo == 'bajo':
        b = np.array([A * ((A + 1) - (A - 1) * c + s), 2 * A * ((A - 1) - (A + 1) * c), A * ((A + 1) - (A - 1) * c - s)])
        a = np.array([(A + 1) + (A - 1) * c + s, -2 * ((A - 1) + (A + 1) * c), (A + 1) + (A - 1) * c - s])
    else:
        b = np.array([A * ((A + 1) + (A - 1) * c + s), -2 * A * ((A - 1) + (A + 1) * c), A * ((A + 1) + (A - 1) * c - s)])
        a = np.array([(A + 1) - (A - 1) * c + s, 2 * ((A - 1) - (A + 1) * c), (A + 1) - (A - 1) * c - s])
    return biquad(x, b, a)


def pasa_altos(x, f, q=0.707):
    w = 2 * np.pi * f / SR
    al = np.sin(w) / (2 * q)
    c = np.cos(w)
    b = np.array([(1 + c) / 2, -(1 + c), (1 + c) / 2])
    a = np.array([1 + al, -2 * c, 1 - al])
    return biquad(x, b, a)


# ---- Efectos -------------------------------------------------------------
def saturar(x, drive):
    x = x / (np.abs(x).max() + 1e-9)
    return np.tanh(drive * x) / np.tanh(drive)


def impulso_sala(largo, cola):
    """Sala densa: ruido que decae + reflexiones tempranas."""
    n = int(SR * largo)
    t = np.arange(n) / SR
    ir = rng.uniform(-1, 1, n) * np.exp(-t / cola) * 0.35
    for k, s in enumerate([0.007, 0.011, 0.017, 0.023, 0.031]):
        ir[int(s * SR)] += (0.8 - k * 0.12) * (1 if k % 2 == 0 else -1)
    ir = pasa_altos(ir, 250)          # la sala no retumba en graves
    return ir


def convolucion(x, ir):
    n = len(x) + len(ir) - 1
    m = 1 << (n - 1).bit_length()
    return np.fft.irfft(np.fft.rfft(x, m) * np.fft.rfft(ir, m), m)[:n]


def reverb_compuerta(x, mezcla, abierta, cierre=0.03, cola=0.25):
    """Gated reverb: la reverb suena fuerte y se corta de golpe a los `abierta` segundos."""
    hum = convolucion(x, impulso_sala(0.8, cola))
    hum /= np.abs(hum).max() + 1e-9
    n_fin = int((abierta + cierre) * SR)
    gate = np.ones(len(hum))
    i0 = int(abierta * SR)
    gate[i0:n_fin] = np.linspace(1, 0, n_fin - i0)
    gate[n_fin:] = 0
    seco = np.zeros(len(hum)); seco[:len(x)] = x / (np.abs(x).max() + 1e-9)
    return (seco + mezcla * hum * gate)[:max(len(x), n_fin)]


def sala_corta(x, mezcla, cola=0.12):
    hum = convolucion(x, impulso_sala(0.5, cola))
    hum /= np.abs(hum).max() + 1e-9
    seco = np.zeros(len(hum)); seco[:len(x)] = x / (np.abs(x).max() + 1e-9)
    y = seco + mezcla * hum
    # se recorta donde la cola ya no se oye (-60 dB)
    umbral = np.abs(y).max() * 1e-3
    ult = np.nonzero(np.abs(y) > umbral)[0][-1]
    return y[:ult + 1]


def terminar(x):
    x = np.concatenate([np.zeros(int(0.002 * SR)), x])          # 2 ms de silencio
    f = int(0.01 * SR)
    x[-f:] *= np.linspace(1, 0, f)                                # fundido final
    return x / (np.abs(x).max() + 1e-9) * 10 ** (-1 / 20)         # -1 dBFS


# ---- Receta de cada cuerpo ----------------------------------------------
def bombo(x):
    x = estante(x, 70, 5, 'bajo')        # más "pecho"
    x = pico(x, 380, -5, 1.2)            # menos "caja de cartón"
    x = pico(x, 3500, 5, 1.0)            # más click del mazo (se escucha en la mezcla)
    x = saturar(x, 1.8)
    return sala_corta(x, 0.12, 0.08)

def pasa_bajos(x, f, q=0.707):
    w = 2 * np.pi * f / SR
    al = np.sin(w) / (2 * q)
    c = np.cos(w)
    b = np.array([(1 - c) / 2, 1 - c, (1 - c) / 2])
    a = np.array([1 + al, -2 * c, 1 - al])
    return biquad(x, b, a)


def una_polo(x, tau):
    """Seguidor de envolvente: promedio exponencial de |x| con constante tau (s)."""
    k = np.exp(-1 / (tau * SR))
    y = np.zeros_like(x)
    acc = 0.0
    for i, v in enumerate(np.abs(x)):
        acc = k * acc + (1 - k) * v
        y[i] = acc
    return y


def realzar_ataque(x, cuanto=0.9):
    """Transient shaper: sube el golpe inicial respecto del cuerpo que sigue."""
    rapida, lenta = una_polo(x, 0.001), una_polo(x, 0.03)
    g = np.clip((rapida / (lenta + 1e-9)) ** cuanto, 0.6, 3.0)
    return x * g


def redoblante(x):
    """Muestra real + capas sintéticas para que el golpe se defina en la mezcla:
       - "crack": ráfaga de ruido de 5 ms (el palo contra el parche)
       - cuerpo: tono de ~190 Hz que cae de afinación (el parche)
       - bordona: ruido agudo con caída de ~110 ms (el "chas")
       y menos reverb que antes, más corta, para que no tape el ataque."""
    n = int(0.5 * SR)
    t = np.arange(n) / SR
    base = np.zeros(n); base[:min(n, len(x))] = x[:n] / (np.abs(x).max() + 1e-9)
    base = realzar_ataque(base, 0.9)
    base /= np.abs(base).max() + 1e-9

    frec = 165 + 45 * np.exp(-t / 0.012)                      # 210 → 165 Hz
    cuerpo = (np.sin(2 * np.pi * np.cumsum(frec) / SR) * np.exp(-t / 0.07)
              + 0.4 * np.sin(2 * np.pi * np.cumsum(frec * 1.59) / SR) * np.exp(-t / 0.04))
    ruido = rng.uniform(-1, 1, n)
    bordona = pasa_bajos(pasa_altos(ruido, 1800), 11000) * np.exp(-t / 0.11) * (1 - np.exp(-t / 0.0015))
    bordona = pico(bordona, 5200, 4, 0.9)
    crack = pasa_altos(rng.uniform(-1, 1, n), 1200) * np.exp(-t / 0.004)

    def nrm(v): return v / (np.abs(v).max() + 1e-9)
    x = 0.65 * base + 0.38 * nrm(cuerpo) + 0.5 * nrm(bordona) + 0.42 * nrm(crack)

    x = pico(x, 190, 2.5, 1.0)           # cuerpo
    x = pico(x, 520, -4, 1.3)            # menos "caja", que embarra
    x = pico(x, 3200, 3, 1.0)            # presencia del golpe
    x = estante(x, 8000, 2, 'alto')      # aire de la bordona
    x = saturar(x, 1.5)
    return reverb_compuerta(x, 0.42, 0.17, cola=0.25)


def ride_sintetico():
    """Ride de 20": sin muestra, sintetizado por suma de parciales inarmónicos.
       - "ping": racimo de parciales entre 2 y 6,5 kHz con caída media (lo que
         define cada golpe del palo y hace que el ride "marque" el tiempo)
       - "lavado": 170 parciales repartidos de 350 Hz a 11 kHz, los agudos se
         apagan antes que los graves, entran con una pequeña "hinchazón"
       - palo: ráfaga de ruido agudo de 4 ms"""
    dur = 3.2
    n = int(dur * SR)
    t = np.arange(n) / SR
    ataque = 1 - np.exp(-t / 0.0008)

    # Cada parcial del "ping" tiene dos caídas: un golpe muy corto (el "tic" del
    # palo, 25 ms) y una cola media; así cada golpe se recorta sobre el lavado.
    ping = np.zeros(n)
    for f in [2240, 2710, 3260, 3890, 4470, 5120, 5810, 6390]:
        f *= rng.uniform(0.985, 1.015)
        env = 0.7 * np.exp(-t / 0.025) + 0.3 * np.exp(-t / rng.uniform(0.2, 0.35))
        ping += rng.uniform(0.6, 1.0) * np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28)) * env

    lavado = np.zeros(n)
    for f in np.exp(rng.uniform(np.log(350), np.log(11000), 170)):
        tau = float(np.clip(2.2 * (1000 / f) ** 0.45, 0.25, 3.0))
        amp = (f / 1000) ** -0.3 * rng.uniform(0.4, 1.0)
        lavado += amp * np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28)) * np.exp(-t / tau)
    lavado *= 0.5 + 0.5 * (1 - np.exp(-t / 0.04))            # el lavado "florece" apenas

    palo = pasa_altos(rng.uniform(-1, 1, n), 3000) * np.exp(-t / 0.004)

    def nrm(v): return v / (np.abs(v).max() + 1e-9)
    x = (1.0 * nrm(ping) + 0.32 * nrm(lavado) + 0.45 * nrm(palo)) * ataque
    # fundido largo (coseno) del segundo 1,8 al final: la cola se apaga sola, sin corte
    x *= np.where(t < 1.8, 1.0, 0.5 * (1 + np.cos(np.pi * np.clip((t - 1.8) / (dur - 1.8), 0, 1))))
    x = pasa_altos(x, 350)
    x = pico(x, 9500, -3, 0.8)           # que no chille
    return sala_corta(x, 0.06, 0.2)

def tom(abierta):
    def r(x):
        x = estante(x, 110, 4, 'bajo')
        x = pico(x, 4000, 3, 1.0)        # ataque del palo
        x = saturar(x, 1.3)
        return reverb_compuerta(x, 0.5, abierta, cola=0.35)
    return r

def hihat(x):
    return estante(pasa_altos(x, 300), 9000, 2, 'alto')

def platillo(x):
    return sala_corta(estante(pasa_altos(x, 250), 8000, 2, 'alto'), 0.08, 0.2)


RECETAS = {
    'bombo':      ('drum_heavy_kick',    bombo),
    'redoblante': ('drum_snare_hard',    redoblante),
    'hhCerrado':  ('drum_cymbal_closed', hihat),
    'hhAbierto':  ('drum_cymbal_open',   hihat),
    'ride':       (None,                 ride_sintetico),     # sintetizado, sin muestra
    'crash':      ('drum_cymbal_hard',   platillo),
    'tomAgudo':   ('drum_tom_hi_hard',   tom(0.32)),
    'tomGrave':   ('drum_tom_lo_hard',   tom(0.42)),
}

if __name__ == '__main__':
    origen, destino = Path(sys.argv[1]), Path(sys.argv[2])
    destino.mkdir(parents=True, exist_ok=True)
    solo = set(sys.argv[3].split(',')) if len(sys.argv) > 3 else None   # p.ej. "ride,redoblante"
    for pista, (archivo, receta) in RECETAS.items():
        if solo and pista not in solo:
            continue
        if archivo is None:
            y = terminar(receta())
        else:
            x, sr = sf.read(origen / f'{archivo}.flac', always_2d=True)
            assert sr == SR, f'{archivo}: {sr} Hz'
            y = terminar(receta(x.mean(axis=1)))
        sf.write(destino / f'{pista}.wav', y.astype(np.float32), SR, subtype='PCM_16')
        print(f'{pista:11} <- {archivo or "sintetizado":19} {len(y) / SR:.2f} s')

