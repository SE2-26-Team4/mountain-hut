/**
 * Checks the existing email format without backtracking.
 *
 * @param {string} email
 * @returns {boolean}
 */
export function isValidEmailFormat(email) {
  const at = email.indexOf("@");
  const dot = email.lastIndexOf(".", email.length - 2);

  return (
    at > 0 &&
    at === email.lastIndexOf("@") &&
    dot > at + 1 &&
    dot < email.length - 1 &&
    !/\s/.test(email)
  );
}
