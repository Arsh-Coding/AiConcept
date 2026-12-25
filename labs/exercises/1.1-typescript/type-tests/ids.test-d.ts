// Type tests: checked by `tsc` (npm run lab 1.1), never executed.
import { parseOrgId, type OrgId, type UserId } from '#impl/1.1-typescript/ids.ts';

declare function removeMember(orgId: OrgId, userId: UserId): void;
declare function logString(value: string): void;
declare const orgId: OrgId;
declare const userId: UserId;

export function brandedIdTypeTests(): void {
  removeMember(orgId, userId);

  // @ts-expect-error swapped arguments must not compile.
  removeMember(userId, orgId);

  // @ts-expect-error a plain string is not an OrgId; parse it first.
  removeMember('0190f5a2-7c3e-7b1a-9f4d-2c8e6a1b3d5f', userId);

  // A branded ID is still a string, so it works anywhere a string does.
  logString(orgId);
  logString(`org:${orgId}`);

  const parsed = parseOrgId('0190f5a2-7c3e-7b1a-9f4d-2c8e6a1b3d5f');
  if (parsed.ok) removeMember(parsed.value, userId);
}
