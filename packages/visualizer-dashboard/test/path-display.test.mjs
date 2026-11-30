import assert from "node:assert/strict";
import test from "node:test";
import { displayPath, displayPathsInText } from "../src/components/pathDisplay.js";

test("uses the nearest package root for Windows and POSIX paths", () => {
  const roots = ["C:\\Repo", "C:\\Repo\\packages\\ui", "/repo", "/repo/app"];
  assert.equal(displayPath("c:\\repo\\packages\\ui\\src\\Button.tsx", roots), "src/Button.tsx");
  assert.equal(displayPath("/repo/app/src/Page.tsx", roots), "src/Page.tsx");
  assert.equal(displayPath("/repo/application/src/Page.tsx", ["/repo/app"]), "/repo/application/src/Page.tsx");
  assert.equal(displayPath("c:\\repo\\ui-other\\Page.tsx", ["C:\\repo\\ui"]), "c:\\repo\\ui-other\\Page.tsx");
  assert.equal(displayPath("c:\\src\\Page.tsx", ["C:\\"]), "src/Page.tsx");
  assert.equal(displayPath("/repo/app/src/Page.tsx"), "/repo/app/src/Page.tsx");
});

test("shortens paths in traces without matching unrelated path prefixes", () => {
  const text = "Child (C:\\repo\\ui\\src\\Child.tsx): see C:\\repo\\other\\File.tsx";
  assert.equal(displayPathsInText(text, ["C:\\repo\\ui"]), "Child (src\\Child.tsx): see C:\\repo\\other\\File.tsx");
});
