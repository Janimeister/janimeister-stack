// Most browsers also name the ones they are compatible with, so the order
// matters: Chrome comes after the browsers built on it, and Safari is last.
const browsers: [name: string, version: RegExp][] = [
  ["Edge", /Edg(?:A|iOS)?\/(\d+)/],
  ["Opera", /(?:OPR|OPT)\/(\d+)/],
  ["Samsung Internet", /SamsungBrowser\/(\d+)/],
  ["Firefox", /(?:Firefox|FxiOS)\/(\d+)/],
  ["Chrome", /(?:Chrome|CriOS)\/(\d+)/],
  ["Safari", /Version\/(\d+).* Safari\//],
];

// iPhones also say Mac OS X, and Android also says Linux. An iPad usually
// presents itself as a Mac, and nothing in the string tells them apart.
const systems: [name: string, pattern: RegExp][] = [
  ["iPhone", /iPhone/],
  ["iPad", /iPad/],
  ["Android", /Android/],
  ["Windows", /Windows/],
  ["Mac", /Macintosh/],
  ["ChromeOS", /CrOS/],
  ["Linux", /Linux/],
];

/** Names the browser and system in a user agent, such as "Edge 131 (Windows)". */
export function browserName(agent: string | null) {
  if (!agent) return null;
  const system = systems.find(([, pattern]) => pattern.test(agent))?.[0];
  for (const [name, version] of browsers) {
    const match = version.exec(agent);
    if (match) return `${name} ${match[1]}` + (system ? ` (${system})` : "");
  }
  return null;
}
