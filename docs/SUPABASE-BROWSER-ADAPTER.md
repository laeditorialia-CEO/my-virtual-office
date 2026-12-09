# Adaptador de navegador para Supabase

El archivo raíz `backend-adapter.js` añade una capa opcional para la futura conexión autenticada. Se carga en la página, pero permanece inactivo y no hace peticiones mientras no se invoque `MVOBackend.configure(...)`.

## Configuración futura

Desde un módulo de inicialización de la aplicación se podrá llamar:

```js
MVOBackend.configure({
  url: "https://TU-PROYECTO.supabase.co",
  anonKey: "TU_CLAVE_PUBLICA_ANON_O_PUBLISHABLE"
});
```

La clave pública anon/publishable está diseñada para uso en navegador y queda limitada por las políticas RLS. Nunca se debe introducir `service_role`, una contraseña de base de datos ni otra credencial privada. No guardar la configuración ni credenciales privadas en el repositorio.

## Operaciones incluidas

- Autenticación por email/contraseña y cierre de sesión.
- Lectura acotada de departamentos, proyectos, agentes, tareas, entregables, aprobaciones y registros.
- Alta de tareas asociadas al usuario autenticado.
- Solicitud de aprobación que siempre se crea como `pending`.
- No hay método de navegador para aprobar/rechazar solicitudes ni para escribir en el registro de auditoría.

## Estado y límites

Este adaptador **no activa Supabase por sí solo**. No existe aún URL/clave de proyecto configurada, ni se ha ejecutado la migración SQL en una instancia real. La interfaz actual de tareas sigue usando localStorage y no se migra automáticamente. La sincronización solo se conectará después de provisionar el proyecto, ejecutar la migración y superar pruebas RLS con dos usuarios.

La librería Supabase JS se descarga dinámicamente desde jsDelivr únicamente después de configurar el backend. Sin configuración, la aplicación mantiene el modo local y no depende de esa descarga.
