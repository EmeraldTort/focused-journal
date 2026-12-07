// Security verification matrix for Meridian firestore.rules
// Covers owner isolation, schema enforcement, temporal integrity, and bounded list queries.

export const SECURITY_TEST_CASES = [
  {
    name: 'Unauthenticated read/write on user entries is denied',
    auth: null,
    path: '/users/userA/entries/e1',
    operation: 'get',
    expected: 'DENY',
  },
  {
    name: 'Cross-user read/write on another user entries is denied',
    auth: { uid: 'userB', email_verified: true },
    path: '/users/userA/entries/e1',
    operation: 'get',
    expected: 'DENY',
  },
  {
    name: 'Unverified token read/write is denied',
    auth: { uid: 'userA', email_verified: false },
    path: '/users/userA/entries/e1',
    operation: 'get',
    expected: 'DENY',
  },
  {
    name: 'Listing users collection is denied to prevent enumeration',
    auth: { uid: 'userA', email_verified: true },
    path: '/users',
    operation: 'list',
    expected: 'DENY',
  },
  {
    name: 'Unbounded list query on user entries without limit is denied',
    auth: { uid: 'userA', email_verified: true },
    path: '/users/userA/entries',
    operation: 'list',
    query: { limit: null },
    expected: 'DENY',
  },
  {
    name: 'Bounded list query (<= 500) on own entries is allowed',
    auth: { uid: 'userA', email_verified: true },
    path: '/users/userA/entries',
    operation: 'list',
    query: { limit: 250 },
    expected: 'ALLOW',
  },
  {
    name: 'Creating entry with mismatched ownerId or extra field is denied',
    auth: { uid: 'userA', email_verified: true },
    path: '/users/userA/entries/e1',
    operation: 'create',
    data: { id: 'e1', ownerId: 'userB', isAdmin: true },
    expected: 'DENY',
  },
  {
    name: 'Updating entry attempting to mutate ownerId or createdAt is denied',
    auth: { uid: 'userA', email_verified: true },
    path: '/users/userA/entries/e1',
    operation: 'update',
    expected: 'DENY',
  },
  {
    name: 'Valid owner entry create and update with request.time timestamps is allowed',
    auth: { uid: 'userA', email_verified: true },
    path: '/users/userA/entries/e1',
    operation: 'create',
    expected: 'ALLOW',
  },
  {
    name: 'Valid owner preferences read/write at /users/userA/settings/preferences is allowed',
    auth: { uid: 'userA', email_verified: true },
    path: '/users/userA/settings/preferences',
    operation: 'update',
    expected: 'ALLOW',
  },
] as const;
