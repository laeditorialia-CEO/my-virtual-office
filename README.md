# My Virtual Office · KDP

Centro de operaciones editorial, diseñado primero para móvil.

## Estado actual
- Interfaz web responsive en español.
- 10 departamentos y 18 puestos definidos.
- Panel de tareas con búsqueda, filtros y estados.
- Asistente de conexión Supabase con comprobación de conexión, creación de cuenta e inicio/cierre de sesión.
- Script único de instalación de base de datos en `supabase/setup.sql`.
- Copia de seguridad de tareas mediante exportación/importación JSON.
- Manifiesto PWA e icono para instalación como aplicación web.
- Service worker para conservar la carcasa de la aplicación y permitir apertura offline tras la primera carga.
- Persistencia local de tareas en `localStorage` y sincronización con Supabase al iniciar sesión; las tareas locales antiguas se copian a la nube sin borrar la copia del dispositivo.

## Límites actuales
Esta versión es un **prototipo PWA con conexión Supabase opcional**. El asistente permite configurar el proyecto y autenticar usuarios cuando se provisiona Supabase. Las tareas se guardan localmente y, con sesión autenticada, se sincronizan con Supabase; las tareas locales antiguas se copian a la nube al iniciar sesión sin borrar la copia del navegador. Todavía no hay agentes IA en segundo plano ni scheduler activo. La disponibilidad offline no implica sincronización ni ejecución autónoma.

## Gobierno y autorizaciones
Dirección general puede planificar, organizar y preparar trabajo interno. Requieren aprobación explícita del usuario: (1) gastos y compromisos económicos; (2) publicación o distribución de contenidos; (3) contratos, mensajes vinculantes y otros compromisos externos. Las credenciales y secretos nunca deben guardarse en el frontend ni en el repositorio.

## Estructura organizativa
1. Dirección general
2. Editorial y contenidos
3. Creatividad y guion
4. Arte y diseño
5. Producción audiovisual
6. Marketing y crecimiento
7. Redes y comunidad
8. Comercial y ventas
9. Operaciones y sistemas
10. Administración y finanzas

## Activación rápida de Supabase\n\n1. Abre la pestaña **Conexión** de la oficina y crea un proyecto en Supabase.\n2. En SQL Editor ejecuta una sola vez el contenido de `supabase/setup.sql`.\n3. Copia Project URL y la clave pública anon/publishable en el asistente. Nunca uses `service_role` ni claves secretas en el navegador.\n4. Crea tu cuenta e inicia sesión. Si la confirmación por email está activa, confirma el mensaje recibido antes de iniciar sesión.\n\nLa conexión y autenticación no activan todavía la sincronización de tareas. Esa integración requiere una fase posterior y pruebas de RLS.\n\n## Base de datos preparada (pendiente de activar)

Se han añadido migraciones de Supabase en `supabase/migrations/`: esquema inicial con RLS, proyectos, agentes, tareas, entregables, aprobaciones y registro de actividad; creación automática del perfil al registrar un usuario y cola de trabajos con leases/reintentos controlados para futuros workers. La cola está preparada, no ejecuta agentes por sí sola. Se ha añadido un worker de servidor de prueba, desactivado por defecto y limitado a dos tipos de trabajo inocuos; no conecta modelos ni ejecuta acciones externas. Consulta [la base del worker](docs/WORKER-FOUNDATION.md). **Preparado no significa conectado:** la migración aún no se ha ejecutado en un proyecto Supabase. Consulta [la guía de activación](docs/BACKEND-IMPLEMENTATION.md). La clave `service_role` nunca debe entrar en el frontend ni en GitHub.

## Próximas fases técnicas
1. Publicación HTTPS estable.
2. Backend y base de datos (Supabase u opción equivalente), con autenticación y políticas de acceso.
3. Modelo de datos para proyectos, libros, tareas, agentes, entregables, aprobaciones y registros de actividad.
4. Orquestador de trabajos, colas, reintentos, límites y programación.
5. Conexión segura de modelos y herramientas por departamento.
6. Panel de auditoría, costes, aprobaciones y supervisión.

Cada fase debe probarse antes de activar la siguiente. No se habilitarán acciones externas ni gasto automático sin autorización.

## Publicación con GitHub Pages

El flujo de despliegue está en `.github/workflows/pages.yml` y se ejecuta al actualizar `main` o manualmente desde Actions. En el repositorio, Pages debe estar habilitado y configurado para usar **GitHub Actions** como origen de publicación. La publicación solo se considera completada cuando el job `deploy` termina en verde y la URL pública responde correctamente.

Comprobación tras cambiar la configuración de Pages:
1. Abrir la pestaña **Actions** y localizar el flujo de Pages.
2. Confirmar que `Configure Pages`, `Upload artifact` y `Deploy` terminan correctamente.
3. Abrir la URL publicada y probar la carga inicial, la navegación y la persistencia local.

## Segunda empresa: Trading Intelligence

La misma interfaz incorpora una segunda oficina en `/trading/`, accesible desde el selector de empresas de la portada. Trading Intelligence utiliza un proyecto Supabase independiente (`mvo-trading-intelligence`), autenticación propia, almacenamiento de sesión separado y tablas con RLS por propietario. No reutiliza las tablas ni la sesión de Editorial. El service worker conserva la ruta de Trading por separado y nunca sustituye su vista offline por la página de Editorial.

- Editorial: `https://laeditorialia-ceo.github.io/my-virtual-office/`
- Trading Intelligence: `https://laeditorialia-ceo.github.io/my-virtual-office/trading/`

La oficina de Trading incluye catálogo de departamentos, puestos de analistas, tareas, watchlists, oportunidades y registro de eventos/resultados. La conexión de fuentes de mercado en tiempo real y la ejecución de análisis autónomos siguen siendo fases pendientes; no se muestran señales ficticias ni se ejecutan operaciones reales.
