import app from "./app.js";
import { initializeDatabase } from "./db.js";
import { initializeAccounts } from "./init/init-accounts.js";
import { initializeDemoData } from "./init/init-demo-data.js";
import { startWaitingListProcessing } from "./services/waiting-list-service.js";

await initializeDatabase();
await initializeAccounts();
await initializeDemoData();
await startWaitingListProcessing();

const port = Number(process.env.PORT ?? 3000);

app.listen(port, () => {
  console.log(`Mountain Hut API listening on http://localhost:${port}`);
});
