import { parseArgs } from "node:util";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { closeDatabaseConnection, directDatabaseConnection } from "@pitchou/server/database.ts";
import {
  deleteEvenementsBeforeDate,
  deleteEvenementsByEmail,
} from "@pitchou/server/database/evenements_metriques.ts";
import {
  deleteExternalApiRequestsBeforeDate,
  deleteExternalApiRequestsByUserEmail,
} from "@pitchou/server/database/externalApi/requests.ts";
import { subWeeks } from "date-fns";

const { values: args } = parseArgs({
  options: { email: { type: "string" }, "conserver-dernières-semaines": { type: "string" } },
});

const email = args["email"];

const weeksArgument = args["conserver-dernières-semaines"];
const numberWeeksToKeep = weeksArgument === undefined ? undefined : Number(weeksArgument);

if (numberWeeksToKeep !== undefined) {
  if (!Number.isSafeInteger(numberWeeksToKeep)) {
    console.error(`"${args["conserver-dernières-semaines"]}" n'est pas un nombre`);
    process.exit(1);
  }

  if (numberWeeksToKeep < 0) {
    console.error(`C'est bizarre d'avoir mis un nombre négatif en nombre de semaines à conserver`);
    process.exit(1);
  }
  if (numberWeeksToKeep === 0) {
    console.error(`C'est bizarre d'avoir mis 0 en nombre de semaines à conserver`);
    process.exit(1);
  }
}

if (!email && !numberWeeksToKeep) {
  console.error(`Il manque soit l'argument "--email", soit "--conserver-dernières-semaines"`);
  process.exit(1);
}
if (email && numberWeeksToKeep) {
  console.error(
    `Il y a les deux arguments "--email" et "--conserver-dernières-semaines". Cette situation n'est pas gérée. N'en choisir qu'un seul`,
  );
  process.exit(1);
}

try {
  if (email) {
    const { events, requests } = await directDatabaseConnection.transaction(
      async (trx) => {
        const events = await deleteEvenementsByEmail(email, trx);
        const requests = await deleteExternalApiRequestsByUserEmail(email, trx);
        return { events, requests };
      },
      { isolationLevel: "repeatable read" },
    );
    console.log(events, `évènements supprimés concernant l'utilisateur.rice`, email);
    console.log(requests, "requêtes API supprimées pour le compte", email);
  }

  if (numberWeeksToKeep) {
    const date = subWeeks(new Date(), numberWeeksToKeep);
    const cutoff = format(date, "d MMMM yyyy", { locale: fr });
    const numberDeleted = await deleteEvenementsBeforeDate(date);
    console.log(numberDeleted, `évènements qui dataient d'avant le`, cutoff, `supprimés`);
    const requestsDeleted = await deleteExternalApiRequestsBeforeDate(date);
    console.log(requestsDeleted, "requêtes API antérieures au", cutoff, "supprimées");
  }
} finally {
  await closeDatabaseConnection();
}
