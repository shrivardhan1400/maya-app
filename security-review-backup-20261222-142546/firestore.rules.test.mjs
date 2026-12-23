/* ============================================================================
 * AR/VR MAYA CLUB — FIRESTORE SECURITY RULES TEST SUITE (EMULATOR)
 * Covers all 11 required authorization cases + atomic studentIdClaims flow.
 *
 * Run (requires Firebase CLI + Java + dev package @firebase/rules-unit-testing):
 *   1. npm install --no-save @firebase/rules-unit-testing
 *      (or install inside tests/ so root remains zero-dependency)
 *   2. firebase emulators:exec --only firestore "node tests/firestore.rules.test.mjs"
 * ============================================================================ */

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails
} from '@firebase/rules-unit-testing';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  serverTimestamp,
  runTransaction
} from 'firebase/firestore';

const PROJECT_ID = 'arvr-maya-club';
const RULES = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');

const testEnv = await initializeTestEnvironment({
  projectId: PROJECT_ID,
  firestore: { rules: RULES }
});

async function seedData() {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();

    await setDoc(doc(db, 'admins', 'admin-active'), {
      active: true,
      role: 'admin',
      createdAt: serverTimestamp()
    });

    await setDoc(doc(db, 'admins', 'admin-disabled'), {
      active: false,
      role: 'admin',
      createdAt: serverTimestamp()
    });

    await setDoc(doc(db, 'events', 'pub-event'), {
      title: 'Public Workshop',
      category: 'WORKSHOP',
      description: 'Open event',
      dateLabel: 'TBD',
      venue: 'Lab 1',
      memberOnly: false,
      registrationOpen: true,
      published: true,
      createdBy: 'admin-active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    await setDoc(doc(db, 'events', 'draft-event'), {
      title: 'Draft Event',
      category: 'MEETUP',
      description: 'Unpublished',
      dateLabel: 'TBD',
      venue: 'Lab 1',
      memberOnly: false,
      registrationOpen: false,
      published: false,
      createdBy: 'admin-active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    await setDoc(doc(db, 'resources', 'res-1'), {
      title: 'Unity OpenXR Starter Guide',
      category: 'Tutorial',
      description: 'Member notes',
      url: 'https://docs.unity3d.com/',
      published: true,
      createdBy: 'admin-active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    await setDoc(doc(db, 'studentIdClaims', '24CS001'), {
      normalizedStudentId: '24CS001',
      rawStudentId: '24CS001',
      uid: 'student-pending',
      verified: false,
      status: 'active',
      claimedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    await setDoc(doc(db, 'membershipApplications', 'student-pending'), {
      uid: 'student-pending',
      fullName: 'Pending Student',
      email: 'pending@university.edu',
      studentId: '24CS001',
      normalizedStudentId: '24CS001',
      department: 'CSE',
      academicYear: '2nd Year',
      primaryInterest: 'Virtual Reality & Unity',
      eventContext: null,
      status: 'pending',
      studentIdVerified: false,
      submissionCount: 1,
      createdAt: serverTimestamp(),
      submittedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    await setDoc(doc(db, 'membershipApplications', 'student-approved'), {
      uid: 'student-approved',
      fullName: 'Approved Member',
      email: 'approved@university.edu',
      studentId: '24CS002',
      normalizedStudentId: '24CS002',
      department: 'ECE',
      academicYear: '3rd Year',
      primaryInterest: 'AR / MR Development',
      eventContext: null,
      status: 'approved',
      studentIdVerified: true,
      submissionCount: 1,
      createdAt: serverTimestamp(),
      submittedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  });
}

let passed = 0;
async function testCase(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS [${passed}]: ${name}`);
}

try {
  await testEnv.clearFirestore();
  await seedData();

  const visitorDb = testEnv.unauthenticatedContext().firestore();
  const pendingDb = testEnv
    .authenticatedContext('student-pending', { email: 'pending@university.edu', email_verified: true })
    .firestore();
  const otherDb = testEnv
    .authenticatedContext('student-other', { email: 'other@university.edu', email_verified: true })
    .firestore();
  const approvedDb = testEnv
    .authenticatedContext('student-approved', { email: 'approved@university.edu', email_verified: true })
    .firestore();
  const activeAdminDb = testEnv
    .authenticatedContext('admin-active', { email: 'admin@university.edu', email_verified: true })
    .firestore();
  const disabledAdminDb = testEnv
    .authenticatedContext('admin-disabled', { email: 'oldadmin@university.edu', email_verified: true })
    .firestore();

  await testCase('1. Unauthenticated visitor reads published public content', async () => {
    await assertSucceeds(getDoc(doc(visitorDb, 'events', 'pub-event')));
    await assertFails(getDoc(doc(visitorDb, 'events', 'draft-event')));
  });

  await testCase('2. Visitor reads private membership application — denied', async () => {
    await assertFails(getDoc(doc(visitorDb, 'membershipApplications', 'student-pending')));
  });

  await testCase('3. Student reads own application — allowed', async () => {
    await assertSucceeds(getDoc(doc(pendingDb, 'membershipApplications', 'student-pending')));
  });

  await testCase('4. Student reads another student application — denied', async () => {
    await assertFails(getDoc(doc(otherDb, 'membershipApplications', 'student-pending')));
  });

  await testCase('5. Student changes own status to approved — denied', async () => {
    await assertFails(
      updateDoc(doc(pendingDb, 'membershipApplications', 'student-pending'), {
        status: 'approved',
        updatedAt: serverTimestamp()
      })
    );
  });

  await testCase('6. Student claims an already claimed Student ID — denied', async () => {
    await assertFails(
      runTransaction(otherDb, async (tx) => {
        tx.set(doc(otherDb, 'studentIdClaims', '24CS001'), {
          normalizedStudentId: '24CS001',
          rawStudentId: '24CS001',
          uid: 'student-other',
          verified: false,
          status: 'active',
          claimedAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
        tx.set(doc(otherDb, 'membershipApplications', 'student-other'), {
          uid: 'student-other',
          fullName: 'Other Student',
          email: 'other@university.edu',
          studentId: '24CS001',
          normalizedStudentId: '24CS001',
          department: 'IT',
          academicYear: '1st Year',
          primaryInterest: 'Blender & 3D Design',
          eventContext: null,
          status: 'pending',
          studentIdVerified: false,
          submissionCount: 1,
          createdAt: serverTimestamp(),
          submittedAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      })
    );
  });

  await testCase('7. Pending student accesses member resources — denied', async () => {
    await assertFails(getDoc(doc(pendingDb, 'resources', 'res-1')));
  });

  await testCase('8. Approved member accesses member resources — allowed', async () => {
    await assertSucceeds(getDoc(doc(approvedDb, 'resources', 'res-1')));
  });

  await testCase('9. Active admin reviews application & writes history — allowed', async () => {
    const revRef = doc(collection(activeAdminDb, 'membershipApplications', 'student-pending', 'reviews'));
    await assertSucceeds(
      runTransaction(activeAdminDb, async (tx) => {
        tx.update(doc(activeAdminDb, 'membershipApplications', 'student-pending'), {
          status: 'approved',
          studentIdVerified: true,
          rejectionReason: null,
          reviewedBy: 'admin-active',
          reviewedAt: serverTimestamp(),
          lastReviewId: revRef.id,
          updatedAt: serverTimestamp()
        });
        tx.set(revRef, {
          decision: 'approved',
          adminUid: 'admin-active',
          adminEmail: 'admin@university.edu',
          reason: null,
          studentIdVerified: true,
          normalizedStudentId: '24CS001',
          createdAt: serverTimestamp()
        });
      })
    );
  });

  await testCase('10. Student creates an admin document — denied', async () => {
    await assertFails(
      setDoc(doc(otherDb, 'admins', 'student-other'), {
        active: true,
        role: 'admin',
        createdAt: serverTimestamp()
      })
    );
  });

  await testCase('11. Disabled admin performs administrative action — denied', async () => {
    await assertFails(
      deleteDoc(doc(disabledAdminDb, 'studentIdClaims', '24CS001'))
    );
    await assertFails(
      updateDoc(doc(disabledAdminDb, 'events', 'draft-event'), {
        published: true,
        updatedAt: serverTimestamp()
      })
    );
  });

  assert.equal(passed, 11);
  console.log(`\nALL ${passed}/11 FIRESTORE SECURITY RULE TESTS PASSED.`);
} finally {
  await testEnv.cleanup();
}
