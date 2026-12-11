import assert from "node:assert/strict";
import test from "node:test";
import { availableUpdate } from "../extension/releases.js";

test("links to newer published versions in numeric version order", () => {
  assert.deepEqual(availableUpdate("3.6.2", "v3.6.10"), {
    version: "3.6.10",
    url: "https://github.com/atoriea/Spool/releases/tag/v3.6.10",
  });
  assert.equal(availableUpdate("3.6.2", "v3.6.2.1").version, "3.6.2.1");
});

test("ignores equal, older, prerelease, or malformed tags", () => {
  for (const tag of ["v3.6.2", "v3.6.2.0", "v3.6.1", "v3.6.3-beta", "https://example.com", null]) {
    assert.equal(availableUpdate("3.6.2", tag), null);
  }
});
