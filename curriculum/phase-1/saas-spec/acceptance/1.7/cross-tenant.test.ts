// Acceptance tests for checkpoint 1.7 (SPEC.md, "Tenant isolation"). Don't change the assertions.
//
// Two companies use the platform. Everything Bob (at Beta) tries against Alice's org (Acme) must
// fail with 404, whether he goes through Acme's URL or smuggles Acme's IDs into Beta's URLs.
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createOrg,
  createProject,
  invite,
  signUp,
  type Org,
  type Project,
  type Session,
} from '#tests/helpers/api.ts';
import { useTestApp } from '#tests/helpers/test-app.ts';

describe('1.7 cross-tenant isolation', () => {
  const app = useTestApp();
  let alice: Session;
  let bob: Session;
  let acme: Org;
  let beta: Org;
  let acmeProject: Project;

  beforeEach(async () => {
    alice = await signUp(app, { name: 'Alice' });
    bob = await signUp(app, { name: 'Bob' });
    acme = await createOrg(app, alice, { name: 'Acme' });
    beta = await createOrg(app, bob, { name: 'Beta' });
    acmeProject = await createProject(app, alice, acme.id, 'Acme secret plans');
  });

  it.each([
    ['GET', () => `/orgs/${acme.id}`],
    ['PATCH', () => `/orgs/${acme.id}`],
    ['DELETE', () => `/orgs/${acme.id}`],
    ['GET', () => `/orgs/${acme.id}/members`],
    ['GET', () => `/orgs/${acme.id}/invitations`],
    ['POST', () => `/orgs/${acme.id}/invitations`],
    ['GET', () => `/orgs/${acme.id}/projects`],
    ['POST', () => `/orgs/${acme.id}/projects`],
    ['GET', () => `/orgs/${acme.id}/projects/${acmeProject.id}`],
    ['PATCH', () => `/orgs/${acme.id}/projects/${acmeProject.id}`],
    ['DELETE', () => `/orgs/${acme.id}/projects/${acmeProject.id}`],
    ['PATCH', () => `/orgs/${acme.id}/members/${alice.user.id}`],
    ['DELETE', () => `/orgs/${acme.id}/members/${alice.user.id}`],
  ])('%s %s through the other org’s URL is 404', async (method, path) => {
    const body = { name: 'Hijacked', role: 'member', email: 'bob@beta.example' };
    const request = app.http[method.toLowerCase() as 'get' | 'post' | 'patch' | 'delete'](path()).set(
      bob.auth,
    );
    const response = method === 'GET' || method === 'DELETE' ? await request : await request.send(body);
    expect(response.status).toBe(404);
  });

  it.each([
    ['GET', () => `/orgs/${beta.id}/projects/${acmeProject.id}`],
    ['PATCH', () => `/orgs/${beta.id}/projects/${acmeProject.id}`],
    ['DELETE', () => `/orgs/${beta.id}/projects/${acmeProject.id}`],
    ['PATCH', () => `/orgs/${beta.id}/members/${alice.user.id}`],
    ['DELETE', () => `/orgs/${beta.id}/members/${alice.user.id}`],
  ])('%s %s with another tenant’s ID inside your own org is 404', async (method, path) => {
    const request = app.http[method.toLowerCase() as 'get' | 'patch' | 'delete'](path()).set(bob.auth);
    const response =
      method === 'PATCH' ? await request.send({ name: 'Hijacked', role: 'member' }) : await request;
    expect(response.status).toBe(404);
  });

  it('leaves the other tenant’s data untouched after all those attempts', async () => {
    await app.http
      .patch(`/orgs/${beta.id}/projects/${acmeProject.id}`)
      .set(bob.auth)
      .send({ name: 'Hijacked' });
    await app.http.delete(`/orgs/${beta.id}/projects/${acmeProject.id}`).set(bob.auth);

    const response = await app.http.get(`/orgs/${acme.id}/projects/${acmeProject.id}`).set(alice.auth);
    expect(response.status).toBe(200);
    expect(response.body.project.name).toBe('Acme secret plans');
  });

  it('does not move a project into another org through PATCH', async () => {
    const response = await app.http
      .patch(`/orgs/${acme.id}/projects/${acmeProject.id}`)
      .set(alice.auth)
      .send({ orgId: beta.id });
    expect([200, 400]).toContain(response.status);
    const bobsView = await app.http.get(`/orgs/${beta.id}/projects`).set(bob.auth);
    expect(bobsView.body.items).toEqual([]);
  });

  it('does not show other tenants’ orgs in GET /orgs', async () => {
    const response = await app.http.get('/orgs').set(bob.auth);
    expect(response.body.items.map((item: { org: { id: string } }) => item.org.id)).toEqual([beta.id]);
  });

  it('does not let an invitation token for one org be used by someone else', async () => {
    const { token } = await invite(app, alice, acme.id, 'carol@acme.example', 'member');
    const response = await app.http.post('/invitations/accept').set(bob.auth).send({ token });
    expect([400, 403]).toContain(response.status);
    expect((await app.http.get(`/orgs/${acme.id}`).set(bob.auth)).status).toBe(404);
  });
});
