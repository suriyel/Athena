import 'dotenv/config';
import { getDb } from './src/db/connection.js';
import { sourceConfigs } from './src/db/schema.js';

const db = getDb();
const configs = await db.select().from(sourceConfigs);
console.log(JSON.stringify(configs, null, 2));
process.exit(0);
