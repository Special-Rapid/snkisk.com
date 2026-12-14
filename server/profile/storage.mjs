export async function readSnapshot(db) {
  const row = await db.prepare('SELECT revision, document FROM personal_profile WHERE id = 1').first();
  if (!row) throw new Error('Profile has not been initialized');
  return { revision: row.revision, profile: row.document === null ? null : JSON.parse(row.document) };
}

export async function publishSnapshot(db, revision, profile) {
  const document = JSON.stringify(profile);
  const result = await db.prepare(
    `UPDATE personal_profile SET document = ?, revision = revision + 1 WHERE id = 1 AND revision = ?
       AND (? = 1 OR coalesce(json_array_length(document, '$.posts'),0) = 0)
       AND (? = 1 OR json_type(document, '$.timelineEnabled') IS NULL)
       AND (? = 1 OR json_type(document, '$.githubDigestEnabled') IS NULL)
       AND (? = 1 OR json_type(document, '$.githubAiEnabled') IS NULL)
       AND (? = 1 OR json_type(document, '$.githubDigestMode') IS NULL)`,
  ).bind(document, revision, Number(Array.isArray(profile.posts)),
    Number(typeof profile.timelineEnabled === 'boolean'), Number(typeof profile.githubDigestEnabled === 'boolean'),
    Number(typeof profile.githubAiEnabled === 'boolean'), Number(profile.githubDigestMode !== undefined)).run();
  if (result.meta.changes === 1) return revision + 1;
  const current = await readSnapshot(db);
  if (current.revision === revision + 1 && JSON.stringify(current.profile) === document) {
    return current.revision;
  }
  return null;
}
