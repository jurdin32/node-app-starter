const requestTemplateRenderers = new WeakMap();
const responseMarker = Symbol("frameworkResponse");

class HttpResponse {
  constructor(body = "", options = {}) {
    if (typeof body !== "string" && !Buffer.isBuffer(body)) {
      throw new TypeError("El contenido de HttpResponse debe ser texto o un Buffer.");
    }

    const {
      status = 200,
      contentType = "text/html; charset=utf-8",
      headers = {},
    } = options;
    if (!Number.isInteger(status) || status < 100 || status > 599) {
      throw new RangeError("El estado HTTP debe ser un entero entre 100 y 599.");
    }
    if (!headers || typeof headers !== "object" || Array.isArray(headers)) {
      throw new TypeError("Las cabeceras de HttpResponse deben ser un objeto.");
    }

    this.statusCode = status;
    this.headers = { ...headers };
    if (
      contentType &&
      !Object.keys(this.headers).some((name) => name.toLowerCase() === "content-type")
    ) {
      this.headers["content-type"] = contentType;
    }
    this.body = body;
    this[responseMarker] = true;
  }
}

function render(request, templateName, context = {}, options = {}) {
  const renderTemplate = requestTemplateRenderers.get(request);
  if (!renderTemplate) {
    throw new Error("render(request, ...) requiere una ruta asociada a una app con templates.");
  }
  return new HttpResponse(renderTemplate(templateName, context), options);
}

function redirect(location, status = 302) {
  if (typeof location !== "string" || !location) {
    throw new TypeError("redirect requiere una URL de destino.");
  }
  return new HttpResponse("", {
    status,
    contentType: "text/plain; charset=utf-8",
    headers: { location },
  });
}

function attachRequestContext(request, context) {
  request.user = context.currentUser;
  request.auth = context.auth;
  request.User = context.User;
  request.models = context.models;
  request.registeredModels = context.registeredModels;
  request.database = context.database;
  request.settings = context.settings;
  request.session = context.session;
  request.csrfToken = context.csrfToken;
  request.navigation = context.navigation;
  if (typeof context.render === "function") {
    requestTemplateRenderers.set(request, context.render);
  }
}

function isHttpResponse(value) {
  return Boolean(value?.[responseMarker]);
}

module.exports = {
  HttpResponse,
  attachRequestContext,
  isHttpResponse,
  redirect,
  render,
};
