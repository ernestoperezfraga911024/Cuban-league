# Catálogo de los 20 clubes

En cada publicación de Mercado (manual o programada, modo sync) se comparan la captura completa y la anterior con el catálogo vigente. No intervienen los propietarios de fantasy. Los controles de plantillas, cláusulas y ausencias protegidas siguen ejecutándose antes. Los ensayos y los turnos de puntos o jornada no publican eventos de catálogo.

El lote inicial cotejó los 542 identificadores en dos archivos completos del 28 de diciembre de 2026, a las 22:01 y 23:31 de Miami. Se conservan los 614 identificadores anteriores. Se añaden 13 fichas, se vinculan 12 y 2 pasan al archivo por confirmación de sus clubes. Las fuentes de esas bajas y los perfiles están en el catálogo. Las posiciones propias se mantienen junto a las observadas en Mister.

## Criterios

- Alta, traslado y regreso requieren el mismo perfil, club, nombre, posición e ID de Mister en dos capturas consecutivas. Un ID nuevo no se asocia por inicial o apellido. Para enlazar, el nombre del perfil completo debe coincidir con una única ficha sin ID del club y posición. Las colisiones pasan al panel.
- La ausencia durante un turno conserva la ficha. Tras dos lecturas se contrasta el perfil público de LaLiga. Solo se acepta una inscripción en otro primer equipo reconocido de Segunda con coincidencia de perfil, nombre y competición. Las bajas al extranjero, los casos ambiguos, las webs sin respuesta y los filiales necesitan confirmación independiente. Para una baja revisada, conservar las fuentes oficiales en la ficha y aplicar el evento mediante una migración privada con comprobación de revisión e identidad. Nunca borrar la fila.
- Un error revierte únicamente el lote de catálogo. El siguiente turno vuelve a comparar con el último estado válido. No modificar los archivos de Mercado para reintentar.
- El JSON de Git es la referencia de recuperación. La aplicación y los lectores combinan sus entradas con market_catalog_updates, que solo devuelve cambios confirmados. La plantilla de pronósticos mantiene el ID de cada jugador.

## Instalación y control

Aplicar la migración 20261229045000 una sola vez tras revisar el lote inicial. Verificar los recuentos en private.catalog_checks, private.catalog_ledger y cl_monitor.catalog_summary(). Ejecutar node scripts/build-official-xi-profiles.cjs --check y node --test tests/market-catalog.test.cjs tests/mister-catalog.test.cjs tests/official-xi-reader.test.cjs. Desplegar official-xi-reader y el paquete de regular-xi de la misma revisión. El panel lee el resumen en el control existente. Para pausar solo esta proyección deshabilitar el disparador sync_catalog_after_market en mister_market.worker_runs. Conservar historial, vínculos y publicaciones anteriores.

## Traslados en la revisión de alineaciones

La consulta de plantilla incorpora el ID de Mister de los cambios activos confirmados por Mercado para ese mismo club e ID interno. Si el club de la copia de Git aún difiere, el revisor solo recibe el perfil cuando también coinciden el ID de Mister y la URL de la ficha. Los alias se limitan al club actual y la revisión de identidad sigue siendo obligatoria. No se infieren traslados por coincidencia de nombres.

El 29/12/2026 a las 09:31 de Miami Mercado registró el paso de Thiago Pitarch del Real Madrid al Racing. La referencia de recuperación conserva `t-pitarch`, Mister `65188` y la foto anterior. La captura de septiembre sigue indicando el club de entonces.
