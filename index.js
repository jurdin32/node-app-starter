#!/usr/bin/env node

const { FRAMEWORK_VERSION, startProject } = require("./lib/generator");

function printUsage() {
  console.log(`Uso:
  npx --yes github:jurdin32/node-app-starter startproject <nombre>
  npx --yes github:jurdin32/node-app-starter --version

  En desarrollo local:
  node index.js startproject <nombre>

  Crea un proyecto Node.js. Dentro del proyecto:
  node manage.js startapp <nombre>
  node manage.js migrate
  node manage.js createsuperuser <usuario>
  node manage.js runserver [puerto]`);
}

function main(args) {
  const [command, name] = args;

  if (command === "--version" || command === "-v") {
    console.log(`Node App Starter ${FRAMEWORK_VERSION}`);
    return;
  }

  if (command === "--help" || command === "-h") {
    printUsage();
    return;
  }

  if (command === "startproject" && name) {
    const projectPath = startProject(name, process.cwd());
    console.log(`Proyecto creado en ${projectPath}`);
    console.log(`\nSiguiente paso:\n  cd ${name}\n  node manage.js startapp hola\n  node manage.js migrate\n  node manage.js createsuperuser admin\n  node manage.js runserver`);
    return;
  }

  printUsage();
  process.exitCode = 1;
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`Error: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = { main };
