# Compras del Director Deportivo · temporada 2026/27

## Decisión

Cláusulas, Libres y Fichajes comparan por defecto las próximas cinco jornadas, incluida la que está abierta. El límite es la J38. Se conserva la opción de tres en Fichajes cuando acorta el horizonte. La puntuación de esta jornada, los porcentajes publicados y las reglas de elegibilidad del capitán permanecen intactos.

Para cada jornada posterior calculamos la continuidad con un 75 % del pronóstico de esta jornada y un 25 % de las titularidades observadas. Se necesitan cinco registros de rol y dos actuaciones. Combinamos la media al jugar y la media sin salir de inicio, incluida la ausencia confirmada con cero. Ambas se ajustan con tres observaciones de la posición. El calendario ajusta esa proyección en un 20 % de la diferencia por rival y campo, multiplicado por la continuidad. La diferencia combinada se limita al intervalo de −2 a +2. El efecto máximo sobre la base individual es de 0,4 puntos por partido posterior. La variación media de las notas se muestra como información adicional.

La dificultad se estima con la media que consigue esa posición contra el rival comparada con la media general de la posición, con 24 observaciones de referencia. A partir de +0,3 se marca favorable y hasta −0,3 difícil. La localía compara las notas del futbolista en ese campo con su media y usa seis observaciones de referencia. Sin muestra propia se usa el efecto de localía de su posición, con 30 observaciones de referencia.

Se recalculan formación, once y capitán por jornada con y sin compra. La ganancia acumulada ya incluye el brazalete. La lista exige un punto de mejora acumulada, un pronóstico publicado del 70 % o superior, dos notas y ausencia de lesión, duda o sanción. Si falta un once comparable se prioriza cubrir vacantes y se omite la ganancia. El planificador mantiene las restricciones de venta, seguridad, intocables y presupuesto. El precio de un libre es orientativo. El calendario de rivales no activa turnos ni cambia plazos.

El calendario procede de las [jornadas de LaLiga](https://www.laliga.com/laliga-easports/resultados/2026-27/jornada-19), con los cruces de J17 a J38 cotejados el 15 de diciembre de 2026. Los dos adelantos de J23 ya jugados no pueden volver a sumar. Los cruces se ordenan por número de jornada. No se anticipan nuevas reprogramaciones, altas médicas ni precios.

## Prueba retrospectiva

Se reconstruyeron escenarios con el último mercado y el último pronóstico de cada club disponibles 25 horas antes del primer partido. Se filtraron partidos ya terminados y esquemas disponibles al corte. Las notas de Mister son las consolidadas a 14 de diciembre, con posibles correcciones posteriores a cada corte. Se mantuvieron los multiplicadores según el valor al decidir, sin conocer el precio futuro ni suponer nuevas compras. Las ausencias confirmadas suman cero y los resultados desconocidos invalidan la comparación completa. No se usaron saldos reales, bajas actuales como si fueran históricas ni movimientos efectivos en Mister. No se presupone que una puja se ganase o que la cláusula estuviera desprotegida.

La evaluación principal compara por separado una compra por cláusula o libre frente a conservar la plantilla. Se simularon presupuestos de 5, 10 y 20 millones para cada uno de los 19 participantes en J13 y J14. La métrica es la puntuación real media de los onces simulados, con su capitán, durante las tres jornadas siguientes incluida la inicial. Se excluyen las comparaciones sin once, sin resultados completos o sin compra en ninguna variante. Los periodos se solapan y los presupuestos repiten plantillas. Las filas no son ensayos independientes.

| Enfoque | Horizonte de 3, 193 escenarios | Horizonte de 5, primeras 3, 198 escenarios |
|---|---:|---:|
| Priorizar la jornada inmediata | 148,53 | 148,85 |
| Repetir la continuidad anterior | 152,93 | 154,12 |
| Combinación propuesta con rentabilidad | 145,89 | 146,33 |
| Mayor peso de la regularidad | 146,26 | 146,70 |
| Mayor peso de la continuidad | 148,77 | 149,23 |
| Continuidad con ajuste moderado de calendario | **154,17** | **155,18** |

Los conjuntos de las dos columnas cambian con el horizonte. Se comparan métodos dentro de cada columna. El control inmediato elige por ganancia inicial y conserva el mismo modelo base para alinear después. La variante de calendario se contrastó después de comprobar que las ponderaciones más fuertes perdían frente a la continuidad. La regularidad se aproxima en los ensayos con la desviación absoluta media. La rentabilidad solo modifica el orden de compra. Las fórmulas y filtros exactos se conservan en el script de prueba.

Entre las decisiones a cinco jornadas con tres resueltas hubo 18 perfiles comparables. Frente a repetir la continuidad, el ajuste ganó en 45 casos, empató en 134 y perdió en 19. En 100 escenarios de cláusula pasó de 151,84 a 153,61 y en 98 de libres de 156,44 a 156,79. En Fichajes se contrastaron además 35 combinaciones con hasta dos compras, mercado mixto, 10 millones y sin ventas. La media pasó de 161,60 a 164,43.

La evidencia es provisional. En J15 con dos jornadas observadas ganó la compra inmediata. En J16 con una, el ajuste de calendario. Para las seis ventanas completas de cinco jornadas iniciadas entre J7 y J12 solo se pudo simular una selección deportiva, sin mercado histórico ni pronósticos archivados. Con una estimación de titularidad basada en las últimas cuatro apariciones conocidas y la frecuencia histórica, los tres mejores por posición promediaron 29,63 por jugador con continuidad simple frente a 28,61 con calendario. Ese contraste no evalúa el once de cada participante. No se ha demostrado una mejora al cabo de cinco jornadas completas de compras.

## Reproducción local

En un directorio privado fuera del repositorio, preparar league.json con market, scoring y rows de la misma captura deportiva. Para cada jornada de 13 a 16, marketN.json contiene el archivo verificado de mercado con sus dos hashes, tamaño original y contenido comprimido en base64. oddsN.json contiene los veinte registros de pronóstico, cada uno con team, published_at y odds indexado por identificador de futbolista. Usar el último registro disponible de cada fuente antes del corte de 25 horas. El programa valida el corte, verifica la integridad de los archivos y comprueba que las selecciones de cinco jornadas coinciden con el motor de la web.

```sh
node scripts/director-purchases-test.cjs "$D"
node scripts/director-purchases-test.cjs "$D" --validation
node --test tests/director*.test.cjs
```
