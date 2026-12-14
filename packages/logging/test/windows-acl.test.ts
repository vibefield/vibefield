import { expect, it } from "vitest";
import { parseWindowsAcl } from "../src/windows-acl";

const path = "C:\\Users\\One User\\vault [new]";
const account = "BOX\\One User";
function read(rights: string, extra = "") {
  return parseWindowsAcl(
    path,
    path + " " + account + ":" + rights + "\r\n" + extra + "\r\nlocalized summary\r\n",
  );
}

it("preserves every Windows access entry and fails on incomplete output", () => {
  expect(read("(F)", "  Everyone:(I)(R)\r\n")).toEqual([
    { account, rights: "(F)", inherited: false },
    { account: "Everyone", rights: "(I)(R)", inherited: true },
  ]);
  expect(() => read("(F)", "  malformed entry\r\n")).toThrow();
  expect(() => parseWindowsAcl(path, "unrelated " + account + ":(F)\r\n")).toThrow();
});
