# Carnet de notes

App web instalable (PWA) para evaluar por criterios (LOMLOE) en Francés:

1. **Ajustes** – importar alumnos desde plantilla Excel, criterios de evaluación (con peso), forma de calcular la nota final y la del boletín.
2. **Pruebas** – crear exámenes/trabajos: preguntas, puntos y criterios que evalúa cada una.
3. **Calificar** – meter notas por pregunta o una nota global del examen.
4. **Resultados** – nota por criterio, por evaluación y final; ficha de cada alumno; exportar a Excel.

## Privacidad

Las notas se guardan **solo en el dispositivo** (localStorage del navegador). No se envía nada a ningún servidor.
Para pasar datos entre ordenador y móvil, o como copia de seguridad: *Ajustes → Guardar copia / Cargar copia* (archivo `.json`).

## Cómo se calcula

- **Nota de una prueba en un criterio** = puntos obtenidos en las preguntas de ese criterio ÷ sus puntos máximos × 10.
  Si el alumno tiene alguna nota en la prueba, las preguntas en blanco cuentan como 0; si no tiene ninguna, no se presentó y la prueba no le cuenta.
  En modo *nota global*, la nota (sobre 10) se aplica a todos los criterios de la prueba.
- **Criterio en una evaluación** = media (ponderada por el peso de la prueba) de sus notas en las pruebas de esa evaluación.
- **Nota de la evaluación** = media ponderada (peso del criterio) de los criterios evaluados.
- **Final** = media ponderada de las evaluaciones, o *evaluación continua* (todos los criterios del curso).

## Publicar en GitHub Pages

Settings → Pages → *Deploy from a branch* → `main` / `(root)`.
Es una web estática: no hay que compilar nada.

## Publicar una actualización

1. Hacer los cambios.
2. **Subir el número de versión** en `js/version.js` (si no, la app instalada no se entera).
3. Si se añade un archivo nuevo, añadirlo a la lista `ASSETS` de `sw.js`.
4. `git push`. Al abrir la app, aparecerá «Hay una versión nueva → Actualizar».

## Probar en local

```
python -m http.server 8765
```
y abrir http://localhost:8765
