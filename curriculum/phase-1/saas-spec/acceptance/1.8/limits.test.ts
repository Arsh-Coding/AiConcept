// Acceptance tests for checkpoint 1.8 (SPEC.md, "Plan limits"). Don't change the assertions.
//
// The race tests fire requests at the same moment. A check-then-insert without locking usually
// lets more than one through; a correct implementation lets exactly one through every time.
import { describe, expect, it } from 'vitest';
import { addMember, createOrg, createProject, invite, problem, signUp } from '#tests/helpers/api.ts';
import { useTestApp } from '#tests/helpers/test-app.ts';

describe('1.8 seat limits', () => {
  const app = useTestApp();

  it('rejects joining a free org that already has 3 members', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    await addMember(app, owner, org.id, 'member');
    await addMember(app, owner, org.id, 'member');

    const fourth = await signUp(app);
    const { token } = await invite(app, owner, org.id, fourth.user.email, 'member');
    const response = await app.http.post('/invitations/accept').set(fourth.auth).send({ token });
    expect(response.status).toBe(409);
    expect(problem(response).type).toMatch(/seat-limit-reached$/);
  });

  it('lets invitations be created beyond the seat limit (they use no seats until accepted)', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    for (let i = 0; i < 5; i += 1) {
      const response = await app.http
        .post(`/orgs/${org.id}/invitations`)
        .set(owner.auth)
        .send({ email: `extra${i}@example.com`, role: 'member' });
      expect(response.status).toBe(201);
    }
  });

  it('lets exactly one of several simultaneous acceptances take the last seat', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    await addMember(app, owner, org.id, 'member'); // 2 of 3 seats used

    const candidates = await Promise.all(Array.from({ length: 6 }, () => signUp(app)));
    const tokens: string[] = [];
    for (const candidate of candidates)
      tokens.push((await invite(app, owner, org.id, candidate.user.email, 'member')).token);

    const responses = await Promise.all(
      candidates.map((candidate, i) =>
        app.http.post('/invitations/accept').set(candidate.auth).send({ token: tokens[i] }),
      ),
    );
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409, 409, 409, 409, 409]);

    const members = await app.http.get(`/orgs/${org.id}/members`).set(owner.auth);
    expect(members.body.items).toHaveLength(3);
  });
});

describe('1.8 project limits', () => {
  const app = useTestApp();

  it('rejects a fourth project on the free plan', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    for (let i = 1; i <= 3; i += 1) await createProject(app, owner, org.id, `Project ${i}`);

    const response = await app.http
      .post(`/orgs/${org.id}/projects`)
      .set(owner.auth)
      .send({ name: 'One too many' });
    expect(response.status).toBe(409);
    expect(problem(response).type).toMatch(/plan-limit-reached$/);
  });

  it('frees the slot when a project is deleted', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const projects: { id: string }[] = [];
    for (let i = 1; i <= 3; i += 1) projects.push(await createProject(app, owner, org.id, `Project ${i}`));
    await app.http
      .delete(`/orgs/${org.id}/projects/${projects[0]?.id ?? ''}`)
      .set(owner.auth)
      .expect(204);
    expect(
      (await app.http.post(`/orgs/${org.id}/projects`).set(owner.auth).send({ name: 'Replacement' })).status,
    ).toBe(201);
  });

  it('lets exactly one of several simultaneous creates take the last slot', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    await createProject(app, owner, org.id, 'One');
    await createProject(app, owner, org.id, 'Two');

    const responses = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        app.http
          .post(`/orgs/${org.id}/projects`)
          .set(owner.auth)
          .send({ name: `Racer ${i}` }),
      ),
    );
    expect(responses.map((response) => response.status).sort()).toEqual([
      201, 409, 409, 409, 409, 409, 409, 409,
    ]);

    const list = await app.http.get(`/orgs/${org.id}/projects`).set(owner.auth);
    expect(list.body.items).toHaveLength(3);
  });
});
