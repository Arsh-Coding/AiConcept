// Acceptance tests for checkpoint 1.7 (SPEC.md, "Invitations"). Don't change the assertions.
import { describe, expect, it } from 'vitest';
import {
  acceptInvitation,
  addMember,
  createOrg,
  invite,
  latestEmailTo,
  problem,
  signUp,
  uniqueEmail,
} from '#tests/helpers/api.ts';
import { TEST_APP_URL } from '#tests/helpers/env.ts';
import { columnsContaining } from '#tests/helpers/inspect.ts';
import { DAY, MINUTE } from '#tests/helpers/fakes.ts';
import { useTestApp } from '#tests/helpers/test-app.ts';

describe('1.7 invitations', () => {
  const app = useTestApp();

  it('invites by email and lets the invitee join with that role', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner, { name: 'Initech' });
    const invitee = await signUp(app);

    const { invitation, token } = await invite(app, owner, org.id, invitee.user.email, 'admin');
    expect(invitation).toMatchObject({ email: invitee.user.email, role: 'admin' });
    expect(new Date(invitation.expiresAt).getTime() - app.clock.now().getTime()).toBe(7 * DAY);

    const email = await latestEmailTo(app, invitee.user.email);
    expect(email.text).toContain(`${TEST_APP_URL}/invitations/accept?token=`);
    expect(token.length).toBeGreaterThanOrEqual(43);

    const accepted = await app.http.post('/invitations/accept').set(invitee.auth).send({ token });
    expect(accepted.status).toBe(200);
    expect(accepted.body).toMatchObject({ org: { id: org.id, name: 'Initech' }, role: 'admin' });

    const me = await app.http.get(`/orgs/${org.id}`).set(invitee.auth);
    expect(me.body.role).toBe('admin');
  });

  it('lists and revokes pending invitations', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const email = uniqueEmail('pending');
    const { invitation, token } = await invite(app, owner, org.id, email, 'member');

    const listed = await app.http.get(`/orgs/${org.id}/invitations`).set(owner.auth);
    expect(listed.status).toBe(200);
    expect(listed.body.items.map((item: { id: string }) => item.id)).toEqual([invitation.id]);

    expect(
      (await app.http.delete(`/orgs/${org.id}/invitations/${invitation.id}`).set(owner.auth)).status,
    ).toBe(204);
    const invitee = await signUp(app, { email });
    const revoked = await app.http.post('/invitations/accept').set(invitee.auth).send({ token });
    expect(revoked.status).toBe(400);
    expect(problem(revoked).type).toMatch(/invalid-invitation$/);
  });

  it('lets admins invite members and admins, but only owners invite owners', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const admin = await addMember(app, owner, org.id, 'admin');

    const asAdmin = (role: string) =>
      app.http.post(`/orgs/${org.id}/invitations`).set(admin.auth).send({ email: uniqueEmail(), role });
    expect((await asAdmin('member')).status).toBe(201);
    expect((await asAdmin('admin')).status).toBe(201);
    expect((await asAdmin('owner')).status).toBe(403);

    const byOwner = await app.http
      .post(`/orgs/${org.id}/invitations`)
      .set(owner.auth)
      .send({ email: uniqueEmail(), role: 'owner' });
    expect(byOwner.status).toBe(201);
  });

  it('does not let members invite or see invitations', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const member = await addMember(app, owner, org.id, 'member');
    expect(
      (
        await app.http
          .post(`/orgs/${org.id}/invitations`)
          .set(member.auth)
          .send({ email: uniqueEmail(), role: 'member' })
      ).status,
    ).toBe(403);
    expect((await app.http.get(`/orgs/${org.id}/invitations`).set(member.auth)).status).toBe(403);
  });

  it('rejects inviting someone who is already a member', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const member = await addMember(app, owner, org.id, 'member');
    const response = await app.http
      .post(`/orgs/${org.id}/invitations`)
      .set(owner.auth)
      .send({ email: member.user.email.toUpperCase(), role: 'admin' });
    expect(response.status).toBe(409);
    expect(problem(response).type).toMatch(/already-member$/);
  });

  it('requires the accepting user to own the invited email', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const { token } = await invite(app, owner, org.id, uniqueEmail('intended'), 'member');
    const someoneElse = await signUp(app);

    const response = await app.http.post('/invitations/accept').set(someoneElse.auth).send({ token });
    expect(response.status).toBe(403);
    expect(problem(response).type).toMatch(/invitation-email-mismatch$/);
  });

  it('requires a logged-in user to accept', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const { token } = await invite(app, owner, org.id, uniqueEmail(), 'member');
    expect((await app.http.post('/invitations/accept').send({ token })).status).toBe(401);
  });

  it('accepts each invitation only once', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const invitee = await signUp(app);
    const { token } = await invite(app, owner, org.id, invitee.user.email, 'member');
    await acceptInvitation(app, invitee, token);

    const again = await app.http.post('/invitations/accept').set(invitee.auth).send({ token });
    expect(again.status).toBe(400);
  });

  it('expires invitations after 7 days', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const invitee = await signUp(app);
    const { token } = await invite(app, owner, org.id, invitee.user.email, 'member');

    app.clock.advance(7 * DAY + MINUTE);
    const fresh = await app.http
      .post('/auth/login')
      .send({ email: invitee.user.email, password: invitee.user.password });
    const response = await app.http
      .post('/invitations/accept')
      .set('Authorization', `Bearer ${fresh.body.accessToken}`)
      .send({ token });
    expect(response.status).toBe(400);
    expect(problem(response).type).toMatch(/invalid-invitation$/);
  });

  it('replaces a pending invitation when the same email is invited again', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const invitee = await signUp(app);
    const first = await invite(app, owner, org.id, invitee.user.email, 'member');
    const second = await invite(app, owner, org.id, invitee.user.email, 'admin');

    expect(
      (await app.http.post('/invitations/accept').set(invitee.auth).send({ token: first.token })).status,
    ).toBe(400);
    const accepted = await app.http
      .post('/invitations/accept')
      .set(invitee.auth)
      .send({ token: second.token });
    expect(accepted.status).toBe(200);
    expect(accepted.body.role).toBe('admin');
  });

  it('rejects a token it never issued', async () => {
    const user = await signUp(app);
    const response = await app.http
      .post('/invitations/accept')
      .set(user.auth)
      .send({ token: 'aW52ZW50ZWQtaW52aXRhdGlvbi10b2tlbi1ub3QtcmVhbA' });
    expect(response.status).toBe(400);
  });

  it('stores invitation tokens only as hashes', async () => {
    const owner = await signUp(app);
    const org = await createOrg(app, owner);
    const { token } = await invite(app, owner, org.id, uniqueEmail(), 'member');
    expect(await columnsContaining(app.sql, token)).toEqual([]);
  });
});
