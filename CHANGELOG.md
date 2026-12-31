# Novedades

Historial de cambios de Carnet de notes. La app muestra este mismo archivo en su ventana de **Novedades** (pulsando el número de versión, junto al título).

<!-- Formato: cada versión empieza con «## X.Y.Z — AAAA-MM-DD» y sigue con una lista de «- ».
     Añade las versiones nuevas arriba y sube el mismo número en js/version.js. -->

## 2.0.0 — 2026-12-31

Una interfaz nueva, ordenada según el trabajo de cada día: **Grupos · Pruebas · Resultados · Programación · Ajustes**. Tus datos y tus notas no cambian.

- **Pruebas y Calificar, en una sola pestaña.** Cada prueba es una **tarjeta** con su fecha, sus criterios, cuántos alumnos tienen ya nota, su peso y su peso real. Al abrirla hay dos apartados: **Calificar** (la tabla de notas) y **Preparar** (nombre, grupos, preguntas y criterios).
- **Por ciclo o por grupo**: elige cómo ver las pruebas. Los ciclos se ven como cajas con sus grupos dentro, y la evaluación filtra las tarjetas de debajo. Por grupo, las pruebas compartidas lo indican («También en 4º B»).
- **Nueva prueba** desde su propia tarjeta: se crea ya en el grupo (o el ciclo) y la evaluación que estás viendo.
- **Resultados** usa el mismo selector: el grupo y la evaluación se mantienen al cambiar de pestaña, y la app recuerda dónde estabas aunque cierres el navegador.
- **Grupos**, pestaña propia: tus grupos y sus alumnos. Con las flechas ▲▼ de la lista **ordenas ciclos y grupos** a tu gusto, y ese orden se usa en toda la app.
- **Etiquetas de alumnos**: marcas cortas (NEAE, Refuerzo, Repetidor…) que se ven como **galletas de color** junto al nombre al calificar, en Resultados y en Grupos. Al pasar el ratón aparece un lápiz: pulsa una (o **+ etiqueta**) para añadir, quitar o cambiar el color. El color de una etiqueta es el mismo en todos los alumnos.
- Las **observaciones** pasan a llamarse **anotaciones** y viven solo en la **ficha** del alumno. Al actualizar, las cortas se convierten solas en etiquetas («NEAE, refuerzo» → dos etiquetas); las largas se quedan enteras como anotaciones.
- **Programación**, pestaña propia: los criterios con tu redacción y sus porcentajes, y el cálculo de notas (redondeo, pesos de las evaluaciones, la final).
- **Cerrar el curso** (*Ajustes → Curso*): al terminar el curso se descarga una copia de seguridad, el curso pasa a un **archivo de cursos cerrados** en solo lectura y empiezas el siguiente, con la misma configuración o de cero. Los cursos cerrados se consultan, imprimen y exportan a Excel desde el **selector de curso** de arriba; para corregir algo, «Permitir cambios».
- **Ajustes**, solo para la app: *Datos y copias*, *Curso*, *Contraseña*, *Aplicación* (tema, instalar, guía, manual y versión) y **Zona de peligro**.
- **Borrar todos los datos** dice exactamente qué se borra, ofrece guardar antes una copia y el botón no se activa hasta que escribes el nombre del curso. Lo mismo para borrar un curso cerrado del archivo.
- **Datos de ejemplo**: solo se pueden cargar con la app vacía. Mientras los usas, un aviso fijo lo recuerda, con un botón para borrarlos y empezar con tus datos.
- La **ficha del alumno**, más ancha y más limpia: las tres evaluaciones en **columnas**, una al lado de otra, y las etiquetas junto a las anotaciones. Los criterios salen solo con su código, sus pruebas y su nota, y **cualquier nota se puede pulsar** para ver de dónde sale, como en Resultados. Las descripciones aparecen al pasar el ratón por el código o, todas a la vez, con «Ver la descripción de los criterios».
- Para añadir una **etiqueta que ya usas**, pulsa en el campo: sale la lista de las del curso, que se filtra al escribir.
- En *Grupos*, el botón **✎ Ficha** de cada alumno se ve como botón, con un **punto azul** si tiene anotaciones.
- Pulsando el **logo o el nombre** de la app vuelves al inicio: la lista de pruebas del grupo en el que estabas.
- **Manual de uso** dentro de la app: pulsa **?** arriba y se abre en la parte que explica la pantalla en la que estás. Incluye *Empezar en 10 minutos* (con capturas), *Cómo hago para…*, cómo se calculan las notas con un ejemplo hecho a mano, cerrar el curso, privacidad y copias, preguntas frecuentes y una **chuleta de una página** para imprimir. Funciona sin conexión.
- El Excel exportado conserva las tildes en el nombre del archivo.

## 1.11.0 — 2026-12-28

- **Cuánto cuenta cada criterio, por evaluación** (*Ajustes → Criterios*). Sin hacer nada, **todos cuentan igual** y el reparto se ajusta solo. Si escribes el porcentaje de algún criterio, esa evaluación pasa a ser tuya: los demás empiezan con el reparto igual y tienen que sumar 100 % (si no, la evaluación no se calcula y Resultados dice por qué). **«Todos por igual»** vuelve al reparto automático y **«Ajustar a 100 %»** corrige la suma manteniendo las proporciones. Desaparece la casilla de peso de cada criterio. **La actualización no cambia ninguna nota**: si tenías pesos distintos de 1, el reparto automático los sigue respetando (aparece «Según los pesos anteriores»), y la evaluación continua se calcula como antes mientras no escribas porcentajes.
- **Pruebas, más ordenadas**: eliges ciclo y evaluación y ves una **tabla** con sus pruebas: grupos, criterios, alumnos calificados, **peso** (editable ahí mismo) y **peso real**, es decir, cuánto acaba contando cada prueba en la nota según sus criterios. Al pulsar una se abre su ficha, con un botón para volver. *Nueva prueba* la crea ya en ese ciclo y evaluación.
- **Una prueba sin criterios no se puede calificar**, y si ya tenía notas, su evaluación no se calcula hasta marcarle al menos uno.
- **Ajustar a mano el boletín** de un alumno: en Resultados, pulsa su boletín y elige otra nota, con un motivo. Queda marcada con ✎ y se exporta.
- **Término de la calificación** junto al boletín: IN, SU, BI, NT, SB (se puede quitar en *Ajustes → Criterios*).
- **Observaciones de cada alumno**, en su ficha o en *Ajustes → Grupos y alumnos*, con una marca 📝 junto a su nombre al calificar y en Resultados. Van cifradas con el resto si tienes contraseña y **no** salen en el Excel exportado.
- La app **aprovecha todo el ancho** en pantallas grandes.

## 1.10.0 — 2026-12-09

- **Más formas de pasar la nota a entero** en el boletín: redondear (desde ,50), **académico** (desde ,75), truncar, **siempre hacia arriba** y **personalizado** (eliges a partir de qué decimal se sube, por ejemplo 0,60). Se aplica a la nota con 2 decimales que ves en pantalla.
- **Una regla para cada evaluación y otra para la nota final** (*Ajustes → Cálculo de notas*). Por ejemplo: las evaluaciones truncan y la final siempre sube.
- Elige **qué nota de cada evaluación pasa a la final**: la exacta o la del boletín.
- En **Resultados**, pulsa cualquier nota para ver **de dónde sale**: las pruebas y preguntas de cada criterio, los criterios de cada evaluación, las evaluaciones de la final y la regla del boletín, con la cuenta hecha.
- Los ajustes que tenías se mantienen: si truncabas, ahora truncan todas las evaluaciones y la final.

## 1.9.0 — 2026-12-08

- **Guía «Antes de empezar»** la primera vez que se abre la app: por qué hay que **instalarla** (Safari en iPhone y iPad borra los datos de las webs que no se abren en 7 días; otros navegadores, al borrar el historial o cuando falta espacio), por qué ponerle **contraseña** (son datos personales de menores) y por qué guardar **copias de seguridad** (no hay nube). Cada paso tiene su botón y se marca ✓ cuando ya está hecho.
- Sale una sola vez, también a quien ya usaba la app, salvo que ya lo tenga todo hecho. Se puede volver a ver en *Ajustes → Datos y copias*.

## 1.8.1 — 2026-12-08

- El **Excel exportado** también lleva **todos los criterios** de la materia, como Resultados. Donde no hay nota pone «–».

## 1.8.0 — 2026-12-08

- En **Resultados** salen siempre **todos los criterios** de la materia. Los que aún no aparecen en ninguna prueba se ven atenuados y con «–», como recordatorio.
- Debajo de la tabla, la lista de **criterios sin evaluar**. En la nota final aparece como aviso: si hay que valorarlos todos, falta alguna prueba que los incluya.
- Las casillas sin nota muestran «–». Los criterios sin evaluar **no cuentan** en la nota (no son un 0).

## 1.7.1 — 2026-12-08

- Los puntos se comparan con **2 decimales**: tres preguntas de 3,333 ya cuentan como una prueba sobre 10, sin aviso.
- Las **preguntas sin criterio** se avisan solo en la prueba, no cada vez que se pulsa *Calificar* (a veces son a propósito, como unos puntos de presentación).
- El icono de aviso se lee mejor en **modo oscuro**.
- Al **duplicar** una prueba, la copia vuelve a avisar si sus puntos no cuadran.

## 1.7.0 — 2026-12-08

- **Comprobación de los puntos**: si las preguntas no suman la nota sobre la que se califica la prueba (por ejemplo, 9 puntos en una prueba sobre 10), aparece un aviso con un botón para ajustarlo.
- Al pulsar **Calificar**, si hay algo que revisar (puntos que no cuadran, prueba sin grupos o sin preguntas, preguntas sin criterio) se avisa antes. Se puede ajustar, volver a la prueba o calificar igualmente.
- Cuando los puntos cuadran, se ve un ✓ junto al total.

## 1.6.1 — 2026-12-08

- Los **desplegables** (prueba, grupo, evaluación…) ya no cortan el texto, y tienen la misma flecha en todos los navegadores y en modo oscuro.

## 1.6.0 — 2026-12-08

- **Marcador de versión** junto al título. Al pulsarlo se abren estas novedades.
- Después de una actualización, el marcador lleva un punto y aparece un aviso hasta que se leen las novedades.

## 1.5.0 — 2026-12-08

- **Contraseña opcional** (*Ajustes → Contraseña*): cifra los datos del dispositivo y las copias de seguridad. Se pide al abrir la app y tras un rato sin usarla (15 minutos por defecto, se puede cambiar).
- Botón 🔒 para **bloquear** la app al momento.
- Las copias de seguridad van **cifradas**; al cargar una, se pide su contraseña. Si hace falta, se puede guardar también una copia sin cifrar.
- Aviso de que el **Excel exportado no va cifrado**.
- Al crear una prueba ya **no se marca ningún grupo**. Los grupos aparecen **clasificados por ciclo** y, al elegir uno, los de otro ciclo se quedan en gris.

## 1.4.0 — 2026-12-08

- Botón **Instalar** en la cabecera mientras la app no está instalada. En iPhone y iPad muestra los pasos para añadirla a la pantalla de inicio.
- En *Ajustes → Datos y copias*: si la app está instalada y si el navegador protege sus datos.

## 1.3.0 — 2026-12-08

- **Publicada** en https://darmin-ddr.github.io/carnet-de-notes/
- **Se actualiza sola**: cada publicación renueva la copia guardada, y si la app estaba abierta se recarga al volver a ella (con aviso «App actualizada»).
- En *Ajustes* se ve la versión y la publicación.

## 1.2.2 — 2026-12-08

- En el ordenador el contenido **aprovecha mejor el ancho** de la pantalla.
- El botón de tema pasa a la derecha de las pestañas.

## 1.2.1 — 2026-12-08

- Al marcar criterios en una pregunta ya no aparecen sus textos debajo (llenaban la pantalla). Para consultarlos, botón **ⓘ** junto al ciclo, con los criterios de la prueba resaltados.

## 1.2.0 — 2026-12-08

- **Ajustes en pestañas**: Grupos y alumnos, Criterios, Cálculo de notas, Datos y copias, y Apariencia.
- Grupos como lista (separada por ciclo) con el detalle al lado.
- Explicación de cómo se calculan las notas.

## 1.1.1 — 2026-12-08

- Botones, campos y desplegables con el **mismo tamaño** (más grandes en pantallas táctiles).
- En Resultados y Calificar, el grupo se elige en un **desplegable**, ordenado por ciclo; las evaluaciones quedan siempre debajo.

## 1.1.0 — 2026-12-08

- **Criterios oficiales de Aragón** para Francés de ESO: 1º y 2º (15 criterios) y 3º y 4º (16 criterios). Cada grupo usa los de su ciclo.
- Cada prueba elige **sobre cuánto se califica** (10, 20, 100…).
- **Modo oscuro**: automático, claro u oscuro.

## 1.0.0 — 2026-12-08

- Primera versión: diseñar pruebas con preguntas y criterios, calificar por pregunta o con nota global, y ver la nota de cada criterio, de cada evaluación y la final.
- Ficha de cada alumno.
- Importar alumnos desde una plantilla Excel y exportar las notas a Excel.
- Copias de seguridad, funcionamiento sin conexión e instalación como app.
