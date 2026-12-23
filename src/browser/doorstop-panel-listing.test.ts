// @vitest-environment node

import { expect, it } from "vitest";
import { createFakeFiles, dirEntry, fileEntry, text, tree } from "../test-support.js";
import { loadDoorstopWorkspace } from "./doorstop-panel.js";

it("lists document items without metadata and reports a rejection without retrying", async () => {
  const { files, listFiles } = createFakeFiles({
    reads: { "reqs/.doorstop.yml": text("settings:\n  prefix: REQ\n  digits: 4") },
  });
  listFiles
    .mockResolvedValueOnce(tree([dirEntry("reqs", "reqs")]))
    .mockResolvedValueOnce(tree([fileEntry(".doorstop.yml", "reqs/.doorstop.yml")]))
    .mockRejectedValueOnce(new Error("Permission denied"));

  const { index } = await loadDoorstopWorkspace(files);

  expect(listFiles.mock.calls).toEqual([
    ["", { metadata: "none" }],
    ["reqs", { metadata: "none" }], // discovery
    ["reqs", { metadata: "none" }], // item enumeration
  ]);
  expect(index.diagnostics).toContainEqual({
    severity: "error",
    path: "reqs",
    message: "Could not list item directory: Permission denied",
  });
});
