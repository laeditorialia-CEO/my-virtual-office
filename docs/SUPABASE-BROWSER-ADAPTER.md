# Asistente de conexión Supabase

La pestaña **Conexión** de la aplicación permite provisionar el acceso al proyecto desde el navegador.

## Pasos
1. Crear un proyecto en Supabase.
2. Abrir SQL Editor y ejecutar una sola vez el archivo `supabase/setup.sql`, que reúne las tres migraciones en orden.
3. Copiar Project URL y la clave pública anon/publishable desde la configuración API del proyecto.
4. Pegarlas en la pestaña Conexión y pulsar «Guardar y comprobar conexión».
5. Crear una cuenta o iniciar sesión. Si Supabase exige confirmación por email, completar ese paso antes de iniciar sesión.

La aplicación guarda únicamente la URL y la clave pública en el almacenamiento local del navegador. No guarda la contraseña. Nunca introduzcas una clave `service_role`, `sb_secret_` ni una contraseña de base de datos.

## Límite funcional

El asistente activa la configuración y autenticación. **No activa la sincronización de tareas**: el panel de tareas continúa usando `localStorage` y no se modifica al conectar el backend. La sincronización se añadirá por separado después de validar RLS con dos usuarios y diseñar una migración aditiva que no sobrescriba los datos locales.

## API del adaptador

`MVOBackend.configure({ url, anonKey })` configura el proyecto. `checkConnection()` comprueba que la API responde y devuelve si existe sesión; `signUp(email, password)` registra una cuenta; `signIn(email, password)` y `signOut()` gestionan la sesión. Las operaciones de lectura/escritura siguen acotadas por las políticas RLS.
