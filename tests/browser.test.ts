import { expect, test } from "vitest";
import { browserName } from "../src/browser";

const chrome = (system: string, mobile = "") =>
  `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0${mobile} Safari/537.36`;
const webkit = (system: string, rest: string) =>
  `Mozilla/5.0 (${system}) AppleWebKit/605.1.15 (KHTML, like Gecko) ${rest}`;
const windows = "Windows NT 10.0; Win64; x64";
const mac = "Macintosh; Intel Mac OS X 10_15_7";
const iphone = "iPhone; CPU iPhone OS 18_1 like Mac OS X";
const android = "Linux; Android 10; K";

test.each([
  [chrome(windows), "Chrome 131 (Windows)"],
  [chrome(android, " Mobile"), "Chrome 131 (Android)"],
  [chrome("X11; CrOS x86_64 14541.0.0"), "Chrome 131 (ChromeOS)"],
  [chrome(windows) + " Edg/132.0.0.0", "Edge 132 (Windows)"],
  [chrome(android, " Mobile") + " EdgA/132.0.0.0", "Edge 132 (Android)"],
  [chrome(windows) + " OPR/116.0.0.0", "Opera 116 (Windows)"],
  [
    chrome(android).replace("Chrome/", "SamsungBrowser/27.0 Chrome/"),
    "Samsung Internet 27 (Android)",
  ],
  [
    "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
    "Firefox 133 (Linux)",
  ],
  [webkit(mac, "Version/18.1 Safari/605.1.15"), "Safari 18 (Mac)"],
  [
    webkit(iphone, "Version/18.1 Mobile/15E148 Safari/604.1"),
    "Safari 18 (iPhone)",
  ],
  [
    webkit(iphone, "CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1"),
    "Chrome 131 (iPhone)",
  ],
  [
    webkit(iphone, "FxiOS/133.0 Mobile/15E148 Safari/605.1.15"),
    "Firefox 133 (iPhone)",
  ],
  [
    webkit(iphone, "Version/18.0 EdgiOS/132.0 Mobile/15E148 Safari/604.1"),
    "Edge 132 (iPhone)",
  ],
  ["Firefox/133.0", "Firefox 133"],
  ["curl/8.5.0", null],
  ["", null],
  [null, null],
])("browserName(%j)", (agent, name) => {
  expect(browserName(agent)).toBe(name);
});
