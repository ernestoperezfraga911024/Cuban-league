# Director deportivo · director-v1

Temporada 2026/27. La única revisión de IA es la [diaria de los 19](director-daily.md). La Previa privada de 48 h, el informe privado de Mercado de 25 h y la revisión de una hora están retirados. No planificarlos, comprobar su entrega, reactivarlos ni avisar de su ausencia. Las recomendaciones de la página y el [último once](director-last-xi.md) usan la selección diaria vigente o el cálculo normal. Se conservan el historial, los datos de cuenta y las simulaciones.

## Control del calendario

Consultar en main las instrucciones del proyecto y las incidencias aplicables. Usar la conexión de Cuban League. Comprobar solo fechas, partidos y hora de inicio, sin consultar informes, cuentas ni saldos. Anotar el SHA y la verificación según [la guía de registro](audit-guide.md).

```sql
select day, kickoff, games, checked_at from private.director_calendar
where kickoff > now()-interval '3 days' order by kickoff;
```

Consultar los horarios confirmados en la [jornada de LaLiga](https://www.laliga.com/laliga-easports/resultados/2026-27/jornada-17) sustituyendo el número. Revisar cambios de los próximos siete días y la siguiente jornada sin hora cuando se acerque, aunque sea entre semana. Comparar con el cierre de la liga de Mister si hay evidencia. Los horarios españoles se convierten desde Europe/Madrid. No extrapolar por día de la semana. Si los diez partidos y sus horas regulares se verifican y son nuevos o cambiaron, usar exclusivamente:

```sql
select private.plan_director(DIA, JUEGOS::jsonb);
```

JUEGOS es el array de diez ternas de identificadores de catalog/players.json y hora UTC, como en la migración director_reports. Verificar el resultado con la consulta de control. No reenviar datos iguales. Una fecha provisional sin hora o una jornada partida por adelantos exige contrastar primero con Mister. No intentar reabrir una jornada, inventar partidos, reprogramar por un partido suelto ni desplazar una jornada confirmada por una con hora desconocida. Avisar si no se puede verificar el corte.

Tras una modificación verificar que el primer horario coincide con la entrada de la misma jornada en `public.director_league_sports.calendar`. Informar solo de cambios confirmados e incidencias de calendario. Este control no programa otras tareas.

## El Desafío y los resultados del Director

El [lote diario](director-daily.md) guarda los 19 pronósticos deportivos y las comparaciones sin ejecutar otra revisión. Se usa la última publicación diaria válida anterior al primer partido. No reconstruir pronósticos anteriores desde la plantilla actual. La comparación se refiere al once sugerido, independientemente de lo que el participante haya alineado.

### Titularidad del 70 % para la liga y comparación privada de J17 a J21

Desde J17, la fórmula del 70 % es la principal para los 19 participantes, en el panel, las simulaciones y los informes. Si la probabilidad efectiva de ser titular es menor del 70 %, se usa la media de escenarios de inicio, suplencia y ausencia. El cálculo ya incluye las ausencias a cero. A partir del 70 % inclusive se mantienen los seis factores. El método sigue activo después de la J21. Los estilos alternativos parten de esa misma proyección.

En el análisis diario de J17 a J21, `plans.balanced` guarda el once oficial calculado con el 70 %. El campo privado `trial70` del protocolo existente transporta el once de la fórmula anterior únicamente para comparación. La fórmula anterior mantiene los seis factores salvo la excepción ya vigente de omisión en todas las fuentes. Esta comparación usa la misma plantilla, la misma captura, las mismas formaciones y el mismo capitán de Equilibrado con su multiplicador, incluso si no hay capitán. El cálculo de IA queda aparte. No sustituir las decisiones del algoritmo por la revisión privada ni publicar el once anterior.

En la relectura del lote diario comprobar también la cobertura privada, sin sacar los onces del proceso local. Contrastar el número de parejas con el de onces equilibrados y apuntar en checks la cobertura y las faltas. Un recibo correcto del informe por sí solo no garantiza que se guardara la prueba. Si faltan parejas, indicar cobertura parcial y conservar lo guardado. Una jornada pasada nunca se rellena.

```sql
select count(*) as parejas_70
from private.director_trial70
where day=DIA and kickoff=INICIO;
```

El Desafío puntúa el once del 70 %. Los 19 perfiles comparan su once real, el algoritmo y el Director IA de su propio informe diario. La comparación del 70 % con la fórmula anterior se conserva como control interno y no se muestra en Desafío. En el resumen, base representa el método anterior y trial el del 70 %. Un saldo positivo es una ganancia del 70 % frente al anterior. Cuenta cada plantilla una vez por jornada, incluidos los empates. Solo puntúa parejas completas. Se excluyen del total provisional las que esperan alguna nota, tienen discrepancias o siguen con partidos aplazados. Los minutos ausentes confirmados valen cero. Los cambios de notas se reflejan al volver a consultar.

La comprobación interna de J17 a J21 se conserva sin generar informes privados. No modificar horarios ni cambiar la fórmula automáticamente.

## Evidencia del motor de puntuaciones

Conservar las capturas privadas fuera del repositorio.

- Si falta scoresAt, señalar la cobertura incompleta y marcar el informe parcial. Con datos, distinguir la media de las n puntuaciones de Mister del pronóstico base. Indicar el total con el multiplicador y la ganancia para el once. No volver a descontar la titularidad. Cuando aparece `byRole`, la proyección ya usa la probabilidad efectiva de ser titular, los minutos como suplente y las ausencias. `unlistedBy` indica la excepción de omisión por las fuentes. Distinguir siempre la estimación interna del porcentaje publicado. Para el resto, la titularidad pesa el 5 %. La muestra de los últimos cinco partidos y los goles de contexto no son la media de temporada.
- Usar la simulación para explicar el riesgo de la decisión. bestExtra es la fracción de escenarios en que aporta el mayor extra entre los elegibles del once. above15 cuenta totales superiores a 15, atMostZero incluye las ausencias y unused estima que se quede sin jugar. Son fracciones de 0 a 1. Comparar dos candidatos con una cifra y una condición para cambiar. Aclarar si falta el pronóstico de la jornada.
- Para modificar la decisión matemática, aportar evidencia reciente específica sobre convocatoria, rol, lesión, rotación, rival o balón parado. Conservar model y pick por separado. No alterar notas, pesos ni probabilidades. Los informes cerrados se evalúan contra la ficha y el resultado publicado. Si discrepan, dejar pendiente la comparación.

El cálculo compara el **extra** que aporta el brazalete sobre la puntuación normal del once. Menos de 5 millones da ×3, desde 5 hasta 10 incluidos da ×2 y más de 10 da ×1,5. Cuenta una vez el redondeo del juego. Los puntos son estimaciones. Mantener separadas la proyección matemática y la decisión con la información externa. La IA nunca modifica porcentajes de fuentes ni datos deportivos.

## Historial

Conservar los identificadores, probabilidades y multiplicadores observados al decidir, con la versión y SHA de cada corrida. Comparar dos selecciones congeladas sobre la misma captura, model y pick. No atribuir a la herramienta la alineación que finalmente confirmó el participante.

- Medir titulares acertados sobre los verificables y mostrar cobertura sobre once. Brier es la media del error cuadrático de las probabilidades publicadas frente a salir de inicio (0 o 1). Excluir probabilidades desconocidas y mostrar el número de observaciones. Menor es mejor.
- Comparar el extra obtenido frente a la alternativa y al capitán matemático. Conservar ceros y negativos reales. Si falta puntuación de un futbolista, es provisional o hay desacuerdo, no suponer cero ni publicar diferencia total. Solo comparar puntos del once con cobertura completa de ambas selecciones. Distinguir resultado del jugador y decisión de alinearlo.
## Jugadores sin respaldo de las fuentes

Desde la J17, el Director distingue entre una previsión pendiente y la ausencia en una previsión completa. La publicación reúne a todos los titulares y alternativas de las fuentes. Antes de interpretar una omisión se comprueban las once identidades titulares de cada una de FutbolFantasy, Comuniate y Jornada Perfecta en el partido correspondiente. Predicted11 cuenta solo si aporta votos completos. Una alternativa, incluso de una sola fuente, conserva su pronóstico. Un 0 % explícito sigue descartado.

Cuando falta el pronóstico, el Director toma por fecha de partido las últimas cuatro oportunidades de ser titular. Antes de elegirlas excluye las bajas confirmadas por lesión, roja directa, doble amarilla o acumulación de amarillas. Mister las señala en partidos ya disputados y sin nota. El paquete deportivo incorpora solo las jornadas por jugador en `scoring.unavailable`. Conserva las suplencias y los partidos sin minutos sin baja confirmada. La estimación interna sigue siendo (titularidades + 1) / (oportunidades + 2). La continuidad y el historial previo al regreso aplican la misma exclusión. Una baja vigente sigue impidiendo la alineación. Los paquetes antiguos sin esta información conservan su cálculo anterior. El historial de puntos y los escenarios de suplencia mantienen las ausencias reales.

En caso de omisión el Director estima un 10 % de opciones de salir de inicio. Es una hipótesis interna que se revisará con más jornadas, nunca una cifra de las fuentes. El cálculo usa directamente las distribuciones de titular y de no titular. Esta última incluye los puntos desde el banquillo y los partidos sin minutos a cero. No sumar otro descuento ni modificar la media de notas, los porcentajes publicados o los informes históricos. Si falta confirmar la cobertura, estimar la titularidad con el historial y aplicar el mismo límite del 70 %. Lesiones y sanciones mantienen prioridad.

En la revisión del 15/12/2026 se contrastó la primera publicación editorial-v6 de cada club en J13–16 con las fichas de Mister. Entre 266 casos sin mención y con al menos dos notas anteriores, 22 fueron titulares. Para verificar el ajuste a la hora de decidir, se tomó la última publicación disponible una hora antes del primer partido de cada jornada. Con la misma exigencia de notas previas y cobertura comprobada, hubo 291 casos. De ellos, 17 salieron de inicio, 72 entraron después y 202 no jugaron. El error absoluto medio en ese grupo pasó de 2,89 a 1,36 puntos. Son ventanas distintas de las mismas cuatro jornadas, con plantillas actuales y sin reconstruir bajas históricas. La muestra se concentra en J13 y J15. Es una comprobación retrospectiva de las proyecciones individuales, sin validar todavía una ganancia de puntos del once.

## Validación de la proyección de puntos

El lector privado usa el mismo control de concurrencia y sesión que el mercado. Revisa a las 23:30 y 06:30 UTC hasta el final de la temporada. Solo solicita fichas pendientes, cambios de club, equipos con un nuevo partido transcurrido o revisiones semanales en competición. Las capturas originales se conservan en privado. Las notas visibles se agrupan una vez por lote. La consulta del perfil reutiliza la respuesta privada existente.

Para reproducir la evaluación usar Node con `node scripts/director-backtest.cjs "$D/study.json" 15 16` sobre una captura fuera del repositorio. El fichero contiene scoring y calendar del paquete privado, market con el contenido de la instantánea pública, rows con jornadas publicadas y past con históricos evaluados, titulares oficiales, prediction_published_at, players y candidates de la predicción. Conservar todos los registros de la temporada necesarios para las fechas a medir. Se corta una hora antes del primer partido, sin lesiones actuales, precios actuales ni pronósticos publicados más tarde. Se compara la base de un futbolista, sin reconstruir una plantilla o un precio histórico.

Corte del 14 de diciembre de 2026, antes del último partido de la J16. En J9–14 se probaron seis combinaciones con 5 % fijo, eligiendo por error absoluto medio de las notas numéricas. En J15 y J16 se mantuvo la combinación de temporada 25 %, últimas cinco 15 %, campo 15 %, rival 20 %, mediana 20 % y titularidad 5 %.

| Grupo en la prueba reservada | Casos | Anterior | Media simple | Proyección |
| --- | ---: | ---: | ---: | ---: |
| Actuaciones comparables | 539 | 3,233 | 2,991 | 2,896 |
| Candidatos con nota comparables | 350 | 3,155 | 3,080 | 2,993 |
| Candidatos incluyendo ausencias identificadas | 388 | 3,160 | 3,248 | 3,153 |

Errores absolutos medios en puntos. Menor es mejor. La muestra usa jugadores del mercado actual, identidad de club contrastada con rival y fecha, notas que pueden haber sido corregidas y solo predicciones archivadas a tiempo. Las ausencias documentadas equivalen a cero para el once y se excluyen de la media de notas. La mejora en candidatos al incluir ausencias es pequeña. Estos resultados no miden todavía cuántas veces se elige al mejor capitán ni el efecto de la IA. Para eso se requieren los cierres futuros con precios y selecciones congelados.

## Análisis común y sanciones

La [revisión diaria de los 19](director-daily.md) usa exclusivamente datos deportivos públicos y se almacena aparte. La revisión diaria y el cierre incorporan las sanciones verificadas por código antes de calcular el once.

## Actuaciones extraordinarias

Desde el 22 de diciembre, evaluar de nuevo cada proyección de PT, DF, MC y DL.
Usar todas las notas de Liga de la temporada conocidas al corte por hora de partido,
sin brazalete, incluidos ceros y negativos. Las ausencias no son notas.
Con menos de ocho apariciones puntuadas no ajustar. El máximo debe ser de al menos
10, superar por al menos 6 la mediana de las demás y por 5 la segunda nota.
Si se acerca otra nota o se repite el máximo, vuelve a contar completo.

Conservar un 75 % del exceso sobre la mediana. Conservar un 25 % cuando el
partido sea el único con gol (incluidos penaltis) o, a falta de gol, el único
con asistencia. Moderar esa reducción al 75 % cuando un perfil válido de al
menos seis titularidades acredite un tiro a puerta por partido o dos pases
clave por partido, respectivamente. En portería aplicar el 25 % a la única
fecha con penalti parado o a seis paradas o más si son un máximo único y
superan la mediana en al menos tres. Exigir tres titularidades adicionales
de 60 minutos con paradas registradas en las acciones cerradas para esto último.
Sin evidencia de un hecho aislado conservar el 75 %. Contar partidos distintos,
aunque se marque varias veces en uno. Una repetición del hecho vuelve a moderar
el descuento y una puntuación comparable lo elimina.

La observación conserva una parte de su probabilidad en la nota real y el
resto en la mediana. Dividir las medianas no enteras entre sus dos enteros
adyacentes antes de redondear el bono. Ajustar los datos personales una sola
vez por componente, también en los escenarios de suplente, las simulaciones
conjuntas y el cálculo de alternativas. La media mostrada, las referencias
de liga y rival, la probabilidad de ser titular, la regla del 70 %, el
historial, el Desafío cerrado y los puntos de Mister siguen intactos.

La migración director_scoring_events incorpora highlights con los símbolos
g, p, a y s de apariciones puntuadas. Publica solo días válidos del mismo
jugador y omite el bloque si la evidencia está incompleta. Reutilizar la
lectura habitual. Tras integrar, sincronizar director-last-xi, director-push
y director-league-push desde el paquete de main. La reversión del código
puede conservar este campo opcional, que las versiones anteriores ignoran.

### Acciones y reentrenamiento tras el cierre

Desde la J17 de 2026/27, la publicación sigue exigiendo los 19 participantes y diez partidos terminados. El histórico admite un único titular sin ficha de mercado cuando el club tiene diez titulares identificados y once identidades distintas en su acta oficial evaluada. Todas las fichas de mercado deben ser válidas. Una baja médica, una nota ausente y una puntuación de cero conservan significados distintos.

El proceso privado director-training-2627 revisa cada cinco minutos la revisión, la generación de restauración y las fechas de cierre. Solicita el trabajo director-training.yml en main con el programador de GitHub existente. Hay tres intentos separados por una hora, más dos comprobaciones diarias de respaldo. Una revisión procesada se omite antes de descargar actas. El cierre de la clasificación funciona aunque haya incidencias en las fuentes deportivas.

El manifiesto de scripts/director-training.cjs utiliza el calendario confirmado y las fichas deportivas. Reconstruye las bases anteriores al primer saque de cada bloque sin reutilizar el ajuste entrenado. Ordena los partidos por hora real, incluidos los adelantados. scripts/director-feed.py contrasta las acciones de FútbolFantasy y la nota decimal de Sofascore publicada por Comuniate o FútbolFantasy. Las identidades se enlazan por perfil y club. Solo se acepta un objetivo de Mister si jornada, club, rival y titularidad coinciden. Una calificación ausente o 0.00 no se convierte en nota. Las observaciones sin vínculo no se asignan a otro jugador.

El ajuste de scripts/director-actions.py conserva las 20 variables de acciones y predice el residuo sobre los puntos de Mister sin multiplicadores. La nota de Sofascore acredita una actuación evaluada. Las variables de cada partido se construyen con bloques anteriores. Para la siguiente jornada se exige que la captura preceda al primer partido. Si aún falta calendario, se guardan las acciones y se reintenta al publicarse el siguiente inicio.

La rama director-actions-feed contiene solo el intercambio deportivo next.json. El instalador comprueba el lote, la temporada, el corte, las identidades, la cobertura y el espejo público antes de confirmar. Exige 250 notas y 205 titulares valorados como mínimo. Conserva las métricas ya verificadas en las fichas de Mister. La revisión privada en director_training registra SHA, intentos, error, hora, cobertura y modelo. Una restauración invalida el lote. La aplicación conserva el modelo de respaldo para consultas anteriores al corte y cuando el nuevo aún no está disponible. No se reescriben decisiones previas ni se ejecutan consultas de IA.

Para recuperar un lote pendiente se puede repetir el flujo de GitHub en main. Verificar el estado en privado con la siguiente consulta.

```sql
select day,attempts,installed_at,last_error,ratings,model->>'day' as target,
       model->>'matches' as matches, model->>'training' as examples,code_sha
from private.director_training order by day desc;
```
