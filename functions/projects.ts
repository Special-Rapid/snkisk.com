import { projects } from '../server/projects.mts';

export function onRequest({ request }: { request: Request }) {
  return projects(request);
}
