# App Portal: reclutamiento (Meta Lead Ads → base de datos)

Versión de la app del App Portal (`reclutamiento`, repo `landrianiblenkmann-apps/app-reclutamiento`) que reemplaza
el Apps Script `SyncMetaLeads.gs`. Hasta que esta sesión tenga acceso a ese repo, el código vive acá.

Son solo los archivos propios de la app; todo lo demás es la plantilla del portal sin cambios.

Para pasarlo al repo de la app (rama `development`):

1. Copiar estos archivos encima del repo y borrar `src/items.ts`.
2. En `wrangler.jsonc` agregar, al nivel principal (prod):
   `"triggers": { "crons": ["*/15 * * * *"] },`
   y dentro de `env.dev`: `"triggers": { "crons": [] },` (en dev se sincroniza con el botón).
3. `npm run check` y push a `development`.
4. Cargar el secreto `META_TOKEN` (dev y prod) desde el App Portal.

Qué hace: cada 15 minutos busca los formularios de Meta con "reclut" en el nombre, trae los leads nuevos
(sin duplicar, sin los de prueba de Meta), les asigna la cohorte vigente según la fecha de postulación en
Argentina y los guarda en la base de datos D1. Pantallas: Postulantes (filtros y descarga CSV con las
columnas de BD_Candidatos), Cohortes (editable) y Sincronización con Meta (formularios detectados,
historial de corridas y errores, botón "Sincronizar ahora").
