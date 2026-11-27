const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { createAdminRoute } = require("./admin");
const { AuthService, createAuthRoutes } = require("./auth");
const { createDatabase } = require("./database");
const { loadModels } = require("./orm");
const { createTemplateEngine } = require("./templates");

function createServer(settings, rootDir = process.cwd()) {
  const database = createDatabase(settings.database, rootDir);
  const registeredModels = loadModels(rootDir, settings.installedApps, database);
  const models = registeredModels.map((entry) => entry.model);
  const auth = new AuthService(database, settings);
  auth.registerModelPermissions(registeredModels);
  const routes = [
    ...createAuthRoutes(auth),
    ...(settings.admin?.enabled ? [createAdminRoute()] : []),
  ];
  const appRouteSets = [];

  for (const appName of settings.installedApps) {
    const appDirectory = path.join(rootDir, "apps", appName);
    const routesPath = path.join(appDirectory, "routes.js");
    if (!fs.existsSync(routesPath)) {
      throw new Error(`La app "${appName}" no tiene routes.js.`);
    }
    const appRoutes = require(routesPath);
    if (!Array.isArray(appRoutes)) {
      throw new TypeError(`apps/${appName}/routes.js debe exportar un array.`);
    }
    appRouteSets.push({
      appName,
      appRoutes,
      templates: createTemplateEngine(path.join(appDirectory, "templates")),
    });
  }

  const navigation = appRouteSets.flatMap(({ appName, appRoutes }) =>
    appRoutes
      .filter((route) =>
        route.method === "GET" &&
        typeof route.path === "string" &&
        route.path.startsWith("/") &&
        route.path !== "/" &&
        !route.hideFromWelcome,
      )
      .map((route) => ({
        name: typeof route.name === "string" && route.name.trim()
          ? route.name
          : route.path,
        path: route.path,
        appName,
      })),
  );

  for (const { appRoutes, templates } of appRouteSets) {
    for (const route of appRoutes) {
      routes.push({
        ...route,
        context: {
          settings,
          database,
          models,
          registeredModels,
          navigation,
          render: templates.render,
        },
      });
    }
  }

  const server = http.createServer((request, response) => {
    const url = new URL(request.url, "http://localhost");
    const route = routes.find(
      (candidate) =>
        (candidate.matches
          ? candidate.matches(request.method, url.pathname)
          : candidate.method === request.method && candidate.path === url.pathname),
    );
    if (!route) {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      response.end("No encontrado");
      return;
    }
    response.setHeader("x-content-type-options", "nosniff");
    response.setHeader("referrer-policy", "same-origin");
    response.setHeader("x-frame-options", "DENY");
    const session = auth.currentSession(request);
    const currentUser = session?.user || null;
    if (route.admin && !currentUser) {
      response.writeHead(303, { location: "/login" });
      response.end();
      return;
    }
    if (route.admin && !currentUser.isStaff) {
      response.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
      response.end("Acceso reservado a staff.");
      return;
    }
    if (route.loginRequired && !currentUser) {
      response.writeHead(303, { location: "/login" });
      response.end();
      return;
    }
    if (
      route.roles &&
      !currentUser?.isSuperuser &&
      !route.roles.includes(currentUser?.role)
    ) {
      response.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
      response.end("Tu nivel de usuario no permite acceder a esta ruta.");
      return;
    }
    if (
      route.csrfProtected &&
      !["GET", "HEAD", "OPTIONS"].includes(request.method) &&
      !auth.validateCsrfHeader(request, session)
    ) {
      response.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
      response.end("Token CSRF inválido.");
      return;
    }
    if (route.permission && !auth.hasPermission(currentUser, route.permission)) {
      response.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
      response.end("No tienes permiso para esta acción.");
      return;
    }
    const context = {
      settings,
      database,
      models,
      registeredModels,
      auth,
      currentUser,
      session,
      csrfToken: session?.csrf_token || null,
      ...route.context,
    };
    Promise.resolve()
      .then(() => route.handler(request, response, context))
      .catch((error) => {
      console.error(`Error al atender ${request.method} ${url.pathname}:`, error);
      if (!response.headersSent) {
        response.writeHead(error.statusCode || 500, {
          "content-type": "text/plain; charset=utf-8",
        });
      }
      if (!response.writableEnded) {
        response.end(error.statusCode === 413 ? "Formulario demasiado grande." : "Error interno del servidor");
      }
    });
  });
  server.on("close", () => database.close());
  server.database = database;
  server.models = models;
  return server;
}

module.exports = { createServer };
