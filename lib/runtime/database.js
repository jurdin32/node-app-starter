const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const drivers = new Map();

class SQLiteDatabase {
  constructor(config = {}, rootDir = process.cwd()) {
    const filename = path.resolve(rootDir, config.path || "data/application.sqlite");
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    this.connection = new DatabaseSync(filename);
    this.connection.exec("PRAGMA foreign_keys = ON");
  }

  all(sql, ...params) {
    return this.connection.prepare(sql).all(...params);
  }

  get(sql, ...params) {
    return this.connection.prepare(sql).get(...params);
  }

  run(sql, ...params) {
    return this.connection.prepare(sql).run(...params);
  }

  exec(sql) {
    return this.connection.exec(sql);
  }

  transaction(callback) {
    this.exec("BEGIN IMMEDIATE");
    try {
      const result = callback(this);
      this.exec("COMMIT");
      return result;
    } catch (error) {
      this.exec("ROLLBACK");
      throw error;
    }
  }

  close() {
    this.connection.close();
  }
}

drivers.set("sqlite", (config, rootDir) => new SQLiteDatabase(config, rootDir));

function registerDatabaseDriver(name, factory) {
  if (!/^[a-z][a-z0-9_-]*$/.test(name) || typeof factory !== "function") {
    throw new TypeError("El driver requiere un nombre válido y una función factory.");
  }
  if (drivers.has(name)) {
    throw new Error(`El driver "${name}" ya está registrado.`);
  }
  drivers.set(name, factory);
}

function createDatabase(config = {}, rootDir = process.cwd()) {
  const { driver = "sqlite", adapter } = config;
  const factory = drivers.get(driver);
  if (factory) {
    return factory(config, rootDir);
  }

  if (!adapter) {
    throw new Error(
      `No hay un driver "${driver}" registrado. Configura un adapter local o registra uno con registerDatabaseDriver().`,
    );
  }

  const adapterPath = path.resolve(rootDir, adapter);
  const adapterModule = require(adapterPath);
  if (typeof adapterModule.createDatabase !== "function") {
    throw new TypeError(`El adapter "${adapter}" debe exportar createDatabase(config).`);
  }
  return adapterModule.createDatabase(config, rootDir);
}

module.exports = { SQLiteDatabase, createDatabase, registerDatabaseDriver };
