export { currentWindowsAccount, readWindowsAcl, type WindowsAce } from "../windows-acl";

/** Principals that would make a private path shared. Named explicitly so the
 * threat is visible in the assertion, even though "exactly one account" already
 * excludes them; the English names are the ones this repo's boxes print. */
export const MULTI_USER_PRINCIPALS = [
  "BUILTIN\\Users",
  "Everyone",
  "NT AUTHORITY\\Authenticated Users",
  "BUILTIN\\Administrators",
];
