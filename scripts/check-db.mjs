import 'dotenv/config';
import { getDb } from '../src/db/connection.js';
import { sourceConfigs } from '../src/db/schema.js';

const db = getDb();
const rows = await db.select().from(sourceConfigs);
console.log(JSON.stringify(rows, null, 2));
process.exit(0);
