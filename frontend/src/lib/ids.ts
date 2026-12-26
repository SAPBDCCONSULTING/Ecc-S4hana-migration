import { notFound } from 'next/navigation';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (id: string) => UUID.test(id);

/** A malformed id in the URL is a missing page, not a server error. */
export function uuidOrNotFound(id: string): string {
  if (!UUID.test(id)) notFound();
  return id;
}
