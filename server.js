require('dotenv').config();

const http = require('node:http');

const { createApp } = require('./src/app');
const { loadConfig } = require('./src/config');
const { openDatabase } = require('./src/db');
const { initializeSchema } = require('./src/schema');

function main() {
  let db;

  try {
    const config = loadConfig(process.env, __dirname);
    const publicUrl = new URL(config.publicOrigin);
    publicUrl.pathname = '/';

    db = openDatabase(config.databasePath);
    initializeSchema(db, config);

    const server = http.createServer(createApp({ config, db }));

    server.on('error', (error) => {
      console.error(`Failed to start Haifeng website: ${error.message}`);
      if (db) db.close();
      process.exitCode = 1;
    });

    server.listen(config.port, config.host, () => {
      console.log(`Haifeng website running at ${publicUrl.toString()}`);
      console.log(`Admin path: ${config.adminPath}`);
    });
  } catch (error) {
    console.error(`Failed to start Haifeng website: ${error.message}`);
    if (db) db.close();
    process.exitCode = 1;
  }
}

main();
