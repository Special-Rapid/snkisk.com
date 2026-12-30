import { array, changes, natural, object, type Database } from './bindings.mts';
import { normalizeProfile, type Profile } from '../../shared/profile/model.mts';

async function stored(db: Database) {
  const row = await db.prepare('SELECT revision, document FROM personal_profile WHERE id = 1').first();
  if (!object(row) || !natural(row['revision'])) throw new Error('Invalid revision');
  const { revision, document } = row;
  if (document === null && revision === 0) return { revision, document, profile: null };
  if (typeof document !== 'string') throw new Error('Invalid snapshot');
  const raw: unknown = JSON.parse(document);
  const profile = normalizeProfile(raw);
  if (!profile || !object(raw) || !array(raw['links'])) throw new Error('Invalid profile');
  // Visibility of external sources depends on the exact saved URL, not its canonical form.
  for (const [index, link] of profile.links.entries()) {
    const source = raw['links'][index];
    if (!object(source) || typeof source['url'] !== 'string') throw new Error('Invalid saved link');
    link.url = source['url'];
  }
  return { revision, document, profile };
}

export async function readSnapshot(db: Database) {
  const { revision, profile } = await stored(db);
  return { revision, profile };
}

export async function publishSnapshot(db: Database, revision: number, profile: Profile) {
  const initial = await stored(db);
  const document = JSON.stringify(profile);
  if (initial.revision !== revision) {
    return initial.revision === revision + 1 && initial.document === document ? initial.revision : null;
  }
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
  if (changes(result) === 1) return revision + 1;
  const current = await stored(db);
  if (current.revision === revision + 1 && current.document === document) {
    return current.revision;
  }
  return null;
}
