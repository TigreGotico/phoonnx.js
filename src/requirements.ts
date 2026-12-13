/** Version floors of packages that the front end needs in a given release. */
const FLOORS: Record<string, string> = {
  // 13.2.0a1 routes the phonemizer per language (`SynthesisConfig.language`).
  phoonnx: ">=13.2.0a1",
};

/**
 * The micropip requirement of each package. An exact pin replaces the floor of
 * that package; a package with neither installs at its newest release.
 */
export function requirements(packages: string[], pins: Record<string, string> = {}): string[] {
  return packages.map((name) =>
    pins[name] ? `${name}==${pins[name]}` : name + (FLOORS[name] ?? ""));
}
