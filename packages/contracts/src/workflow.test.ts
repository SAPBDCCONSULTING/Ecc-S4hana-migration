import { describe, expect, it } from 'vitest';
import {
  bulkUpdateSchema,
  canTransition,
  FINDING_STATUSES,
  type FindingStatus,
  rescanOutcome,
  type RescanInput,
  TRANSITIONS,
  updateWorkflowSchema,
} from './workflow';

const base: RescanInput = {
  status: 'open',
  found: false,
  covered: true,
  objectPresent: true,
  setBeforeUpload: true,
};

describe('manual transitions', () => {
  it('never lets a person set verified', () => {
    for (const from of FINDING_STATUSES) expect(canTransition(from, 'verified')).toBe(false);
  });

  it('lets every closed status be reopened', () => {
    for (const from of ['fixed', 'retired', 'dismissed', 'verified'] as FindingStatus[]) {
      expect(canTransition(from, 'open')).toBe(true);
    }
  });

  it('has no self-transitions', () => {
    for (const from of FINDING_STATUSES) expect(canTransition(from, from)).toBe(false);
  });

  it('moves a dismissed finding only back to open', () => {
    expect(TRANSITIONS.dismissed).toEqual(['open']);
  });
});

describe('re-scan outcome', () => {
  it('concludes nothing when the new scan could not have found it', () => {
    for (const status of FINDING_STATUSES) {
      expect(rescanOutcome({ ...base, status, covered: false })).toBeNull();
      expect(rescanOutcome({ ...base, status, covered: false, found: true })).toBeNull();
    }
  });

  it('verifies open, in-progress and fixed findings that are gone', () => {
    for (const status of ['open', 'in_progress', 'fixed'] as FindingStatus[]) {
      expect(rescanOutcome({ ...base, status })).toEqual({ status: 'verified', reason: 'gone' });
    }
  });

  it('verifies a retired finding only when the object is gone', () => {
    expect(rescanOutcome({ ...base, status: 'retired', objectPresent: true })).toBeNull();
    expect(rescanOutcome({ ...base, status: 'retired', objectPresent: false })).toEqual({
      status: 'verified',
      reason: 'object_removed',
    });
  });

  it('reopens a verified finding that is found again', () => {
    expect(rescanOutcome({ ...base, status: 'verified', found: true })).toEqual({
      status: 'open',
      reason: 'found_again',
    });
  });

  it('reopens a fixed finding still found in a later export, but not in an older one', () => {
    expect(rescanOutcome({ ...base, status: 'fixed', found: true, setBeforeUpload: true })).toEqual({
      status: 'open',
      reason: 'still_found',
    });
    expect(rescanOutcome({ ...base, status: 'fixed', found: true, setBeforeUpload: false })).toBeNull();
  });

  it('never changes dismissed findings', () => {
    expect(rescanOutcome({ ...base, status: 'dismissed' })).toBeNull();
    expect(rescanOutcome({ ...base, status: 'dismissed', found: true })).toBeNull();
  });

  it('leaves open and in-progress findings that are still found alone', () => {
    expect(rescanOutcome({ ...base, status: 'open', found: true })).toBeNull();
    expect(rescanOutcome({ ...base, status: 'in_progress', found: true })).toBeNull();
  });
});

describe('input validation', () => {
  it('requires a reason to dismiss', () => {
    expect(updateWorkflowSchema.safeParse({ status: 'dismissed' }).success).toBe(false);
    expect(updateWorkflowSchema.safeParse({ status: 'dismissed', reason: 'ok' }).success).toBe(false);
    expect(updateWorkflowSchema.safeParse({ status: 'dismissed', reason: 'False positive' }).success).toBe(
      true,
    );
  });

  it('rejects an empty change and the system-only status', () => {
    expect(updateWorkflowSchema.safeParse({}).success).toBe(false);
    expect(updateWorkflowSchema.safeParse({ status: 'verified' }).success).toBe(false);
    expect(updateWorkflowSchema.safeParse({ assigneeId: null }).success).toBe(true);
  });

  it('caps bulk updates', () => {
    const ids = Array.from({ length: 501 }, () => crypto.randomUUID());
    expect(bulkUpdateSchema.safeParse({ findingIds: ids, status: 'fixed' }).success).toBe(false);
    expect(bulkUpdateSchema.safeParse({ findingIds: ids.slice(0, 500), status: 'fixed' }).success).toBe(true);
  });
});
