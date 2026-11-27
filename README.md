# Node App Starter

Framework modular para crear aplicaciones Node.js, inspirado en Django. Versión actual: **0.3.0**.

El núcleo usa APIs integradas de Node.js y SQLite (`node:sqlite`), sin paquetes externos. Requiere Node.js 22.13 o superior.

## Crear y arrancar un proyecto

```sh
node index.js startproject mi_proyecto
cd mi_proyecto
node manage.js startapp blog
node manage.js migrate
node manage.js createsuperuser admin
node manage.js runserver
```

La app incluye una bienvenida en `/`, login en `/login`, y un panel autenticado en `/admin`.

## Funcionalidades

- Apps modulares con rutas, modelos y templates.
- ORM SQLite nativo con CRUD, campos, claves foráneas y transacciones.
- Templates con `{{ variables }}`, acceso por puntos, loops y escape HTML.
- Sesiones, hash de contraseñas scrypt, protección CSRF y cierre de sesión.
- Roles superuser/staff/normal, grupos y permisos por modelo/acción.
- Admin CRUD para modelos, gestión de usuarios, grupos y permisos.
- Comandos `startapp`, `migrate`, `createsuperuser`, `runserver` y `check`.

SQLite es el único driver incluido; PostgreSQL y MySQL requieren adapters opcionales. Las migraciones crean tablas faltantes, pero todavía no aplican cambios de esquema a tablas existentes.

Antes de producción, configura `security.secureCookies: true` detrás de HTTPS. El límite de intentos de login es en memoria del proceso, por lo que un despliegue con varias instancias necesita almacenamiento compartido.

## Documentación y pruebas

- Abre [docs/index.html](./docs/index.html) para seguir la guía del framework.
- Ejecuta `npm test` para las pruebas del generador, ORM, sesiones, permisos y admin.
