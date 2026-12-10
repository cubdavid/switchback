/** Instructor sign-in is limited to the emails in INSTRUCTOR_EMAILS (comma separated). */
export function isAllowedInstructor(
  email: string | null | undefined,
  list = process.env.INSTRUCTOR_EMAILS,
): boolean {
  if (!email) return false;
  const allowed = (list ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return allowed.includes(email.trim().toLowerCase());
}
