const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { createAdminRoute } = require("./admin");
const { AuthService, createAuthRoutes } = require("./auth");
const { createDatabase } = require("./database");
const { loadModels } = require("./orm");
const { createTemplateEngine } = require("./templates");
const { attachRequestContext, isHttpResponse } = require("./views");

const staticContentTypes = new Map([
  [".css", "text/css; charset=utf-8"],
  [".gif", "image/gif"],
  [".ico", "image/x-icon"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".js", "text/javascript; charset=utf-8"],
  [".png", "image/png"],
  [".svg", "image/svg+xml"],
  [".webp", "image/webp"],
  [".woff", "font/woff"],
  [".woff2", "font/woff2"],
]);

function serveStaticAsset(rootDir, pathname, request, response) {
  if (!pathname.startsWith("/static/")) return false;

  let parts;
  try {
    parts = pathname.slice("/static/".length).split("/").map(decodeURIComponent);
  } catch {
    response.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
    response.end("Ruta de recurso inválida.");
    return true;
  }
  const [appName, ...assetParts] = parts;
  if (
    !/^[a-z][a-z0-9_]*$/.test(appName || "") ||
    assetParts.length === 0 ||
    assetParts.some((part) =>
      !part || part === "." || part === ".." ||
      part.includes("/") || part.includes("\\") || part.includes("\0"),
    )
  ) {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    response.end("No encontrado");
    return true;
  }

  const staticRoot = path.resolve(rootDir, "apps", appName, "static");
  const filePath = path.resolve(staticRoot, ...assetParts);
  if (!filePath.startsWith(`${staticRoot}${path.sep}`)) {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    response.end("No encontrado");
    return true;
  }

  let realPath;
  let realAppsRoot;
  let realStaticRoot;
  let fileInfo;
  try {
    realPath = fs.realpathSync(filePath);
    realAppsRoot = fs.realpathSync(path.join(rootDir, "apps"));
    realStaticRoot = fs.realpathSync(staticRoot);
    fileInfo = fs.statSync(realPath);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      response.end("No encontrado");
      return true;
    }
    throw error;
  }
  if (
    !realStaticRoot.startsWith(`${realAppsRoot}${path.sep}`) ||
    !realPath.startsWith(`${realStaticRoot}${path.sep}`) ||
    !fileInfo.isFile()
  ) {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    response.end("No encontrado");
    return true;
  }

  response.writeHead(200, {
    "content-type": staticContentTypes.get(path.extname(filePath).toLowerCase()) ||
      "application/octet-stream",
    "content-length": fileInfo.size,
    "cache-control": "no-cache",
    "x-content-type-options": "nosniff",
  });
  response.end(request.method === "HEAD" ? undefined : fs.readFileSync(realPath));
  return true;
}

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
  const templateEngines = new Map();
  const projectConfigDir = path.resolve(rootDir, settings.projectConfigDir || ".");
  const projectRoutesPath = path.join(projectConfigDir, "routes.js");
  const hasProjectRoutes = fs.existsSync(projectRoutesPath);

  for (const appName of settings.installedApps) {
    const appDirectory = path.join(rootDir, "apps", appName);
    const routesPath = path.join(appDirectory, "routes.js");
    let appRoutes = [];
    if (fs.existsSync(routesPath)) {
      appRoutes = require(routesPath);
    } else if (!hasProjectRoutes) {
      throw new Error(`La app "${appName}" no tiene routes.js.`);
    }
    if (!Array.isArray(appRoutes)) {
      throw new TypeError(`apps/${appName}/routes.js debe exportar un array.`);
    }
    const templates = createTemplateEngine(path.join(appDirectory, "templates"));
    templateEngines.set(appName, templates);
    appRouteSets.push({
      appName,
      appRoutes,
      templates,
    });
  }

  let projectRoutes = [];
  if (hasProjectRoutes) {
    projectRoutes = require(projectRoutesPath);
    if (!Array.isArray(projectRoutes)) {
      throw new TypeError(`${path.relative(rootDir, projectRoutesPath)} debe exportar un array.`);
    }
  }

  const navigation = [];
  const navigationPaths = new Set();
  const navigationSources = [
    ...projectRoutes.map((route) => ({ appName: route.app, route })),
    ...appRouteSets.flatMap(({ appName, appRoutes }) =>
      appRoutes.map((route) => ({ appName, route })),
    ),
  ];
  for (const { appName, route } of navigationSources) {
    if (
      route.method !== "GET" ||
      typeof route.path !== "string" ||
      !route.path.startsWith("/") ||
      route.path === "/" ||
      route.hideFromWelcome ||
      navigationPaths.has(route.path)
    ) {
      continue;
    }
    navigationPaths.add(route.path);
    navigation.push({
      name: typeof route.name === "string" && route.name.trim()
        ? route.name
        : route.path,
      path: route.path,
      appName,
    });
  }

  for (const route of projectRoutes) {
    const templates = route.app ? templateEngines.get(route.app) : null;
    if (route.app && !templates) {
      throw new Error(`La ruta "${route.path}" usa la app no registrada "${route.app}".`);
    }
    routes.push({
      ...route,
      context: {
        settings,
        database,
        models,
        registeredModels,
        navigation,
        ...(templates ? { render: templates.render } : {}),
        ...route.context,
      },
    });
  }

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
    if (
      ["GET", "HEAD"].includes(request.method) &&
      serveStaticAsset(rootDir, url.pathname, request, response)
    ) {
      return;
    }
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
      User: auth.User,
      currentUser,
      session,
      csrfToken: session?.csrf_token || null,
      ...route.context,
    };
    attachRequestContext(request, context);
    Promise.resolve()
      .then(() => route.handler(request, response, context))
      .then((result) => {
        if (response.writableEnded || result === undefined) return;
        if (!isHttpResponse(result)) {
          throw new TypeError("Las vistas deben devolver un HttpResponse o finalizar la respuesta manualmente.");
        }
        response.writeHead(result.statusCode, result.headers);
        response.end(result.body);
      })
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
