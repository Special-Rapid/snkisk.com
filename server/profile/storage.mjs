export async function readSnapshot(db) {
  const row = await db.prepare('SELECT revision, document FROM personal_profile WHERE id = 1').first();
  if (!row) throw new Error('Profile has not been initialized');
  return { revision: row.revision, profile: row.document === null ? null : JSON.parse(row.document) };
}

export async function publishSnapshot(db, revision, profile) {
  const document = JSON.stringify(profile);
  const result = await db.prepare(
    `UPDATE personal_profile SET document = ?, revision = revision + 1 WHERE id = 1 AND revision = ?
       AND (? = 1 OR coalesce(json_array_length(document, '$.posts'),0) = 0)`,
  ).bind(document, revision, Number(Array.isArray(profile.posts))).run();
  if (result.meta.changes === 1) return revision + 1;
  const current = await readSnapshot(db);
  if (current.revision === revision + 1 && JSON.stringify(current.profile) === document) {
    return current.revision;
  }
  return null;
}
