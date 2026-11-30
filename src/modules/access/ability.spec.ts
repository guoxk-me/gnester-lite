import { describe, expect, it } from 'vitest';
import { createAppAbility } from './ability.factory.js';

describe('CASL createAppAbility', () => {
  it('grants super admins manage:all across every subject and action', () => {
    const ability = createAppAbility({ isSuperAdmin: true, permissions: [] });
    expect(ability.can('manage', 'all')).toBe(true);
    expect(ability.can('read', 'Department')).toBe(true);
    expect(ability.can('delete', 'File')).toBe(true);
    expect(ability.can('create', 'Announcement')).toBe(true);
  });

  it('grants manage wildcard on a specific subject without leaking to other subjects', () => {
    const ability = createAppAbility({
      isSuperAdmin: false,
      permissions: [{ action: 'manage', subject: 'Department' }],
    });
    expect(ability.can('read', 'Department')).toBe(true);
    expect(ability.can('create', 'Department')).toBe(true);
    expect(ability.can('update', 'Department')).toBe(true);
    expect(ability.can('delete', 'Department')).toBe(true);
    expect(ability.can('manage', 'Department')).toBe(true);

    expect(ability.can('read', 'AuditLog')).toBe(false);
    expect(ability.can('manage', 'Dict')).toBe(false);
    expect(ability.can('read', 'User')).toBe(false);
  });

  it('ignores unknown actions or subjects safely', () => {
    const ability = createAppAbility({
      isSuperAdmin: false,
      permissions: [
        { action: 'destroy', subject: 'Department' },
        { action: 'read', subject: 'UnknownSubject' },
      ],
    });
    expect(ability.can('read', 'Department')).toBe(false);
    expect(ability.can('manage', 'all')).toBe(false);
  });
});
