import {openDb} from '../server/db.ts';
import {refreshGames} from '../server/games.ts';
const db=openDb(':memory:');
try { const rows=await refreshGames(db,Date.now());console.table(rows.slice(0,10)); }
finally{ db.close(); }
