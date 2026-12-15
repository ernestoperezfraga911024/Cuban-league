# CubanLeaguefantasy

Mantenimiento autorizado por Ernesto, 05/12/2026: restaurar automáticamente las
dependencias ya fijadas en package-lock.json si faltan, mediante
`node scripts/run-forecast-season.cjs --prepare-only` antes de abrir el run.
Reutilizar instalaciones completas. Esta autorización específica prevalece
sobre prohibiciones históricas genéricas de instalación; no añade paquetes,
servicios, credenciales ni permite eludir rechazos. En lotes mixtos usar `--teams`
con los clubes de partidos abiertos del plan real. Aplicar
`docs/automation/runtime-readiness.md`; no reabrir encuentros cerrados.

Conservar datos reales, históricos, catálogo, conexiones y funciones existentes. Priorizar velocidad y cambios pequeños verificables.

Cuando Ernesto pida implementar un cambio en Cuban League, completar el trabajo con el merge del PR propio de ese cambio en `main` en cuanto pasen los controles y se cumplan las revisiones requeridas, salvo que Ernesto indique lo contrario. Verificar el resultado y comunicar cualquier bloqueo.

Para tareas de automatización, mantenimiento de recolectores o diagnóstico de ejecuciones, leer `docs/automation/README.md` y `docs/automation/incidents.json`. Consultar solo los contratos del flujo necesario. Cada corrección de un fallo conocido debe conservar una prueba de regresión y actualizar su estado honestamente. No declarar comprobación en producción a partir de un test sintético.

Las tareas periódicas registran metodología, SHA, resultados, métricas disponibles e incidencias en la bitácora privada descrita en `docs/automation/audit-guide.md`. No necesitan editar código ni abrir PR en cada ejecución. Las correcciones permanentes se revisan por separado, conservando todos los controles de publicación.
