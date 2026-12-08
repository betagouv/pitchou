export function isSettingsPath(path: string): boolean {
  return /^\/parametres(?:[/?#]|$)/u.test(path);
}
