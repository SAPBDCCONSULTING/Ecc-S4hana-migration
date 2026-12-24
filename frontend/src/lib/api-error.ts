import type { ApiError } from '@migrax/contracts';

/** Error thrown by API helpers; carries the server's code, message and field details. */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: { path: string; message: string }[] = [],
    readonly requestId?: string,
  ) {
    super(message);
  }

  static async from(response: Response): Promise<ApiRequestError> {
    try {
      const body = (await response.json()) as ApiError;
      const e = body.error;
      return new ApiRequestError(response.status, e.code, e.message, e.details ?? [], e.requestId);
    } catch {
      return new ApiRequestError(response.status, 'UNKNOWN', 'The server returned an unexpected response.');
    }
  }
}
