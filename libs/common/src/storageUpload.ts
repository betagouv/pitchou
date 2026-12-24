import type { UploadUrl, UploadedFichier } from "@pitchou/types/API_Pitchou.ts";

/**
 * PUTs one file to a signed storage URL. fetch() cannot report upload
 * progress, hence XMLHttpRequest. The browser fills Content-Type from the
 * File's type, which storage then reports back to the server.
 */
export function putFileToStorage(
  url: string,
  file: File,
  onProgress: (loaded: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) onProgress(event.loaded);
    });
    xhr.addEventListener("load", () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(file.size);
        resolve();
      } else {
        reject(new Error(`L'envoi du fichier ${file.name} a échoué (${xhr.status}).`));
      }
    });
    xhr.addEventListener("error", () => {
      reject(new Error(`L'envoi du fichier ${file.name} a échoué (erreur réseau).`));
    });
    xhr.addEventListener("abort", () => {
      reject(new Error(`L'envoi du fichier ${file.name} a été interrompu.`));
    });
    xhr.send(file);
  });
}

/**
 * Sign each file just before its PUT so a slow transfer cannot use up the
 * next URL's lifetime. Keep progress and returned references in file order.
 */
export async function sendFilesToStorage(
  files: File[],
  requestUploadUrls: (size: number) => Promise<UploadUrl[]>,
  onProgress: (fraction: number) => void,
): Promise<UploadedFichier[]> {
  const empty = files.find((file) => file.size === 0);
  if (empty) throw new Error(`Le fichier ${empty.name} est vide.`);

  const uploads: UploadedFichier[] = [];
  const total = files.reduce((sum, file) => sum + file.size, 0);
  let sentBefore = 0;
  for (const file of files) {
    const urls = await requestUploadUrls(file.size);
    if (urls.length !== 1) {
      throw new Error("Le serveur n'a pas renvoyé une URL par fichier.");
    }
    const [{ id, url }] = urls;
    if (sentBefore === 0) onProgress(0);
    const completedBytes = sentBefore;
    await putFileToStorage(url, file, (loaded) => {
      onProgress((completedBytes + loaded) / total);
    });
    sentBefore += file.size;
    uploads.push({ id, name: file.name });
  }
  return uploads;
}
