// Acceptance tests for checkpoint 1.7 (SPEC.md, "Projects"). Don't change the assertions.
import { describe, expect, it } from 'vitest';
import { addMember, createOrg, createProject, signUp } from '#tests/helpers/api.ts';
import { useTestApp } from '#tests/helpers/test-app.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe('1.7 projects', () => {
  const app = useTestApp();

  it('lets a member create a project and returns the full object', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const member = await addMember(app, owner, org.id, 'member');

    const response = await app.http
      .post(`/orgs/${org.id}/projects`)
      .set(member.auth)
      .send({ name: '  Website relaunch ', description: 'Q3' });
    expect(response.status).toBe(201);
    const now = app.clock.now().toISOString();
    expect(response.body).toEqual({
      project: {
        id: expect.stringMatching(UUID),
        orgId: org.id,
        name: 'Website relaunch',
        description: 'Q3',
        createdBy: member.user.id,
        createdAt: now,
        updatedAt: now,
      },
    });
  });

  it('defaults the description to null and validates the name', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const created = await app.http
      .post(`/orgs/${org.id}/projects`)
      .set(owner.auth)
      .send({ name: 'No description' });
    expect(created.body.project.description).toBeNull();

    expect(
      (await app.http.post(`/orgs/${org.id}/projects`).set(owner.auth).send({ name: '  ' })).status,
    ).toBe(400);
    expect(
      (
        await app.http
          .post(`/orgs/${org.id}/projects`)
          .set(owner.auth)
          .send({ name: 'n'.repeat(101) })
      ).status,
    ).toBe(400);
    expect(
      (
        await app.http
          .post(`/orgs/${org.id}/projects`)
          .set(owner.auth)
          .send({ name: 'ok', description: 'd'.repeat(1_001) })
      ).status,
    ).toBe(400);
  });

  it('lists projects newest first', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const first = await createProject(app, owner, org.id, 'First');
    app.clock.advance(1_000);
    const second = await createProject(app, owner, org.id, 'Second');

    const response = await app.http.get(`/orgs/${org.id}/projects`).set(owner.auth);
    expect(response.status).toBe(200);
    expect(response.body.items.map((project: { id: string }) => project.id)).toEqual([second.id, first.id]);
    expect(response.body.nextCursor).toBeNull();
  });

  it('updates a project and ignores fields that are not editable', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const other = await createOrg(app, owner);
    const project = await createProject(app, owner, org.id, 'Before');
    app.clock.advance(5_000);

    const response = await app.http.patch(`/orgs/${org.id}/projects/${project.id}`).set(owner.auth).send({
      name: 'After',
      orgId: other.id,
      createdBy: '00000000-0000-4000-8000-000000000000',
      createdAt: '1999-01-01T00:00:00.000Z',
    });
    expect(response.status).toBe(200);
    expect(response.body.project).toMatchObject({
      id: project.id,
      name: 'After',
      orgId: org.id,
      createdBy: owner.user.id,
      createdAt: project.createdAt,
      updatedAt: app.clock.now().toISOString(),
    });
  });

  it('lets owners and admins delete projects, but not members', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const admin = await addMember(app, owner, org.id, 'admin');
    const member = await addMember(app, owner, org.id, 'member');
    const project = await createProject(app, member, org.id);

    expect((await app.http.delete(`/orgs/${org.id}/projects/${project.id}`).set(member.auth)).status).toBe(
      403,
    );
    expect((await app.http.delete(`/orgs/${org.id}/projects/${project.id}`).set(admin.auth)).status).toBe(
      204,
    );
    expect((await app.http.get(`/orgs/${org.id}/projects/${project.id}`).set(owner.auth)).status).toBe(404);
  });
});
