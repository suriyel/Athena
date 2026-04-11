import 'dotenv/config';
import { getDb } from './connection.js';
import { SeedRunner } from './seed.js';
import { logger } from '../logger/index.js';

const db = getDb();
const runner = new SeedRunner(db, logger);
runner
  .run()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    logger.error({ err }, 'Seed failed');
    process.exit(1);
  });
