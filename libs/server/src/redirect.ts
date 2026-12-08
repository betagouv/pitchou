const BASE_ORIGIN = "https://pitchou.invalid";
const UNSAFE_PATH_CHARACTERS = /[\p{Cc}\\]/u;

/** Resolve a same-origin return path and preserve its query and fragment. */
export function sanitizeInternalPath(target: unknown): string {
  if (
    typeof target !== "string" ||
    !target.startsWith("/") ||
    target.startsWith("//") ||
    UNSAFE_PATH_CHARACTERS.test(target)
  ) {
    return "/";
  }

  try {
    const url = new URL(target, BASE_ORIGIN);
    const decodedPath = decodeURIComponent(url.pathname);
    if (
      url.origin !== BASE_ORIGIN ||
      decodedPath.startsWith("//") ||
      UNSAFE_PATH_CHARACTERS.test(decodedPath)
    ) {
      return "/";
    }
    return url.pathname + url.search + url.hash;
  } catch {
    return "/";
  }
}
