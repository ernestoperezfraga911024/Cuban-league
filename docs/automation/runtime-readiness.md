# Preparación y alcance por clubes — 05/12/2026

Ernesto autorizó preparar las siguientes ejecuciones. Se conserva la tarea, sus
turnos 06:00/13:00/14:00 Miami, el modo por archivos y las guardas existentes.
Noticias sigue pausada antes de cualquier plan; Work omite once oficial/historial.

## Preparación antes de abrir el run

Después de obtener main y fijar su SHA, ejecutar:

```sh
node scripts/run-forecast-season.cjs --prepare-only
```

No abre runs ni hace SQL o lecturas deportivas. Adquiere el mismo lock del runner
antes de comprobar/restaurar. Código73 significa otro lector activo: conservar
el lock y no continuar SQL/descargas por esta vía. Comprueba versiones fijadas y
que jsdom analiza un documento local. Una instalación completa devuelve
`status:reused, installed:false`, sin llamar npm. Si falta algo ejecuta una sola
vez `npm ci --ignore-scripts --include=dev --prefer-offline --no-audit --no-fund`
y verifica antes de devolver `status:restored, installed:true`. El runner también
lo comprueba bajo su lock antes del primer SQL y de cargar el recolector.

La restauración de estas dependencias existentes desde el lockfile y el registro
npm ya utilizado está autorizada para futuros turnos, sin solicitar otra decisión
manual a Ernesto. No añade paquetes, cambia versiones, ejecuta scripts, compra
servicios ni usa credenciales. Una denegación real se registra y comunica; no se
elude. No usar npm install para cambiar el lock ni crear servicios/conexiones.

Código e instrucciones son persistentes en GitHub y la tarea. node_modules y la
caché npm se reutilizan mientras existan, pero un entorno temporal nuevo puede
eliminarlos. No prometer que esos archivos duran para siempre. La preparación los
restaura automáticamente, prefiriendo la caché existente. Un fallo de red sigue
siendo un fallo concreto, nunca una publicación ni motivo para terminar Salud.

## Partidos cerrados en un lote mixto

Revisar el plan real y aplicar los cierres vigentes por fixture y turno programado
real antes de abrir/recuperar. No inferir cierre por nombre de club, partido
anterior ni jornada de una portada. Registrar en checks abiertos/excluidos,
fixture_key, turno y causa. Si todos están cerrados, omitir probables antes de
lecturas/recuperaciones/publicaciones. No llamar resume_incomplete durante el
cierre semanal. Salud sigue independiente.

Si hay abiertos y cerrados, usar el CLI obligatorio con solo los abiertos:

```text
FORECAST_EXECUTION_KEY=CLAVE_REAL FORECAST_CODE_SHA=SHA_REAL node scripts/run-forecast-season.cjs --file-bridge --existing-run RUN_KEY [RECOVERY_UUID] --teams CLUB_ABIERTO,OTRO_CLUB_ABIERTO
```

Son marcadores, no datos ejecutables. La lista procede del plan real. --teams es
una restricción de alcance, no autorización para reabrir partidos. El dispatcher
aplica las reglas de Ernesto; el runner no deduce permisos desde una lista. Un
solo club usa la misma ruta. No invocar runSeason directamente.

El runner exige un subconjunto no vacío y sin duplicados del expected autorizado,
conservando su orden. No pide planes por club, roster, fuentes, revisión ni
mutaciones de los excluidos; tampoco entrega sus saved. No modifica expected,
crea attempts bloqueados ni llama finish_run para un pase parcial. La auditoría
final comprueba el lote completo por metadatos. counts mantiene el denominador
original; selected_teams/excluded_teams explican el alcance. Los clubes excluidos
no se cuentan como publicaciones recién verificadas. No declarar 20/20/completed
a partir de los clubes seleccionados solamente.

Si se pierde la sesión de shell, conservar event_log/cursor y usar bridge.poll
para reconectar al mismo proceso. Una salida acreditada permite revisar estado,
checkpoint, plan y ventana; solo el reinicio correctivo ya autorizado. No repetir
SQL reclamado. El corte del 04/12 antes del guardado no tiene una causa interna
demostrada: estas correcciones no se presentan como solución de ese corte.

Las regresiones de preparación, alcance parcial, saved excluidos, denominador
completo y bloqueo de segundo proceso no acreditan publicación deportiva nueva.
La verificación de producción queda para el siguiente turno permitido.
