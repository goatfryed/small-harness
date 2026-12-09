import { expect, test } from "bun:test";
import plugin from "./plugin.ts";

test("the package entry point is an OpenCode plugin", () => {
  expect(plugin).toBeDefined();
});
