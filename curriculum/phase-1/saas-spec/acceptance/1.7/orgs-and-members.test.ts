// Acceptance tests for checkpoint 1.7 (SPEC.md, "Organizations" and "Members"). Don't change the assertions.
import { describe, expect, it } from 'vitest';
import { addMember, createOrg, problem, signUp } from '#tests/helpers/api.ts';
import { useTestApp } from '#tests/helpers/test-app.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe('1.7 organizations', () => {
  const app = useTestApp();

  it('creates an org on the free plan with the creator as owner', async () => {
    const owner = await signUp(app);
    const response = await app.http
      .post('/orgs')
      .set(owner.auth)
      .send({ name: '  Acme Corp ', slug: 'acme-corp' });
    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      org: {
        id: expect.stringMatching(UUID),
        name: 'Acme Corp',
        slug: 'acme-corp',
        plan: 'free',
        createdAt: app.clock.now().toISOString(),
      },
    });

    const fetched = await app.http.get(`/orgs/${response.body.org.id}`).set(owner.auth);
    expect(fetched.status).toBe(200);
    expect(fetched.body).toEqual({ org: response.body.org, role: 'owner' });
  });

  it('requires authentication', async () => {
    expect((await app.http.post('/orgs').send({ name: 'Nope', slug: 'nope-org' })).status).toBe(401);
    expect((await app.http.get('/orgs')).status).toBe(401);
  });

  it('rejects a slug that is already taken', async () => {
    const first = await signUp(app);
    const second = await signUp(app);
    await createOrg(app, first, { slug: 'taken-slug' });
    const response = await app.http
      .post('/orgs')
      .set(second.auth)
      .send({ name: 'Copycat', slug: 'taken-slug' });
    expect(response.status).toBe(409);
    expect(problem(response).type).toMatch(/slug-taken$/);
  });

  it.each([
    'ab',
    'Upper-Case',
    'trailing-',
    '-leading',
    'double--hyphen',
    'with space',
    'x'.repeat(41),
    'under_score',
  ])('rejects the slug %j', async (slug) => {
    const owner = await signUp(app);
    const response = await app.http.post('/orgs').set(owner.auth).send({ name: 'Valid', slug });
    expect(response.status).toBe(400);
    expect(problem(response).errors?.map((error) => error.field)).toContain('slug');
  });

  it('lists only the orgs the caller belongs to, sorted by name, with their role', async () => {
    const alice = await signUp(app);
    const bob = await signUp(app);
    const zeta = await createOrg(app, alice, { name: 'Zeta' });
    const alpha = await createOrg(app, alice, { name: 'Alpha' });
    const bobs = await createOrg(app, bob, { name: 'Bob Org' });
    await addMember(app, bob, bobs.id, 'member');

    const response = await app.http.get('/orgs').set(alice.auth);
    expect(response.status).toBe(200);
    expect(
      response.body.items.map((item: { org: { id: string }; role: string }) => [item.org.id, item.role]),
    ).toEqual([
      [alpha.id, 'owner'],
      [zeta.id, 'owner'],
    ]);
  });

  it('lets owners and admins rename the org, but not members', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const admin = await addMember(app, owner, org.id, 'admin');
    const member = await addMember(app, owner, org.id, 'member');

    const byAdmin = await app.http.patch(`/orgs/${org.id}`).set(admin.auth).send({ name: 'Renamed' });
    expect(byAdmin.status).toBe(200);
    expect(byAdmin.body.org.name).toBe('Renamed');

    const byMember = await app.http.patch(`/orgs/${org.id}`).set(member.auth).send({ name: 'Hijacked' });
    expect(byMember.status).toBe(403);
    expect(problem(byMember).type).toMatch(/forbidden$/);
  });

  it('ignores attempts to change the plan or slug through PATCH', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const response = await app.http
      .patch(`/orgs/${org.id}`)
      .set(owner.auth)
      .send({ name: 'Same Org', plan: 'enterprise', slug: 'new-slug' });
    expect(response.status).toBe(200);
    expect(response.body.org).toMatchObject({ plan: 'free', slug: org.slug });
  });

  it('lets only the owner delete the org', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const admin = await addMember(app, owner, org.id, 'admin');

    expect((await app.http.delete(`/orgs/${org.id}`).set(admin.auth)).status).toBe(403);
    expect((await app.http.delete(`/orgs/${org.id}`).set(owner.auth)).status).toBe(204);
    expect((await app.http.get(`/orgs/${org.id}`).set(owner.auth)).status).toBe(404);
  });

  it('answers 404 for an org that does not exist or is not a UUID', async () => {
    const user = await signUp(app);
    expect((await app.http.get('/orgs/0190f5a2-7c3e-7b1a-9f4d-2c8e6a1b3d5f').set(user.auth)).status).toBe(
      404,
    );
    expect((await app.http.get('/orgs/not-a-uuid').set(user.auth)).status).toBe(404);
  });
});

describe('1.7 members', () => {
  const app = useTestApp();

  it('lists members with their user, role and join time', async () => {
    const owner = await signUp(app, { name: 'Owner' });
    const org = await createOrg(app, owner);
    app.clock.advance(1_000);
    const member = await addMember(app, owner, org.id, 'member');

    const response = await app.http.get(`/orgs/${org.id}/members`).set(member.auth);
    expect(response.status).toBe(200);
    expect(response.body.items).toEqual([
      {
        user: { id: owner.user.id, email: owner.user.email, name: 'Owner' },
        role: 'owner',
        joinedAt: expect.any(String),
      },
      {
        user: { id: member.user.id, email: member.user.email, name: member.user.name },
        role: 'member',
        joinedAt: expect.any(String),
      },
    ]);
  });

  it('lets only owners change roles', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const admin = await addMember(app, owner, org.id, 'admin');
    const member = await addMember(app, owner, org.id, 'member');

    const byAdmin = await app.http
      .patch(`/orgs/${org.id}/members/${member.user.id}`)
      .set(admin.auth)
      .send({ role: 'admin' });
    expect(byAdmin.status).toBe(403);

    const byOwner = await app.http
      .patch(`/orgs/${org.id}/members/${member.user.id}`)
      .set(owner.auth)
      .send({ role: 'admin' });
    expect(byOwner.status).toBe(200);
    expect(byOwner.body.member).toMatchObject({ user: { id: member.user.id }, role: 'admin' });
  });

  it('rejects an unknown role', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const member = await addMember(app, owner, org.id, 'member');
    const response = await app.http
      .patch(`/orgs/${org.id}/members/${member.user.id}`)
      .set(owner.auth)
      .send({ role: 'superuser' });
    expect(response.status).toBe(400);
  });

  it('never leaves an org without an owner', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);

    const demote = await app.http
      .patch(`/orgs/${org.id}/members/${owner.user.id}`)
      .set(owner.auth)
      .send({ role: 'admin' });
    expect(demote.status).toBe(409);
    expect(problem(demote).type).toMatch(/last-owner$/);

    const leave = await app.http.delete(`/orgs/${org.id}/members/${owner.user.id}`).set(owner.auth);
    expect(leave.status).toBe(409);

    const coOwner = await addMember(app, owner, org.id, 'owner');
    expect(
      (
        await app.http
          .patch(`/orgs/${org.id}/members/${owner.user.id}`)
          .set(coOwner.auth)
          .send({ role: 'admin' })
      ).status,
    ).toBe(200);
  });

  it('lets admins remove members but not other admins or owners', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const admin = await addMember(app, owner, org.id, 'admin');
    const otherAdmin = await addMember(app, owner, org.id, 'admin');
    const member = await addMember(app, owner, org.id, 'member');

    expect(
      (await app.http.delete(`/orgs/${org.id}/members/${otherAdmin.user.id}`).set(admin.auth)).status,
    ).toBe(403);
    expect((await app.http.delete(`/orgs/${org.id}/members/${owner.user.id}`).set(admin.auth)).status).toBe(
      403,
    );
    expect((await app.http.delete(`/orgs/${org.id}/members/${member.user.id}`).set(admin.auth)).status).toBe(
      204,
    );
  });

  it('stops members from removing anyone else', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const member = await addMember(app, owner, org.id, 'member');
    const other = await addMember(app, owner, org.id, 'member');
    expect((await app.http.delete(`/orgs/${org.id}/members/${other.user.id}`).set(member.auth)).status).toBe(
      403,
    );
  });

  it('lets any member leave', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const member = await addMember(app, owner, org.id, 'member');
    expect((await app.http.delete(`/orgs/${org.id}/members/${member.user.id}`).set(member.auth)).status).toBe(
      204,
    );
  });

  it('cuts off a removed member immediately', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const member = await addMember(app, owner, org.id, 'member');
    expect((await app.http.get(`/orgs/${org.id}`).set(member.auth)).status).toBe(200);

    await app.http.delete(`/orgs/${org.id}/members/${member.user.id}`).set(owner.auth).expect(204);
    expect((await app.http.get(`/orgs/${org.id}`).set(member.auth)).status).toBe(404);
    expect((await app.http.get(`/orgs/${org.id}/members`).set(member.auth)).status).toBe(404);
  });
});
