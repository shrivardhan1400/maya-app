
/* ============================================================================
 * AR/VR MAYA CLUB — FIRESTORE SECURITY RULES TEST SUITE (EMULATOR)
 * Covers 15 authorization cases + atomic studentIdClaims flow.
 *
 * Run:
 *   npx firebase-tools emulators:exec --only firestore "node tests/firestore.rules.test.mjs"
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

    await setDoc(doc(db, 'events', 'member-event'), {
      title: 'Members Workshop',
      category: 'WORKSHOP',
      description: 'Approved members only',
      dateLabel: 'TBD',
      venue: 'Lab 2',
      memberOnly: true,
      registrationOpen: true,
      published: true,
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
    .authenticatedContext('student-pending', {
      email: 'pending@university.edu',
      email_verified: true
    })
    .firestore();

  const otherDb = testEnv
    .authenticatedContext('student-other', {
      email: 'other@university.edu',
      email_verified: true
    })
    .firestore();

  const approvedDb = testEnv
    .authenticatedContext('student-approved', {
      email: 'approved@university.edu',
      email_verified: true
    })
    .firestore();

  const activeAdminDb = testEnv
    .authenticatedContext('admin-active', {
      email: 'admin@university.edu',
      email_verified: true
    })
    .firestore();

  const disabledAdminDb = testEnv
    .authenticatedContext('admin-disabled', {
      email: 'oldadmin@university.edu',
      email_verified: true
    })
    .firestore();

  // TEST 1
  await testCase(
    '1. Unauthenticated visitor reads published public content',
    async () => {
      await assertSucceeds(
        getDoc(doc(visitorDb, 'events', 'pub-event'))
      );

      await assertFails(
        getDoc(doc(visitorDb, 'events', 'draft-event'))
      );
    }
  );

  // TEST 2
  await testCase(
    '2. Visitor reads private membership application — denied',
    async () => {
      await assertFails(
        getDoc(
          doc(visitorDb, 'membershipApplications', 'student-pending')
        )
      );
    }
  );

  // TEST 3
  await testCase(
    '3. Student reads own application — allowed',
    async () => {
      await assertSucceeds(
        getDoc(
          doc(pendingDb, 'membershipApplications', 'student-pending')
        )
      );
    }
  );

  // TEST 4
  await testCase(
    '4. Student reads another student application — denied',
    async () => {
      await assertFails(
        getDoc(
          doc(otherDb, 'membershipApplications', 'student-pending')
        )
      );
    }
  );

  // TEST 5
  await testCase(
    '5. Student changes own status to approved — denied',
    async () => {
      await assertFails(
        updateDoc(
          doc(pendingDb, 'membershipApplications', 'student-pending'),
          {
            status: 'approved',
            updatedAt: serverTimestamp()
          }
        )
      );
    }
  );

  // TEST 6
  await testCase(
    '6. Student claims an already claimed Student ID — denied',
    async () => {
      await assertFails(
        runTransaction(otherDb, async (tx) => {
          tx.set(
            doc(otherDb, 'studentIdClaims', '24CS001'),
            {
              normalizedStudentId: '24CS001',
              rawStudentId: '24CS001',
              uid: 'student-other',
              verified: false,
              status: 'active',
              claimedAt: serverTimestamp(),
              updatedAt: serverTimestamp()
            }
          );

          tx.set(
            doc(otherDb, 'membershipApplications', 'student-other'),
            {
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
            }
          );
        })
      );
    }
  );

  // TEST 7
  await testCase(
    '7. Pending student accesses member resources — denied',
    async () => {
      await assertFails(
        getDoc(doc(pendingDb, 'resources', 'res-1'))
      );
    }
  );

  // TEST 8
  await testCase(
    '8. Approved member accesses member resources — allowed',
    async () => {
      await assertSucceeds(
        getDoc(doc(approvedDb, 'resources', 'res-1'))
      );
    }
  );

  // TEST 13 — MOVED HERE BEFORE TEST 9
  // The pending student must still be pending when this test runs.
  await testCase(
    '13. Member-only event requires approved membership',
    async () => {
      await assertFails(
        setDoc(
          doc(
            pendingDb,
            'eventRegistrations',
            'member-event_student-pending'
          ),
          {
            eventId: 'member-event',
            eventTitle: 'Members Workshop',
            uid: 'student-pending',
            studentEmail: 'pending@university.edu',
            studentName: 'Pending Student',
            status: 'registered',
            registeredAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          }
        )
      );

      await assertSucceeds(
        setDoc(
          doc(
            approvedDb,
            'eventRegistrations',
            'member-event_student-approved'
          ),
          {
            eventId: 'member-event',
            eventTitle: 'Members Workshop',
            uid: 'student-approved',
            studentEmail: 'approved@university.edu',
            studentName: 'Approved Member',
            status: 'registered',
            registeredAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          }
        )
      );
    }
  );

  // TEST 9
  await testCase(
    '9. Active admin reviews application & writes history — allowed',
    async () => {
      const revRef = doc(
        collection(
          activeAdminDb,
          'membershipApplications',
          'student-pending',
          'reviews'
        )
      );

      // An admin must not approve an application without verifying its ID.
      await assertFails(
        updateDoc(
          doc(activeAdminDb, 'membershipApplications', 'student-pending'),
          {
            status: 'approved',
            studentIdVerified: false,
            rejectionReason: null,
            reviewedBy: 'admin-active',
            reviewedAt: serverTimestamp(),
            lastReviewId: revRef.id,
            updatedAt: serverTimestamp()
          }
        )
      );

      // Successful approval: verify the claim, approve the application,
      // and create the review record in one atomic transaction.
      await assertSucceeds(
        runTransaction(activeAdminDb, async (tx) => {
          // 1. Verify the student's college ID claim.
          tx.update(
            doc(activeAdminDb, 'studentIdClaims', '24CS001'),
            {
              verified: true,
              status: 'active',
              verifiedBy: 'admin-active',
              verifiedAt: serverTimestamp(),
              updatedAt: serverTimestamp()
            }
          );

          // 2. Approve the membership application.
          tx.update(
            doc(
              activeAdminDb,
              'membershipApplications',
              'student-pending'
            ),
            {
              status: 'approved',
              studentIdVerified: true,
              rejectionReason: null,
              reviewedBy: 'admin-active',
              reviewedAt: serverTimestamp(),
              lastReviewId: revRef.id,
              updatedAt: serverTimestamp()
            }
          );

          // 3. Create review history.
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
    }
  );

  // TEST 10
  await testCase(
    '10. Student creates an admin document — denied',
    async () => {
      await assertFails(
        setDoc(doc(otherDb, 'admins', 'student-other'), {
          active: true,
          role: 'admin',
          createdAt: serverTimestamp()
        })
      );
    }
  );

  // TEST 11
  await testCase(
    '11. Disabled admin performs administrative action — denied',
    async () => {
      await assertFails(
        deleteDoc(
          doc(disabledAdminDb, 'studentIdClaims', '24CS001')
        )
      );

      await assertFails(
        updateDoc(
          doc(disabledAdminDb, 'events', 'draft-event'),
          {
            published: true,
            updatedAt: serverTimestamp()
          }
        )
      );
    }
  );

  // TEST 12
  await testCase(
    '12. Signed-in student registers for a published public event',
    async () => {
      await assertSucceeds(
        setDoc(
          doc(
            otherDb,
            'eventRegistrations',
            'pub-event_student-other'
          ),
          {
            eventId: 'pub-event',
            eventTitle: 'Public Workshop',
            uid: 'student-other',
            studentEmail: 'other@university.edu',
            studentName: 'Other Student',
            status: 'registered',
            registeredAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          }
        )
      );
    }
  );

  // TEST 14
  await testCase(
    '14. Admin can create valid project but invalid category is denied',
    async () => {
      const validProject = {
        title: 'XR Training Demo',
        category: ['vr', 'ar'],
        badge: 'Prototype',
        description: 'A training prototype',
        technologies: 'Unity, OpenXR',
        teamLabel: 'Maya Club',
        targetPlatform: 'Meta Quest',
        projectUrl: '',
        imagePath: 'assets/project-demo.webp',
        published: false,
        createdBy: 'admin-active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };

      await assertSucceeds(
        setDoc(
          doc(activeAdminDb, 'projects', 'valid-project'),
          validProject
        )
      );

      await assertFails(
        setDoc(
          doc(activeAdminDb, 'projects', 'invalid-project'),
          {
            ...validProject,
            category: ['vr', 'untrusted-category']
          }
        )
      );
    }
  );

  // TEST 15
  await testCase(
    '15. Admin cannot rewrite immutable event audit metadata',
    async () => {
      await assertFails(
        updateDoc(
          doc(activeAdminDb, 'events', 'pub-event'),
          {
            createdBy: 'admin-disabled',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          }
        )
      );
    }
  );

  assert.equal(passed, 15);

  console.log(
    `\nALL ${passed}/15 FIRESTORE SECURITY RULE TESTS PASSED.`
  );

} finally {
  await testEnv.cleanup();
}
