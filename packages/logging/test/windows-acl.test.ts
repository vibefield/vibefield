import { expect, it } from "vitest";
import { parseWindowsAcl, singleOwnerAcl } from "../src/windows-acl";

const path = "C:\\Users\\One User\\vault [new]";
const account = "BOX\\One User";
function read(rights: string, extra = "") {
  return parseWindowsAcl(
    path,
    path + " " + account + ":" + rights + "\r\n" + extra + "\r\nlocalized summary\r\n",
  );
}

it("requires precisely the token's explicit full grant for the requested object kind", () => {
  expect(singleOwnerAcl(read("(F)"), account.toLowerCase(), false)).toBe(true);
  expect(singleOwnerAcl(read("(OI)(CI)(F)"), account, true)).toBe(true);
  expect(singleOwnerAcl(read("(F)"), account, true)).toBe(false);
  expect(singleOwnerAcl(read("(F)"), "OTHER\\One User", false)).toBe(false);
  for (const rights of ["(I)(F)", "(OI)(CI)(F)", "(R)", "(DENY)(F)"])
    expect(singleOwnerAcl(read(rights), account, false)).toBe(false);
  expect(singleOwnerAcl(read("(F)", "  Everyone:(R)\r\n"), account, false)).toBe(false);
  expect(() => read("(F)", "  malformed entry\r\n")).toThrow();
  expect(() => parseWindowsAcl(path, "unrelated " + account + ":(F)\r\n")).toThrow();
});
