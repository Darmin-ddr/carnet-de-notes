# Carnet de notes

App web instalable (PWA) para evaluar por criterios (LOMLOE) en Francés:

1. **Ajustes** – importar alumnos desde plantilla Excel, criterios de evaluación (con peso), forma de calcular la nota final y la del boletín, tema claro/oscuro.
2. **Pruebas** – crear exámenes/trabajos: preguntas, puntos, nota máxima (sobre 10, 20…) y criterios que evalúa cada pregunta.
3. **Calificar** – meter notas por pregunta o una nota global del examen.
4. **Resultados** – nota por criterio, por evaluación y final; ficha de cada alumno; exportar a Excel.

## Privacidad

Las notas se guardan **solo en el dispositivo** (localStorage del navegador). No se envía nada a ningún servidor.
Para pasar datos entre ordenador y móvil, o como copia de seguridad: *Ajustes → Guardar copia / Cargar copia* (archivo `.json`).

## Criterios de evaluación

Vienen incluidos los criterios oficiales de **Segunda Lengua Extranjera: Francés** del currículo de ESO de Aragón
(Orden ECD/1172/2022, anexo II, documento [02.32] de educa.aragon.es), en `js/curriculo.js`:

- **1º y 2º ESO**: 15 criterios.
- **3º y 4º ESO**: 16 criterios.

Cada grupo usa el conjunto de su ciclo (se deduce del nombre del grupo: «4º A» → 3º y 4º ESO; se puede cambiar).
Una prueba solo puede asignarse a grupos del mismo ciclo. Los textos se pueden concretar en *Ajustes*
y restaurar los oficiales en cualquier momento. Para añadir otra materia o etapa, se añade un bloque a `js/curriculo.js`.

## Cómo se calcula

- **Nota de una prueba en un criterio** = puntos obtenidos en las preguntas de ese criterio ÷ sus puntos máximos × 10.
  Si el alumno tiene alguna nota en la prueba, las preguntas en blanco cuentan como 0; si no tiene ninguna, no se presentó y la prueba no le cuenta.
  En modo *nota global*, la nota (sobre la escala de la prueba: 10, 20…) se pasa a /10 y se aplica a todos los criterios de la prueba.
- **Criterio en una evaluación** = media (ponderada por el peso de la prueba) de sus notas en las pruebas de esa evaluación.
- **Nota de la evaluación** = media ponderada (peso del criterio) de los criterios evaluados.
- **Final** = media ponderada de las evaluaciones, o *evaluación continua* (todos los criterios del curso).

## Publicar en GitHub Pages

Settings → Pages → *Deploy from a branch* → `main` / `(root)`.
Es una web estática: no hay que compilar nada.

## Actualizaciones y modo sin conexión

Misma estrategia que Capitalia y By Heart: *primero la red*. Cada vez que se abre, la app intenta
descargar la última versión de GitHub Pages (sin pasar por la caché del navegador). Si no hay
conexión o el servidor no responde en 3 s, usa la copia guardada en el dispositivo.
El service worker se actualiza solo, sin avisos.

Todas las apps de la cuenta comparten dominio en GitHub Pages (y por tanto almacenamiento):
las claves de `localStorage` llevan el prefijo `carnet-de-notes:` y las cachés `carnet-`.

## Publicar una actualización

1. Hacer los cambios.
2. Subir el número de versión en `js/version.js` (renueva entera la copia sin conexión; se ve en *Ajustes*).
3. Si se añade un archivo nuevo, añadirlo a la lista `ASSETS` de `sw.js`.
4. `git push`. La próxima vez que se abra la app con conexión, ya será la versión nueva.

## Probar en local

```
python -m http.server 8765
```
y abrir http://localhost:8765
