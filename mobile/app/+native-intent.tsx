export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    if (path.includes("dataUrl=")) {
      return "/import-modal";
    }
    return path;
  } catch {
    return "/";
  }
}
