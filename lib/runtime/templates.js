const fs = require("node:fs");
const path = require("node:path");

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function resolveValue(context, expression) {
  return expression.split(".").reduce((value, part) => {
    if (value === null || value === undefined) return undefined;
    return value[part];
  }, context);
}

function renderString(source, context) {
  const loopPattern = /{% for ([A-Za-z_][A-Za-z0-9_]*) in ([A-Za-z_][A-Za-z0-9_.]*) %}([\s\S]*?){% endfor %}/;
  let output = source;
  let match = output.match(loopPattern);
  while (match) {
    const [, variable, expression, body] = match;
    const collection = resolveValue(context, expression);
    if (!Array.isArray(collection)) {
      throw new TypeError(`La variable "${expression}" debe ser un array para usar for.`);
    }
    const replacement = collection
      .map((item) => renderString(body, { ...context, [variable]: item }))
      .join("");
    output = output.replace(match[0], replacement);
    match = output.match(loopPattern);
  }
  return output.replace(/{{\s*([A-Za-z_][A-Za-z0-9_.]*)\s*}}/g, (_token, expression) => {
    const value = resolveValue(context, expression);
    return value === null || value === undefined ? "" : escapeHtml(value);
  });
}

function createTemplateEngine(templateDirectory) {
  const root = path.resolve(templateDirectory);
  return {
    render(templateName, context = {}) {
      if (typeof templateName !== "string" || path.isAbsolute(templateName)) {
        throw new TypeError("El nombre de la plantilla debe ser una ruta relativa.");
      }
      const filePath = path.resolve(root, templateName);
      if (!filePath.startsWith(`${root}${path.sep}`)) {
        throw new Error("La plantilla debe permanecer dentro de su directorio.");
      }
      return renderString(fs.readFileSync(filePath, "utf8"), context);
    },
  };
}

module.exports = { createTemplateEngine, escapeHtml, renderString };
