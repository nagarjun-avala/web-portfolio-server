/**
 * What visitors of the public site may see.
 *
 * Hidden: drafts, private items, and scheduled posts whose time has not come.
 * Archived items stay visible: the site labels them as archived.
 * Items without a status or visibility (older records) count as public.
 */
type Publishable = {
  status?: string | null;
  visibility?: string | null;
  scheduledFor?: Date | string | null;
};

export function isPublicItem(item: Publishable, now = new Date()): boolean {
  if (item.visibility === "PRIVATE") return false;
  if (item.status === "DRAFT") return false;
  if (item.status === "SCHEDULED") {
    if (!item.scheduledFor) return false;
    return new Date(item.scheduledFor).getTime() <= now.getTime();
  }
  return true;
}

export function publicItems<T extends Publishable>(items: T[]): T[] {
  const now = new Date();
  return items.filter((item) => isPublicItem(item, now));
}
