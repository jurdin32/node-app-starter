const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

function identifier(value) {
  if (!IDENTIFIER.test(value)) {
    throw new Error(`Identificador SQL inválido: "${value}".`);
  }
  return `"${value}"`;
}

const fields = {
  id() {
    return { type: "INTEGER", primaryKey: true, autoIncrement: true, nullable: true };
  },
  string(options = {}) {
    return { type: "TEXT", ...options };
  },
  text(options = {}) {
    return { type: "TEXT", ...options };
  },
  integer(options = {}) {
    return { type: "INTEGER", ...options };
  },
  boolean(options = {}) {
    return { type: "INTEGER", ...options, boolean: true };
  },
  dateTime(options = {}) {
    return { type: "TEXT", ...options, dateTime: true };
  },
  json(options = {}) {
    return { type: "TEXT", ...options, json: true };
  },
  foreignKey(table, options = {}) {
    return {
      type: "INTEGER",
      ...options,
      references: { table, column: options.column || "id" },
    };
  },
};

function normalizeValue(field, value) {
  if (value === undefined || value === null) return value;
  if (field.boolean) return value ? 1 : 0;
  if (field.json) return JSON.stringify(value);
  if (field.dateTime && value instanceof Date) return value.toISOString();
  return value;
}

function decodeRow(schema, row) {
  if (!row) return null;
  const result = { ...row };
  for (const [name, field] of Object.entries(schema)) {
    if (result[name] === null || result[name] === undefined) continue;
    if (field.boolean) result[name] = Boolean(result[name]);
    if (field.json) result[name] = JSON.parse(result[name]);
    if (field.dateTime) result[name] = new Date(result[name]);
  }
  return result;
}

class Model {
  static configure({ table, fields: schema }) {
    if (!table || !IDENTIFIER.test(table) || !schema || typeof schema !== "object") {
      throw new TypeError("Model.configure requiere un table y un objeto fields válidos.");
    }
    for (const [name, field] of Object.entries(schema)) {
      identifier(name);
      if (!["INTEGER", "REAL", "TEXT", "BLOB"].includes(field.type)) {
        throw new TypeError(`Tipo de campo no soportado en "${name}".`);
      }
      if (field.references) {
        identifier(field.references.table);
        identifier(field.references.column);
      }
      if (
        field.onDelete &&
        !["CASCADE", "RESTRICT", "SET NULL", "SET DEFAULT", "NO ACTION"].includes(field.onDelete)
      ) {
        throw new TypeError(`Acción onDelete inválida en "${name}".`);
      }
    }
    this.modelDefinition = { table, fields: schema };
  }

  static bind(database) {
    if (!this.modelDefinition) {
      throw new Error(`${this.name} debe llamar configure() antes de bind().`);
    }
    this.database = database;
  }

  static get definition() {
    if (!this.modelDefinition || !this.database) {
      throw new Error(`${this.name} no está configurado o conectado a una base de datos.`);
    }
    return this.modelDefinition;
  }

  static get columns() {
    return Object.entries(this.definition.fields);
  }

  static syncSchema(database = this.database) {
    const { table, fields: schema } = this.definition;
    const definitions = Object.entries(schema).map(([name, field]) => {
      let column = `${identifier(name)} ${field.type}`;
      if (field.primaryKey) column += " PRIMARY KEY";
      if (field.autoIncrement) column += " AUTOINCREMENT";
      if (!field.nullable && !field.primaryKey) column += " NOT NULL";
      if (field.unique) column += " UNIQUE";
      if (field.default !== undefined) {
        const defaultValue = normalizeValue(field, field.default);
        column += ` DEFAULT '${String(defaultValue).replaceAll("'", "''")}'`;
      }
      if (field.references) {
        column += ` REFERENCES ${identifier(field.references.table)}(${identifier(field.references.column)})`;
        if (field.onDelete) column += ` ON DELETE ${field.onDelete}`;
      }
      return column;
    });
    database.exec(
      `CREATE TABLE IF NOT EXISTS ${identifier(table)} (${definitions.join(", ")})`,
    );
  }

  static create(values) {
    const { table, fields: schema } = this.definition;
    const entries = Object.entries(values);
    for (const [name, value] of entries) {
      if (!schema[name] || schema[name].primaryKey) {
        throw new Error(`Campo no asignable: "${name}".`);
      }
      if ((value === null || value === undefined) && !schema[name].nullable) {
        throw new Error(`El campo "${name}" es obligatorio.`);
      }
    }
    for (const [name, field] of Object.entries(schema)) {
      if (!field.primaryKey && !field.nullable && values[name] === undefined && field.default === undefined) {
        throw new Error(`El campo "${name}" es obligatorio.`);
      }
    }
    if (entries.length === 0) {
      throw new Error("create() requiere al menos un campo.");
    }

    const columns = entries.map(([name]) => identifier(name)).join(", ");
    const placeholders = entries.map(() => "?").join(", ");
    const result = this.database.run(
      `INSERT INTO ${identifier(table)} (${columns}) VALUES (${placeholders})`,
      ...entries.map(([name, value]) => normalizeValue(schema[name], value)),
    );
    const idField = Object.entries(schema).find(([, field]) => field.primaryKey);
    return idField ? this.findById(result.lastInsertRowid) : null;
  }

  static all({ limit = 100, offset = 0 } = {}) {
    if (!Number.isInteger(limit) || limit < 1 || !Number.isInteger(offset) || offset < 0) {
      throw new RangeError("limit debe ser positivo y offset no puede ser negativo.");
    }
    const { table, fields: schema } = this.definition;
    const rows = this.database.all(
      `SELECT * FROM ${identifier(table)} LIMIT ? OFFSET ?`,
      limit,
      offset,
    );
    return rows.map((row) => decodeRow(schema, row));
  }

  static findById(id) {
    const { table, fields: schema } = this.definition;
    const primaryKey = Object.entries(schema).find(([, field]) => field.primaryKey);
    if (!primaryKey) throw new Error(`${this.name} no define una clave primaria.`);
    const row = this.database.get(
      `SELECT * FROM ${identifier(table)} WHERE ${identifier(primaryKey[0])} = ?`,
      id,
    );
    return decodeRow(schema, row);
  }

  static filter(criteria = {}) {
    const { table, fields: schema } = this.definition;
    const entries = Object.entries(criteria);
    for (const [name] of entries) {
      if (!schema[name]) throw new Error(`Campo de filtro desconocido: "${name}".`);
    }
    if (entries.length === 0) return this.all();
    const where = entries.map(([name]) => `${identifier(name)} = ?`).join(" AND ");
    const rows = this.database.all(
      `SELECT * FROM ${identifier(table)} WHERE ${where}`,
      ...entries.map(([name, value]) => normalizeValue(schema[name], value)),
    );
    return rows.map((row) => decodeRow(schema, row));
  }

  static update(id, values) {
    const { table, fields: schema } = this.definition;
    const entries = Object.entries(values);
    if (entries.length === 0) throw new Error("update() requiere al menos un campo.");
    for (const [name, value] of entries) {
      if (!schema[name] || schema[name].primaryKey) {
        throw new Error(`Campo no actualizable: "${name}".`);
      }
      if ((value === null || value === undefined) && !schema[name].nullable) {
        throw new Error(`El campo "${name}" es obligatorio.`);
      }
    }
    const primaryKey = Object.entries(schema).find(([, field]) => field.primaryKey);
    if (!primaryKey) throw new Error(`${this.name} no define una clave primaria.`);
    this.database.run(
      `UPDATE ${identifier(table)} SET ${entries.map(([name]) => `${identifier(name)} = ?`).join(", ")} WHERE ${identifier(primaryKey[0])} = ?`,
      ...entries.map(([name, value]) => normalizeValue(schema[name], value)),
      id,
    );
    return this.findById(id);
  }

  static delete(id) {
    const { table, fields: schema } = this.definition;
    const primaryKey = Object.entries(schema).find(([, field]) => field.primaryKey);
    if (!primaryKey) throw new Error(`${this.name} no define una clave primaria.`);
    return this.database.run(
      `DELETE FROM ${identifier(table)} WHERE ${identifier(primaryKey[0])} = ?`,
      id,
    ).changes > 0;
  }

  static count() {
    const { table } = this.definition;
    return this.database.get(`SELECT COUNT(*) AS count FROM ${identifier(table)}`).count;
  }
}

function loadModels(rootDir, installedApps, database) {
  const registered = [];
  for (const appName of installedApps) {
    if (!/^[a-z][a-z0-9_]*$/.test(appName)) {
      throw new Error(`Nombre de app inválido en la configuración: "${appName}".`);
    }
    const modelsPath = require("node:path").join(rootDir, "apps", appName, "models.js");
    if (!require("node:fs").existsSync(modelsPath)) continue;
    const exported = require(modelsPath);
    for (const model of Object.values(exported)) {
      if (typeof model !== "function" || !(model.prototype instanceof Model)) continue;
      model.bind(database);
      registered.push({ appName, model });
    }
  }
  return registered;
}

function migrateModels(database, registeredModels) {
  database.exec(
    "CREATE TABLE IF NOT EXISTS _framework_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)",
  );
  database.transaction(() => {
    for (const { appName, model } of registeredModels) {
      model.syncSchema(database);
      database.run(
        "INSERT OR IGNORE INTO _framework_migrations (name, applied_at) VALUES (?, ?)",
        `${appName}.${model.name}`,
        new Date().toISOString(),
      );
    }
  });
}

module.exports = { Model, fields, loadModels, migrateModels };
