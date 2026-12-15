/** Imported scores carry no invented question responses. */
export function isImportedPopScore(row: {
  ratingSource?: string | null;
  rating_source?: string | null;
  popscore?: number | string | null;
}) {
  return (
    (row.ratingSource ?? row.rating_source) === "letterboxd_import" &&
    Number(row.popscore) === 100
  );
}
