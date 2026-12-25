// Acceptance tests for checkpoint 1.8 (SPEC.md, "Audit log" and "Pagination"). Don't change the assertions.
import { describe, expect, it } from 'vitest';
import {
  addMember,
  createOrg,
  createProject,
  fetchAllPages,
  invite,
  problem,
  signUp,
} from '#tests/helpers/api.ts';
import { useTestApp } from '#tests/helpers/test-app.ts';

interface AuditEvent {
  id: string;
  action: string;
  actorId: string;
  targetType: string;
  targetId: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

const SECOND = 1_000;

describe('1.8 audit log', () => {
  const app = useTestApp();

  it('records each change with its actor, target and metadata, newest first', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    app.clock.advance(SECOND);
    const project = await createProject(app, owner, org.id, 'Audited');
    app.clock.advance(SECOND);
    await app.http
      .patch(`/orgs/${org.id}/projects/${project.id}`)
      .set(owner.auth)
      .send({ name: 'Renamed' })
      .expect(200);
    const member = await signUp(app);
    app.clock.advance(SECOND);
    const { token } = await invite(app, owner, org.id, member.user.email, 'member');
    app.clock.advance(SECOND);
    await app.http.post('/invitations/accept').set(member.auth).send({ token }).expect(200);
    app.clock.advance(SECOND);
    await app.http
      .patch(`/orgs/${org.id}/members/${member.user.id}`)
      .set(owner.auth)
      .send({ role: 'admin' })
      .expect(200);

    const response = await app.http.get(`/orgs/${org.id}/audit-events`).set(owner.auth);
    expect(response.status).toBe(200);
    const events = response.body.items as AuditEvent[];
    expect(events.map((event) => event.action)).toEqual([
      'member.role_changed',
      'member.joined',
      'member.invited',
      'project.updated',
      'project.created',
      'org.created',
    ]);
    expect(events[0]).toMatchObject({
      actorId: owner.user.id,
      targetType: 'user',
      targetId: member.user.id,
      metadata: { from: 'member', to: 'admin' },
    });
    expect(events[1]).toMatchObject({
      actorId: member.user.id,
      targetType: 'user',
      targetId: member.user.id,
      metadata: { role: 'member' },
    });
    expect(events[2]).toMatchObject({
      targetType: 'invitation',
      metadata: { email: member.user.email, role: 'member' },
    });
    expect(events[4]).toMatchObject({ targetType: 'project', targetId: project.id });
    expect(events[5]).toMatchObject({
      actorId: owner.user.id,
      targetType: 'org',
      targetId: org.id,
      createdAt: expect.any(String),
    });
  });

  it('is visible to owners and admins but not to members', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const admin = await addMember(app, owner, org.id, 'admin');
    const member = await addMember(app, owner, org.id, 'member');
    expect((await app.http.get(`/orgs/${org.id}/audit-events`).set(admin.auth)).status).toBe(200);
    expect((await app.http.get(`/orgs/${org.id}/audit-events`).set(member.auth)).status).toBe(403);
  });

  it('writes the event in the same transaction as the change (a rejected change leaves no event)', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    for (let i = 1; i <= 3; i += 1) await createProject(app, owner, org.id, `P${i}`);
    await app.http
      .post(`/orgs/${org.id}/projects`)
      .set(owner.auth)
      .send({ name: 'Rejected by the plan limit' })
      .expect(409);

    const { items } = await fetchAllPages<AuditEvent>(app, owner, `/orgs/${org.id}/audit-events`, 100);
    expect(items.filter((event) => event.action === 'project.created')).toHaveLength(3);
  });
});

describe('1.8 keyset pagination', () => {
  const app = useTestApp();

  /** One org.created, one project.created and `count` project.updated events, `advance` ms apart. */
  async function orgWithUpdates(count: number, advance: number) {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    app.clock.advance(advance);
    const project = await createProject(app, owner, org.id, 'Busy project');
    for (let i = 0; i < count; i += 1) {
      app.clock.advance(advance);
      await app.http
        .patch(`/orgs/${org.id}/projects/${project.id}`)
        .set(owner.auth)
        .send({ name: `Rev ${i}` })
        .expect(200);
    }
    return { owner, org, project };
  }

  it('pages through every event exactly once, newest first', async () => {
    const { owner, org } = await orgWithUpdates(30, SECOND);
    const { items, pages } = await fetchAllPages<AuditEvent>(app, owner, `/orgs/${org.id}/audit-events`, 7);

    expect(items).toHaveLength(32); // org.created + project.created + 30 updates
    expect(pages).toBe(5);
    expect(new Set(items.map((event) => event.id)).size).toBe(32);
    const times = items.map((event) => Date.parse(event.createdAt));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    expect(items.at(-1)?.action).toBe('org.created');
  });

  it('has no duplicates or gaps when many events share the same timestamp', async () => {
    const { owner, org } = await orgWithUpdates(25, 0); // the clock doesn't move: all ties
    const { items } = await fetchAllPages<AuditEvent>(app, owner, `/orgs/${org.id}/audit-events`, 4);
    expect(items).toHaveLength(27);
    expect(new Set(items.map((event) => event.id)).size).toBe(27);
  });

  it('does not repeat or skip older events when new ones arrive while paging', async () => {
    const { owner, org, project } = await orgWithUpdates(12, SECOND);
    const path = `/orgs/${org.id}/audit-events`;

    const first = await app.http.get(path).query({ limit: 5 }).set(owner.auth);
    const seen: AuditEvent[] = [...(first.body.items as AuditEvent[])];

    for (let i = 0; i < 3; i += 1) {
      app.clock.advance(SECOND);
      await app.http
        .patch(`/orgs/${org.id}/projects/${project.id}`)
        .set(owner.auth)
        .send({ name: `Late ${i}` })
        .expect(200);
    }

    let cursor: string | null = first.body.nextCursor as string | null;
    while (cursor !== null) {
      const page = await app.http.get(path).query({ limit: 5, cursor }).set(owner.auth);
      seen.push(...(page.body.items as AuditEvent[]));
      cursor = page.body.nextCursor as string | null;
    }
    expect(seen).toHaveLength(14); // the 14 events that existed when paging started
    expect(new Set(seen.map((event) => event.id)).size).toBe(14);
  });

  it('defaults to 20 items per page', async () => {
    const { owner, org } = await orgWithUpdates(25, SECOND);
    const response = await app.http.get(`/orgs/${org.id}/audit-events`).set(owner.auth);
    expect(response.body.items).toHaveLength(20);
    expect(response.body.nextCursor).toEqual(expect.any(String));
  });

  it.each(['0', '101', 'abc', '-5'])('rejects limit=%s', async (limit) => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const response = await app.http.get(`/orgs/${org.id}/audit-events`).query({ limit }).set(owner.auth);
    expect(response.status).toBe(400);
    expect(problem(response).type).toMatch(/validation-error$/);
  });

  it('rejects a cursor it did not produce', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const response = await app.http
      .get(`/orgs/${org.id}/audit-events`)
      .query({ cursor: 'not-a-real-cursor' })
      .set(owner.auth);
    expect(response.status).toBe(400);
    expect(problem(response).type).toMatch(/invalid-cursor$/);
  });

  it('paginates projects the same way', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const created: { id: string }[] = [];
    for (let i = 1; i <= 3; i += 1) {
      app.clock.advance(SECOND);
      created.push(await createProject(app, owner, org.id, `P${i}`));
    }
    const { items, pages } = await fetchAllPages<{ id: string }>(app, owner, `/orgs/${org.id}/projects`, 2);
    expect(pages).toBe(2);
    expect(items.map((project) => project.id)).toEqual(created.map((project) => project.id).reverse());
  });

  it('does not reveal another org’s events through a cursor', async () => {
    const alice = await signUp(app);
    const bob = await signUp(app);
    const acme = await createOrg(app, alice);
    const beta = await createOrg(app, bob);
    await invite(app, alice, acme.id, 'someone@acme.example', 'member');
    const page = await app.http.get(`/orgs/${acme.id}/audit-events`).query({ limit: 1 }).set(alice.auth);
    const response = await app.http
      .get(`/orgs/${beta.id}/audit-events`)
      .query({ limit: 50, cursor: page.body.nextCursor })
      .set(bob.auth);
    // Either a 400 for a foreign cursor, or only Beta's own events.
    const targets = ((response.body.items ?? []) as AuditEvent[]).map((event) => event.targetId);
    expect(targets).not.toContain(acme.id);
  });
});
