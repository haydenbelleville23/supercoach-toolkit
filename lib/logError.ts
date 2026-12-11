/** Logs an error only while developing; visitors never see technical details. */
export function logErrorInDevelopment(error: unknown): void {
  if (process.env.NODE_ENV === "development") console.error(error);
}
