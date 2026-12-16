# Suplente en tres fuentes · 15/12/2026

En las lecturas nuevas, calcular primero el once de mayor porcentaje con
once jugadores distintos. Comparar a cada uno con su mejor alternativa válida
en el puesto, incluso cuando el porcentaje inicial alcance el 70 %. Si lo
supera estrictamente y FutbolFantasy, Jornada Perfecta y Comuniate lo ponen
como alternativa, descontarle 10 puntos porcentuales una sola vez. Se mantiene
el mínimo del 5 %. Cada fuente tiene un único rol canónico por jugador. Un
titular que además cubre otro puesto conserva el rol de titular. Las ausencias
y los votos de Predicted11 quedan fuera del recuento de suplencias.

Por ejemplo, 49 % frente a 43 % pasa a 39 % frente a 43 %. Si la ventaja
original era de 11 puntos, el primero aún gana por un punto. Sin una alternativa
válida, o con empate inicial, se mantienen los porcentajes. El ajuste parte de
las parejas iniciales y se conserva aunque el jugador acabe como candidato.
Repartir otra vez los puestos compatibles con los porcentajes finales y aplicar
el umbral de visibilidad del 70 % y el desempate de J17 sobre ese resultado.
No repetir el descuento ni modificar las señales leídas.

El productor conserva el titular inicial y las opciones de cada puesto en
`bench_slots` en privado. `layout.bench_adjustments` recoge los cambios. El
servidor verifica las señales y el descuento en titulares y candidatos. El
runner contrasta tanto el promedio original como el porcentaje final. Los
guardados y el historial previos mantienen sus valores y fechas.

Instalar `bench-penalty.sql` en mantenimiento, fuera de los turnos deportivos.
Comprueba las huellas de las dos funciones antes y después del cambio. Para
revertir, comprobar primero que no queden entregas pendientes que dependan de
esta regla y usar el mismo archivo con `undo constant boolean := true`. Coordinar
la reversión con la versión del productor.

# Titular sin relevo respaldado por las fuentes · 15/12/2026

Para nuevas lecturas de editorial-v6 con pesos por club y señales 90/40/25,
mantener al titular bajo el 70% con su porcentaje calculado cuando, tras una
revisión completa, ninguna fuente aporte una alternativa válida para su puesto.
Conservar las opciones tácticas en `alternative_ids`. Si la única opción es
un titular de otro puesto con porcentaje superior, conservar ese vínculo en
la revisión. Una opción compatible de igual o menor porcentaje sí es válida,
incluso si ya es titular en otra posición.

El revisor marca `no_supported_alternative:true` en el jugador de
`review.selection.players` tras revisar también los cambios de formación.
El productor contrasta las parejas en ambos sentidos en los dibujos de FF y
Jornada Perfecta y las celdas de Comuniate. Rechaza una opción válida omitida,
un cambio de titular en ese puesto o una comprobación incompleta. El once
base, los porcentajes y los votos se calculan igual. Sin pareja visible no
hay intercambio J17 en ese puesto. Las demás parejas mantienen el desempate.

El productor guarda los IDs descartados en `unavailable_options` en privado.
Puede ser una lista vacía si no hay otra opción observada. El servidor valida
las evaluaciones, las opciones declaradas y las parejas originales de la J17.
La proyección muestra el motivo, `alternative:null` y
`alternative_status:"no_supported_option"`. El runner verifica la marca antes
de guardar. Anotar los IDs de `teams[].no_supported_alternative` en `checks`.
No aplicar a saved ni reabrir turnos anteriores.

Solo para mantenimiento independiente, `no-supported-alternative.sql` modifica
la función privada `forecast_season.build_team` después de `j17-tiebreak.sql`.
`no-supported-alternative-rollback.sql` restaura la definición anterior.
Ambos archivos se conservan en privado y comprueban las huellas de origen y
destino. Para probar en PostgreSQL local, indicar el directorio de los dos
archivos con `FORECAST_PRIVATE_MIGRATIONS` al ejecutar
`node --test tests/forecast-producer-db.test.cjs`. La prueba comprueba sus
SHA-256 antes de aplicar los cambios en memoria. Antes de revertir, comprobar
que ningún borrador pendiente necesite esta excepción.

# Desempate excepcional de la J17 de LaLiga 2026/27

Solo para lecturas nuevas de esta jornada, Ernesto aprobó el 14/12/2026 una
segunda decisión automática tras formar el once base con las reglas siguientes.
El productor considera la pareja visible de cada titular bajo 70. La alternativa
debe estar fuera del once base, tener entre cero y cinco puntos porcentuales
menos, ambos incluidos, y ser titular para más fuentes que el jugador elegido.
Cada fuente aporta como máximo un apoyo. Predicted11 solo cuenta con el once
completo del líder válido del club. A igual número de apoyos se conserva el
resultado base. No se alteran porcentajes ni posiciones.

Se resuelven las parejas en una sola pasada. Si una misma alternativa gana
varios puestos, se elige la mayor ventaja de apoyos, luego la menor distancia de
porcentaje y por último el primer puesto en el orden del campo. El titular
desplazado queda como alternativa, con su propia evaluación. El productor
guarda las parejas originales en el campo privado `j17_pairs` y registra cada
intercambio en `layout.promotions` con la regla `j17-support-v1`.

El mantenimiento independiente `j17-tiebreak.sql` verifica la huella del
validador y reproduce las decisiones con los resúmenes de fuentes ya validados.
No ejecutar migraciones en el turno deportivo. Para otras jornadas, métodos
anteriores o entregas guardadas se mantienen las reglas originales. La reversión
`j17-tiebreak-rollback.sql` es para mantenimiento, nunca durante una entrega
pendiente. La excepción caduca por jornada sin necesitar reversión.

# Mayor porcentaje por puesto — regla de Ernesto, 17/11/2026

En cada puesto, el titular es quien tiene **el mayor porcentaje final calculado**
entre las opciones tácticamente compatibles respaldadas por las fuentes. Una
alternativa nunca puede tener mayor porcentaje que el titular al que acompaña.
Ejemplo: Bernal 55% titular; De Jong 43% alternativa. No se cambia ninguno de
los dos porcentajes para corregir el orden.

Primero se recogen todas las señales y se calcula editorial-v6 con los pesos
vigentes; después se elige el ocupante del puesto. La selección inicial de una
fuente o del revisor no tiene prioridad sobre el resultado final. Se revisan
todas las opciones observadas para cada puesto, indicándolas en `alternative_id`
y, cuando hay más, en `alternative_ids`. El productor ordena esas opciones por
su porcentaje calculado. No ordena globalmente los once ni compara jugadores de
posiciones incompatibles. En empate conserva la selección revisada y el orden
de alternativas, sin inventar diferencias.

Una promoción ocupa el mismo puesto y posición de la pareja revisada. Conserva
el orden izquierda/derecha; el informe de geometría mantiene `source_slot_ids`
y registra `promotions`. El anterior titular pasa a candidato con su propia
evaluación intacta y puede quedar como alternativa. Por debajo de70 se exige
una alternativa evaluada; desde70 no se muestra. Los candidatos se recomputan
con los once finales, no con los once iniciales.

Si un jugador gana dos puestos, el productor elige la combinación de once
identidades distintas con mayor suma de porcentajes dentro de los puestos
revisados. A igualdad de suma prefiere conservar más titulares en sus plazas
iniciales. El revisor debe comprobar las parejas en los dos sentidos sobre el
dibujo observado. Por ejemplo, si Jornada Perfecta sitúa a Canales como relevo
de Galarreta en la izquierda, comparar a ambos para esa plaza aun cuando otra
fuente proponga a Canales de inicio. Conservar todos los vínculos en la revisión
y comprobar las alternativas bajo 70 después de repartir los puestos.

La salud no participa: los símbolos proceden exclusivamente del estado directo
de FutbolFantasy y no cambian cálculo, orden ni disponibilidad en el pronóstico.
Se conservan todos los votos, porcentajes explícitos, ceros, nulos y observaciones.

## Controles y despliegue

`selection-priority.cjs` decide después de calcular todos los jugadores.
`selection-priority.sql` añade un rechazo independiente en `build_team`: un
payload v6 con una pareja invertida no puede validarse, guardarse ni publicarse,
aunque se haya construido fuera del productor. No cambia métodos v1–v5, pesos,
permisos, datos, fechas ni tablas. Exige la huella exacta del builder posterior
a `starter-alternatives.sql`. La reversión verifica la huella posterior y
restaura exactamente la definición anterior.

Los datos históricos no se recalculan. Los saved válidos se entregan intactos;
si un saved contiene esta inversión, se informa del fallo y no se publica una
pareja incorrecta. Su corrección requiere el contexto autorizado, no reabrir
automáticamente una ejecución ni retocar fechas.

La corrección interactiva del 17/11 sobre publicaciones actuales es mantenimiento
explícitamente solicitado: compara huellas de cada fila antes de escribir,
revalida con SQL las mismas observaciones y conserva fechas de lectura y
publicación, archivo histórico, intentos originales, catálogo y salud. La
bitácora identifica pares y huellas anteriores/posteriores. No cuenta como
una lectura nueva ni como una ejecución deportiva completa.

Regresiones: caso exacto43/55 con cinco papeletas P11, empate, varias opciones,
promoción desde70, candidato/titular, conflicto de dos puestos, conservación de
fuentes, invariancia médica, validación SQL independiente y reversión exacta.
