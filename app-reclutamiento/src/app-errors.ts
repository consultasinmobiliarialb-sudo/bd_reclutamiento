/** Failures a route answers: the error handler maps each class to its status. */

export class BadRequestError extends Error {
  override name = "BadRequestError";
}
