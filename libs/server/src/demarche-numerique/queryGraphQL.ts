// this script gets the dossiers of démarche 88444

import ky, { HTTPError, TimeoutError } from "ky";

const ENDPOINT = "https://www.demarches-simplifiees.fr/api/v2/graphql";

// milliseconds
const TIMEOUT_DELAY = 40 * 1000;

/** A request failure whose message contains only text set by this client. */
export class DemarcheNumeriqueRequestError extends Error {}

export default async function (
  token: string,
  query: string,
  variables: Record<string, any>,
  signal?: AbortSignal,
): Promise<any> {
  let response: { errors?: unknown; data: unknown };
  try {
    response = await ky
      .post(ENDPOINT, {
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "User-Agent": "https://github.com/betagouv/pitchou",
        },
        timeout: TIMEOUT_DELAY,
        signal,
        json: {
          query,
          variables,
        },
      })
      .json();
  } catch (error) {
    let message = "Échec de la requête Démarches Numériques.";
    if (error instanceof HTTPError) {
      message = `Échec de la requête Démarches Numériques (HTTP ${error.response.status}).`;
    } else if (error instanceof TimeoutError) {
      message = "Délai dépassé pendant la requête Démarches Numériques.";
    }
    // Ky errors can retain the authenticated request and response body.
    throw new DemarcheNumeriqueRequestError(message);
  }

  if (response.errors)
    throw new DemarcheNumeriqueRequestError("Démarches Numériques a renvoyé une erreur GraphQL.");
  return response.data;
}
