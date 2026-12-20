# Caja de ritmos: cómo está conectada al cancionero

Todo el módulo vive en **`js/bateria.js`**: CSS, HTML y JS en un solo archivo, sin librerías.
Se encapsula bajo `#drum-machine-app` (la pestaña) y `#dm-companion` (el mini-reproductor).
Todas sus clases empiezan con `dm-`. Desde afuera sólo se ve `window.SongbookBeats`.

## 1. La pestaña

`index.html`:

```html
<button data-modo="bateria">🥁 Batería</button>              <!-- en la barra de modos -->
<section class="vista" id="vista-bateria"><div id="drum-machine-app"></div></section>
<script src="js/bateria.js"></script>                       <!-- después de sonido.js -->
```

En `app.js`, `setModo(m)` agrega el modo `'bateria'` y le avisa al módulo qué se ve.
**La batería no se para al cambiar de pestaña.**

```js
if (m === 'bateria') SongbookBeats.mostrar();
else { SongbookBeats.ocultar(); SongbookBeats.vistaCancionero(true); }
```

## 2. Montaje y mini-reproductor

Se monta una vez al arrancar. El mini-reproductor flotante lo crea el módulo solo.

```js
SongbookBeats.montar({
  contenedor: $('#drum-machine-app'),       // null en la ventana del lector
  soloReproduccion: SOLO_LECTOR,            // el lector no guarda nada
  obtenerContexto: Sonido.contexto,         // mismo AudioContext que la maqueta
  irAEditar: () => setModo('bateria'),      // botón "Volver a editar"
  irAlCancionero: () => setModo('editar'),  // "▶ Sobre el cancionero" de la biblioteca
  cancionActual: () => ({ id, titulo, beatId }),
  asignarACancion: id => { cancion.beatId = id; guardar(); },
});
```

## 3. Un beat por canción (`beatId`)

- Cada canción guarda `beatId`: el id de un beat de la biblioteca, o `null`.
- Al abrir un tema se llama `SongbookBeats.alAbrirCancion(cancion)`:
  - Si la batería está parada y sin cambios, carga ese beat.
  - Si está sonando, o si hay cambios sin guardar, lo **ofrece** en el mini-reproductor ("Este tema tiene base: … Cargar").

## 4. Sincronía con la maqueta

`Sonido.reproducir()` ahora devuelve `{ t0, pulso }`: cuándo arranca la maqueta en el AudioContext y desde qué pulso.

```js
const arranque = Sonido.reproducir(...);
SongbookBeats.sincronizarInicio(arranque, maqueta.tempo);  // al darle play a la maqueta
SongbookBeats.sincronizarFin();                            // en finReproduccion()
```

- La batería sólo arranca sola si el tema tiene esa base asignada, o si ya estaba sonando. En ese caso se re-alinea.
- Mientras la maqueta suena, la batería toca a su tempo.
- Al parar la maqueta, la batería vuelve a como estaba antes.
- Se puede apagar con "con la maqueta" en el mini-reproductor.

## 5. Datos (localStorage)

| Clave | Qué guarda |
|---|---|
| `cancionero.bateria.biblioteca` | beats guardados |
| `cancionero.bateria.borrador` | el beat que se está editando (autoguardado) |
| `cancionero.bateria.prefs` | volumen, mini-reproductor achicado, sincronía |
| `cancionero.bateria.pack` | marca de que el pack inicial ya se cargó una vez |

Un beat tiene esta forma:

```js
{ id, nombre, genero, bpm, swing, swingEn: 8|16, patrones: { A, B, F } }
```

Cada patrón tiene una fila de 16 caracteres por pista: `-` apagado, `g` ghost, `x` normal, `X` acento.

Además de lo de arriba, cada beat guarda `kit`, `sala` (de 0 a 100) y `humano` (sí/no).

## 6. Agregar un género

Sumar una entrada a `GENRES_DB` en `js/bateria.js`. Las pistas que no se escriben quedan en silencio. Las filas cortas se completan con `-`.

## 7. Kits de sonido

- Cada kit se **sintetiza una sola vez** en un `OfflineAudioContext` y queda "grabado", con varias tomas por cuerpo. Después se toca como si fueran muestras.
- Para agregar un kit, sumar una entrada a `KITS` con sus 8 recetas:
  - una receta es una función `(h, d, x)` que toca un golpe en `d`;
  - `h` trae las herramientas de síntesis;
  - `x` cambia en cada toma, para que no suenen todas iguales.
- `sr` y `bits` sirven para hacer un kit "digital": se graba a menos frecuencia y con menos bits.
- Las muestras propias (WAV, MP3…) se guardan en IndexedDB: base `cancionero-bateria`, almacén `muestras`, una por cuerpo.
  - No viajan en el JSON ni en el enlace.
  - Donde no hay muestra cargada, suena el kit acústico.
