# Meridian Firestore Security Specification

## Overview
Meridian is a private personal journalling application. When users sign in with Google, their journal entries and editor preferences sync to their private Firestore namespace (`users/{userId}`). Everything inside Firestore is strictly private to the authenticated owner.

## Collections & Ownership

1. `users/{userId}`
   - **Access**: Authenticated owner only (`request.auth.uid == userId && request.auth.token.email_verified == true`).
   - **Operations**: `get`, `create`, `update`, `delete` allowed for owner. `list` strictly denied (`false`) to prevent account enumeration.
   - **Immutability**: `uid` and `createdAt` cannot change on update.

2. `users/{userId}/entries/{entryId}`
   - **Access**: Authenticated owner only (`request.auth.uid == userId && request.auth.token.email_verified == true`).
   - **Operations**: `get`, `list` (bounded to `request.query.limit <= 500`), `create`, `update`, `delete` allowed for owner.
   - **Validation**:
     - `id == entryId`, `ownerId == userId`
     - `kind in ['daily', 'independent']`
     - `dateKey` is `null` or `YYYY-MM-DD`
     - `title <= 300` chars, `content <= 400000` chars, `tags.size() <= 20`
     - `wordCount >= 0`, `characterCount >= 0`, `syncVersion >= 1`
     - `deleted` is boolean
     - `createdAt == request.time` on create; `updatedAt == request.time` on create and update
     - `ownerId`, `id`, and `createdAt` immutable on update

3. `users/{userId}/settings/{settingId}`
   - **Access**: Authenticated owner only; `settingId == 'preferences'`.
   - **Operations**: `get`, `create`, `update`, `delete` allowed for owner. `list` denied.
   - **Validation**: Strict `keys().hasAll`/`hasOnly` on root and `settings` map, valid theme enum, clamped numeric ranges, `createdAt == request.time` on create, `updatedAt == request.time` on create and update, immutable `ownerId` and `createdAt`.

## Default Fallback
All other document paths deny all reads and writes (`allow read, write: if false`).
