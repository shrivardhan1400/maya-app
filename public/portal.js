/* ==========================================================================
   AR/VR MAYA CLUB — FIRESTORE PORTAL & DASHBOARD ENGINE
   Handles:
   - Auth Modal (Google, Email Sign-In/Register, Reset, Email Verification)
   - Membership Application with atomic studentIdClaims transaction
   - Student Dashboard (Profile, Status, Application, Reviews, Resubmit,
     My Registrations, Member-Only Resources)
   - Equal-Permission Admin Dashboard (Applications + Claim Release, Events +
     Registrations, Projects, Announcements, Member Resources)
   - Public live hydration of Announcements, Events & Projects (falls back
     gracefully to existing static showcase until Firestore has content)
   ========================================================================== */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  query,
  where,
  orderBy,
  runTransaction,
  serverTimestamp
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import {
  db,
  CONFIGURED,
  USE_EMULATOR,
  CLUB_OPTIONS,
  normalizeStudentId,
  isValidStudentId,
  escapeHtml,
  safeExternalUrl,
  formatTimestamp,
  friendlyFirebaseError
} from './firebase.js';
import {
  initAuth,
  subscribeAuth,
  getAuthState,
  signInWithGoogle,
  registerWithEmail,
  loginWithEmail,
  resetPassword,
  resendVerificationEmail,
  refreshAuthUser,
  signOutUser,
  updateOwnProfile,
  clearPendingLink
} from './auth.js';

const showToast = (msg) => window.mayaApp?.showToast?.(msg);

let currentApp = null;
let currentReviews = [];
let currentMyRegs = [];
let publicEvents = [];
let publicProjects = [];
let publicAnnouncements = [];
let memberResources = [];
let activeAdminTab = 'applications';
let activeAdminAppFilter = 'all';
let activeJoinContext = '';
let isResubmitMode = false;

/* --------------------------------------------------------------------------
   Helpers
   -------------------------------------------------------------------------- */
function statusBadgeHtml(status) {
  const safe = ['pending', 'approved', 'rejected'].includes(status) ? status : 'pending';
  const label = safe.charAt(0).toUpperCase() + safe.slice(1);
  return `<span class="status-pill status-${safe}">${label}</span>`;
}

function getMembershipStatusCopy(status) {
  if (status === 'pending') return 'Your application is awaiting admin approval.';
  if (status === 'approved') return 'Your membership has been approved.';
  if (status === 'rejected') return 'Your application was rejected. Review any admin feedback below, then revise and resubmit if needed.';
  return 'You have not submitted a membership application yet.';
}

function clearPrivateState() {
  currentApp = null;
  currentReviews = [];
  currentMyRegs = [];
  memberResources = [];

  const idsToClear = [
    'sd-profile-view', 'sd-membership-view', 'sd-application-view',
    'sd-registrations-list', 'sd-resources-list', 'admin-panel-body'
  ];
  idsToClear.forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = '';
  });
}

/* --------------------------------------------------------------------------
   Modal Utility (focus-managed)
   -------------------------------------------------------------------------- */
function openModalById(id, focusSelector) {
  const modal = document.getElementById(id);
  if (!modal) return;
  modal.dataset.lastFocus = document.activeElement?.id || '';
  modal.classList.add('is-open');
  modal.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  if (focusSelector) {
    const el = modal.querySelector(focusSelector);
    if (el) setTimeout(() => el.focus(), 40);
  }
}

function closeModalById(id) {
  const modal = document.getElementById(id);
  if (!modal) return;
  modal.classList.remove('is-open');
  modal.setAttribute('aria-hidden', 'true');
  const anyOpen = document.querySelector('.modal-backdrop.is-open');
  if (!anyOpen) document.body.style.overflow = '';
  if (modal.dataset.lastFocus) {
    const prev = document.getElementById(modal.dataset.lastFocus);
    if (prev) prev.focus();
  }
}

function wireModalBasics(modalId) {
  const modal = document.getElementById(modalId);
  if (!modal) return;
  modal.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModalById(modalId));
  });
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModalById(modalId);
  });
}

/* --------------------------------------------------------------------------
   1. Public Content Hydration (Announcements, Events, Projects)
   -------------------------------------------------------------------------- */
async function loadPublicContent() {
  if (!db) return;

  try {
    const annSnap = await getDocs(
      query(collection(db, 'announcements'), where('published', '==', true), orderBy('updatedAt', 'desc'))
    );
    publicAnnouncements = annSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderPublicAnnouncements();
  } catch { /* silent when empty or unindexed */ }

  try {
    const evSnap = await getDocs(
      query(collection(db, 'events'), where('published', '==', true), orderBy('updatedAt', 'desc'))
    );
    publicEvents = evSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderPublicEvents();
  } catch { /* keep static fallback */ }

  try {
    const projSnap = await getDocs(
      query(collection(db, 'projects'), where('published', '==', true), orderBy('updatedAt', 'desc'))
    );
    publicProjects = projSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderPublicProjects();
  } catch { /* keep static fallback */ }
}

function renderPublicAnnouncements() {
  const band = document.getElementById('announcements-band');
  const list = document.getElementById('announcements-list');
  if (!band || !list) return;
  if (!publicAnnouncements.length) {
    band.hidden = true;
    return;
  }
  band.hidden = false;
  list.innerHTML = publicAnnouncements
    .slice(0, 3)
    .map(
      (a) => `
      <article class="announcement-item glass-card">
        <span class="mono pill pill-cyan">ANNOUNCEMENT</span>
        <div class="ann-copy">
          <h3>${escapeHtml(a.title)}</h3>
          <p>${escapeHtml(a.message)}</p>
        </div>
        <span class="mono ann-date">${escapeHtml(formatTimestamp(a.updatedAt))}</span>
      </article>`
    )
    .join('');
}

function renderPublicEvents() {
  const container = document.getElementById('events-list');
  if (!container || !publicEvents.length) return;
  const regMap = new Map(currentMyRegs.map((r) => [r.eventId, r]));
  const { user, isAdmin } = getAuthState();
  const isApproved = currentApp?.status === 'approved' || isAdmin;

  container.innerHTML = publicEvents
    .map((ev, idx) => {
      const reg = regMap.get(ev.id);
      const isReg = reg?.status === 'registered';
      const locked = ev.memberOnly && !isApproved;
      let actionHtml = '';
      if (!ev.registrationOpen) {
        actionHtml = `<span class="mono text-muted">Closed</span>`;
      } else if (isReg) {
        actionHtml = `<button type="button" class="btn btn-outline-sm is-registered" data-event-toggle="${escapeHtml(ev.id)}" data-event-action="cancel">Registered ✓</button>`;
      } else if (locked) {
        actionHtml = `<button type="button" class="btn btn-outline-sm" data-event-member-lock>Members Only</button>`;
      } else {
        actionHtml = `<button type="button" class="btn btn-outline-sm" data-event-toggle="${escapeHtml(ev.id)}" data-event-action="register">${user ? 'Register' : 'Sign In to Register'}</button>`;
      }

      const pillClass =
        ev.category === 'HACKATHON' ? 'pill-violet' : ev.category === 'STUDIO LAB' ? 'pill-cyan' : 'pill-blue';

      return `
        <article class="event-row glass-card spotlight-card reveal is-visible">
          <div class="event-date">
            <span class="mono">${escapeHtml(ev.dateLabel)}</span>
            <strong>${String(idx + 1).padStart(2, '0')}</strong>
          </div>
          <div class="event-body">
            <div class="event-meta">
              <span class="pill ${pillClass}">${escapeHtml(ev.category)}</span>
              ${ev.memberOnly ? '<span class="pill pill-violet">MEMBER ONLY</span>' : ''}
              <span class="mono">${escapeHtml(ev.venue)}</span>
            </div>
            <h3>${escapeHtml(ev.title)}</h3>
            <p>${escapeHtml(ev.description)}</p>
          </div>
          <div class="event-action">${actionHtml}</div>
        </article>`;
    })
    .join('');

  container.querySelectorAll('[data-event-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => handleEventRegistration(btn.dataset.eventToggle, btn.dataset.eventAction));
  });
  container.querySelectorAll('[data-event-member-lock]').forEach((btn) => {
    btn.addEventListener('click', () => {
      showToast('Approved club membership is required for member-only events.');
      openPortalModal('student');
    });
  });
}

async function handleEventRegistration(eventId, action) {
  const { user, isAdmin } = getAuthState();
  if (!db) {
    showToast('Configure Firebase in public/firebase-config.js to register.');
    return;
  }
  if (!user) {
    openAuthModal('login');
    return;
  }
  const ev = publicEvents.find((e) => e.id === eventId);
  if (!ev) return;

  if (action === 'register' && ev.memberOnly && currentApp?.status !== 'approved' && !isAdmin) {
    showToast('This event is member-only. Approved membership is required.');
    return;
  }

  const regRef = doc(db, 'eventRegistrations', `${eventId}_${user.uid}`);
  try {
    const existing = await getDoc(regRef);
    if (action === 'cancel' && existing.exists()) {
      await updateDoc(regRef, { status: 'cancelled', updatedAt: serverTimestamp() });
      showToast(`Registration cancelled for "${ev.title}".`);
    } else if (existing.exists()) {
      await updateDoc(regRef, { status: 'registered', updatedAt: serverTimestamp() });
      showToast(`Re-registered for "${ev.title}".`);
    } else {
      await setDoc(regRef, {
        eventId,
        eventTitle: ev.title.slice(0, 120),
        uid: user.uid,
        studentEmail: (user.email || '').slice(0, 160),
        studentName: (user.displayName || 'Student').slice(0, 100),
        status: 'registered',
        registeredAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      showToast(`Registered for "${ev.title}"!`);
    }
    await loadStudentData(user);
    renderPublicEvents();
  } catch (err) {
    showToast(friendlyFirebaseError(err));
  }
}

function renderPublicProjects() {
  if (!publicProjects.length) return;
  const grid = document.getElementById('projects-grid');
  if (!grid) return;

  const formatted = publicProjects.map((p, idx) => ({
    id: idx,
    slot: `[Project ${String(idx + 1).padStart(2, '0')}]`,
    badge: p.badge || 'XR',
    title: p.title,
    desc: p.description,
    stack: p.technologies || '',
    target: p.targetPlatform || 'Meta Quest',
    team: p.teamLabel || 'AR/VR Maya Club',
    img: p.imagePath || 'assets/vr-world-1.jpg',
    alt: p.title,
    category: Array.isArray(p.category) ? p.category : ['vr'],
    url: safeExternalUrl(p.projectUrl || '')
  }));

  grid.innerHTML = formatted
    .map(
      (p) => `
      <article class="project-card tilt-card reveal is-visible" data-category="${escapeHtml(p.category.join(' '))}" data-project-id="${p.id}" tabindex="0" role="button" aria-label="Open details for ${escapeHtml(p.title)}" data-cursor="VIEW">
        <div class="project-media">
          <img src="${escapeHtml(p.img)}" alt="${escapeHtml(p.alt)}" loading="lazy" width="1280" height="720" />
          <span class="project-badge">${escapeHtml(p.badge)}</span>
        </div>
        <div class="project-body">
          <span class="mono project-slot">${escapeHtml(p.slot)}</span>
          <h3>${escapeHtml(p.title)}</h3>
          <p>${escapeHtml(p.desc)}</p>
          <div class="project-footer">
            <span class="mono">${escapeHtml(p.team)}</span>
            <span class="project-link-label">Inspect Preview →</span>
          </div>
        </div>
      </article>`
    )
    .join('');

  window.mayaApp?.refreshProjects?.(formatted);
}

/* --------------------------------------------------------------------------
   2. Student Private Data Loading
   -------------------------------------------------------------------------- */
async function loadStudentData(user) {
  if (!db || !user) return;

  try {
    const appSnap = await getDoc(doc(db, 'membershipApplications', user.uid));
    currentApp = appSnap.exists() ? appSnap.data() : null;
  } catch {
    currentApp = null;
  }

  if (currentApp) {
    try {
      const revSnap = await getDocs(
        query(collection(db, 'membershipApplications', user.uid, 'reviews'), orderBy('createdAt', 'desc'))
      );
      currentReviews = revSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    } catch {
      currentReviews = [];
    }
  } else {
    currentReviews = [];
  }

  try {
    const regSnap = await getDocs(
      query(collection(db, 'eventRegistrations'), where('uid', '==', user.uid), orderBy('registeredAt', 'desc'))
    );
    currentMyRegs = regSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch {
    currentMyRegs = [];
  }

  const { isAdmin } = getAuthState();
  if (currentApp?.status === 'approved' || isAdmin) {
    try {
      const resSnap = await getDocs(
        query(collection(db, 'resources'), where('published', '==', true), orderBy('updatedAt', 'desc'))
      );
      memberResources = resSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    } catch {
      memberResources = [];
    }
  } else {
    memberResources = [];
  }
}

/* --------------------------------------------------------------------------
   3. Auth Modal Controller
   -------------------------------------------------------------------------- */
let authMode = 'login';

function setAuthMode(mode) {
  authMode = mode;
  const isRegister = mode === 'register';
  const title = document.getElementById('auth-modal-title');
  const submit = document.getElementById('auth-submit-btn');
  const nameWrap = document.getElementById('auth-name-wrap');
  const resetBtn = document.getElementById('auth-reset-btn');
  const errEl = document.getElementById('auth-error');
  const msgEl = document.getElementById('auth-message');

  document.querySelectorAll('[data-auth-tab]').forEach((t) => {
    const active = t.dataset.authTab === mode;
    t.classList.toggle('is-active', active);
    t.setAttribute('aria-selected', String(active));
  });

  if (title) title.textContent = isRegister ? 'Create Student Account' : 'Sign In to Maya Club';
  if (submit) submit.textContent = isRegister ? 'Create Account & Verify Email' : 'Sign In';
  if (nameWrap) nameWrap.hidden = !isRegister;
  if (resetBtn) resetBtn.hidden = isRegister;
  if (errEl) errEl.textContent = '';
  if (msgEl) msgEl.textContent = '';
}

function openAuthModal(mode = 'login') {
  setAuthMode(mode);
  const setupBanner = document.getElementById('auth-config-banner');
  if (setupBanner) setupBanner.hidden = CONFIGURED || USE_EMULATOR;
  openModalById('auth-modal', '#auth-email');
}

function wireAuthModal() {
  wireModalBasics('auth-modal');

  document.querySelectorAll('[data-open-auth]').forEach((btn) => {
    btn.addEventListener('click', () => openAuthModal(btn.dataset.openAuth || 'login'));
  });

  document.querySelectorAll('[data-auth-tab]').forEach((tab) => {
    tab.addEventListener('click', () => setAuthMode(tab.dataset.authTab));
  });

  const googleBtn = document.getElementById('auth-google-btn');
  const errEl = document.getElementById('auth-error');
  const msgEl = document.getElementById('auth-message');

  googleBtn?.addEventListener('click', async () => {
    errEl.textContent = '';
    msgEl.textContent = '';
    googleBtn.disabled = true;
    try {
      await signInWithGoogle();
      closeModalById('auth-modal');
      showToast('Signed in with Google!');
    } catch (err) {
      if (err?.code === 'maya/link-required') {
        setAuthMode('login');
        msgEl.textContent = err.message;
      } else {
        errEl.textContent = err.message;
      }
    } finally {
      googleBtn.disabled = false;
    }
  });

  const form = document.getElementById('auth-form');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.textContent = '';
    msgEl.textContent = '';
    const name = form.elements.fullName?.value || '';
    const email = form.elements.email.value.trim();
    const password = form.elements.password.value;
    const submitBtn = document.getElementById('auth-submit-btn');
    submitBtn.disabled = true;

    try {
      if (authMode === 'register') {
        await registerWithEmail(name, email, password);
        msgEl.textContent = 'Account created! A verification email has been sent. Please verify your email before submitting a membership application.';
        form.reset();
        showToast('Verification email sent.');
      } else {
        const res = await loginWithEmail(email, password);
        closeModalById('auth-modal');
        showToast(res.linkedGoogle ? 'Signed in and safely linked your Google account!' : 'Welcome back!');
      }
    } catch (err) {
      errEl.textContent = err.message;
    } finally {
      submitBtn.disabled = false;
    }
  });

  document.getElementById('auth-reset-btn')?.addEventListener('click', async () => {
    errEl.textContent = '';
    msgEl.textContent = '';
    const email = form?.elements.email.value.trim() || '';
    try {
      await resetPassword(email);
      msgEl.textContent = `Password reset email sent to ${email}. Check your inbox.`;
    } catch (err) {
      errEl.textContent = err.message;
    }
  });

  document.getElementById('auth-cancel-link')?.addEventListener('click', () => {
    clearPendingLink();
    showToast('Cancelled pending Google account link.');
  });
}

/* --------------------------------------------------------------------------
   4. Membership Application Modal (Atomic studentIdClaims Transaction)
   -------------------------------------------------------------------------- */
function openMembershipModal({ context = '', track = '', resubmit = false } = {}) {
  const { configured, user } = getAuthState();
  activeJoinContext = context || '';
  isResubmitMode = resubmit;

  const configWarn = document.getElementById('join-config-note');
  const authGate = document.getElementById('join-auth-gate');
  const verifyGate = document.getElementById('join-verify-gate');
  const formView = document.getElementById('join-form-view');
  const successView = document.getElementById('join-success-view');
  const alreadyView = document.getElementById('join-already-view');
  const contextNote = document.getElementById('join-context-note');
  const errorEl = document.getElementById('form-error');
  const form = document.getElementById('join-form');

  if (configWarn) configWarn.hidden = configured;
  if (authGate) authGate.hidden = true;
  if (verifyGate) verifyGate.hidden = true;
  if (formView) formView.hidden = true;
  if (successView) successView.hidden = true;
  if (alreadyView) alreadyView.hidden = true;
  if (errorEl) errorEl.textContent = '';

  if (contextNote) {
    if (activeJoinContext) {
      contextNote.textContent = `Selected: ${activeJoinContext}`;
      contextNote.hidden = false;
    } else {
      contextNote.hidden = true;
    }
  }

  if (!configured) {
    if (authGate) authGate.hidden = false;
    openModalById('join-modal');
    return;
  }

  if (!user) {
    if (authGate) authGate.hidden = false;
    openModalById('join-modal');
    return;
  }

  if (!user.emailVerified) {
    const emailEl = document.getElementById('verify-target-email');
    if (emailEl) emailEl.textContent = user.email || '';
    if (verifyGate) verifyGate.hidden = false;
    openModalById('join-modal');
    return;
  }

  if (currentApp && currentApp.status !== 'rejected' && !isResubmitMode) {
    const statusText = document.getElementById('join-already-status');
    if (statusText) {
      statusText.innerHTML = `${statusBadgeHtml(currentApp.status)} <span style="margin-left:0.5rem">${escapeHtml(getMembershipStatusCopy(currentApp.status))}</span>`;
    }
    if (alreadyView) alreadyView.hidden = false;
    openModalById('join-modal');
    return;
  }

  // Show form pre-populated safely
  if (form && formView) {
    const { profile } = getAuthState();
    form.elements.name.value = currentApp?.fullName || profile?.displayName || user.displayName || '';
    form.elements.email.value = user.email || '';
    form.elements.studentId.value = currentApp?.studentId || '';
    if (currentApp?.department || profile?.department) {
      form.elements.department.value = currentApp?.department || profile?.department;
    }
    if (currentApp?.academicYear || profile?.academicYear) {
      form.elements.academicYear.value = currentApp?.academicYear || profile?.academicYear;
    }
    if (track) {
      form.elements.track.value = track;
    } else if (currentApp?.primaryInterest || profile?.primaryInterest) {
      form.elements.track.value = currentApp?.primaryInterest || profile?.primaryInterest;
    }

    const submitLabel = document.getElementById('join-submit-label');
    if (submitLabel) {
      submitLabel.textContent =
        currentApp?.status === 'rejected' ? 'Resubmit Application' : 'Submit Membership Application';
    }
    formView.hidden = false;
  }

  openModalById('join-modal', '#member-name');
}

function wireMembershipModal() {
  wireModalBasics('join-modal');

  document.querySelectorAll('[data-open-join]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openMembershipModal({
        context: btn.dataset.joinContext || '',
        track: btn.dataset.joinTrack || ''
      });
    });
  });

  document.getElementById('join-go-signin')?.addEventListener('click', () => {
    closeModalById('join-modal');
    openAuthModal('login');
  });

  document.getElementById('join-go-register')?.addEventListener('click', () => {
    closeModalById('join-modal');
    openAuthModal('register');
  });

  document.getElementById('verify-resend-btn')?.addEventListener('click', async () => {
    try {
      await resendVerificationEmail();
      showToast('Verification email sent! Check your inbox/spam folder.');
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('verify-refresh-btn')?.addEventListener('click', async () => {
    try {
      const updated = await refreshAuthUser();
      if (updated?.emailVerified) {
        showToast('Email verified! You can now apply.');
        openMembershipModal({ context: activeJoinContext });
      } else {
        showToast('Still unverified — click the link in your email first.');
      }
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('join-open-dashboard')?.addEventListener('click', () => {
    closeModalById('join-modal');
    openPortalModal('student');
  });

  document.getElementById('modal-done-btn')?.addEventListener('click', () => {
    closeModalById('join-modal');
    openPortalModal('student');
  });

  const form = document.getElementById('join-form');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errorEl = document.getElementById('form-error');
    const submitBtn = document.getElementById('join-submit-btn');
    errorEl.textContent = '';

    const { user } = getAuthState();
    if (!db || !user || !user.emailVerified) {
      errorEl.textContent = 'Please sign in with a verified email before submitting.';
      return;
    }

    const fullName = form.elements.name.value.trim();
    const email = (user.email || form.elements.email.value).trim();
    const rawStudentId = form.elements.studentId.value.trim();
    const normalizedStudentId = normalizeStudentId(rawStudentId);
    const department = form.elements.department.value;
    const academicYear = form.elements.academicYear.value;
    const primaryInterest = form.elements.track.value;

    if (fullName.length < 2) {
      errorEl.textContent = 'Please enter your full name (at least 2 characters).';
      form.elements.name.focus();
      return;
    }
    if (!isValidStudentId(normalizedStudentId)) {
      errorEl.textContent = 'Enter a valid College Roll Number / Student ID (3–40 chars, no spaces or slashes).';
      form.elements.studentId.focus();
      return;
    }
    if (!CLUB_OPTIONS.departments.includes(department)) {
      errorEl.textContent = 'Please select a valid department.';
      return;
    }
    if (!CLUB_OPTIONS.academicYears.includes(academicYear)) {
      errorEl.textContent = 'Please select a valid academic year.';
      return;
    }
    if (!CLUB_OPTIONS.interests.includes(primaryInterest)) {
      errorEl.textContent = 'Please select a primary interest.';
      return;
    }

    submitBtn.disabled = true;
    try {
      const appRef = doc(db, 'membershipApplications', user.uid);
      const claimRef = doc(db, 'studentIdClaims', normalizedStudentId);

      await runTransaction(db, async (tx) => {
        const existingAppSnap = await tx.get(appRef);
        const existingClaimSnap = await tx.get(claimRef);

        if (existingClaimSnap.exists() && existingClaimSnap.data().uid !== user.uid) {
          const dupErr = new Error('This College Roll Number / Student ID is already claimed by another account.');
          dupErr.code = 'maya/id-taken';
          throw dupErr;
        }

        if (existingAppSnap.exists() && existingAppSnap.data().status !== 'rejected') {
          const stateErr = new Error('You already have an active membership application.');
          stateErr.code = 'maya/already-submitted';
          throw stateErr;
        }

        if (!existingClaimSnap.exists()) {
          tx.set(claimRef, {
            normalizedStudentId,
            rawStudentId,
            uid: user.uid,
            verified: false,
            status: 'active',
            claimedAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
        }

        if (!existingAppSnap.exists()) {
          tx.set(appRef, {
            uid: user.uid,
            fullName,
            email,
            studentId: rawStudentId,
            normalizedStudentId,
            department,
            academicYear,
            primaryInterest,
            eventContext: activeJoinContext || null,
            status: 'pending',
            studentIdVerified: false,
            submissionCount: 1,
            createdAt: serverTimestamp(),
            submittedAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
        } else {
          const prevCount = Number(existingAppSnap.data().submissionCount || 1);
          tx.update(appRef, {
            fullName,
            email,
            studentId: rawStudentId,
            normalizedStudentId,
            department,
            academicYear,
            primaryInterest,
            eventContext: activeJoinContext || null,
            status: 'pending',
            studentIdVerified: false,
            submissionCount: prevCount + 1,
            submittedAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
        }
      });

      await loadStudentData(user);
      document.getElementById('join-form-view').hidden = true;
      const successView = document.getElementById('join-success-view');
      const successMsg = document.getElementById('join-success-msg');
      successMsg.textContent = 'Your membership application has been submitted and is waiting for admin approval.';
      successView.hidden = false;
      showToast('Application submitted successfully.');
    } catch (err) {
      if (err?.code === 'maya/id-taken' || err?.code === 'maya/already-submitted') {
        errorEl.textContent = err.message;
      } else if (err?.code === 'permission-denied') {
        errorEl.textContent = 'Could not claim this Student ID — it may already be registered to another account, or your email is not yet verified.';
      } else {
        errorEl.textContent = friendlyFirebaseError(err);
      }
    } finally {
      submitBtn.disabled = false;
    }
  });
}

/* --------------------------------------------------------------------------
   5. Student & Admin Portal Modal
   -------------------------------------------------------------------------- */
async function openPortalModal(initialTab = 'student') {
  const { user, isAdmin, configured } = getAuthState();
  if (!configured) {
    showToast('Add your Firebase Web config to public/firebase-config.js first.');
    openAuthModal('login');
    return;
  }
  if (!user) {
    openAuthModal('login');
    return;
  }

  await loadStudentData(user);
  renderStudentDashboard();

  const adminTabBtn = document.getElementById('portal-tab-admin');
  if (adminTabBtn) adminTabBtn.hidden = !isAdmin;

  const targetTab = initialTab === 'admin' && isAdmin ? 'admin' : 'student';
  switchPortalView(targetTab);

  if (targetTab === 'admin' && isAdmin) {
    await renderAdminPanel();
  }

  openModalById('portal-modal');
}

function switchPortalView(view) {
  const studentView = document.getElementById('portal-student-view');
  const adminView = document.getElementById('portal-admin-view');
  document.querySelectorAll('[data-portal-tab]').forEach((t) => {
    const active = t.dataset.portalTab === view;
    t.classList.toggle('is-active', active);
    t.setAttribute('aria-selected', String(active));
  });
  if (studentView) studentView.hidden = view !== 'student';
  if (adminView) adminView.hidden = view !== 'admin';
  if (view === 'admin') renderAdminPanel();
}

function renderStudentDashboard() {
  const { user, profile, isAdmin } = getAuthState();
  if (!user) return;

  // Profile card
  const profileEl = document.getElementById('sd-profile-view');
  if (profileEl) {
    const deptOptions = CLUB_OPTIONS.departments
      .map((d) => `<option value="${escapeHtml(d)}" ${(currentApp?.department || profile?.department) === d ? 'selected' : ''}>${escapeHtml(d)}</option>`)
      .join('');
    const yearOptions = CLUB_OPTIONS.academicYears
      .map((y) => `<option value="${escapeHtml(y)}" ${(currentApp?.academicYear || profile?.academicYear) === y ? 'selected' : ''}>${escapeHtml(y)}</option>`)
      .join('');
    const intOptions = CLUB_OPTIONS.interests
      .map((i) => `<option value="${escapeHtml(i)}" ${(currentApp?.primaryInterest || profile?.primaryInterest) === i ? 'selected' : ''}>${escapeHtml(i)}</option>`)
      .join('');

    profileEl.innerHTML = `
      <form id="sd-profile-form" class="sd-grid-form">
        <div class="field">
          <label for="sd-name">Full Name</label>
          <input id="sd-name" name="displayName" type="text" value="${escapeHtml(profile?.displayName || user.displayName || '')}" required />
        </div>
        <div class="field">
          <label>University Email</label>
          <input type="email" value="${escapeHtml(user.email || '')}" disabled />
        </div>
        <div class="field">
          <label>College Roll Number / Student ID</label>
          <input type="text" value="${escapeHtml(currentApp?.studentId || 'Not submitted yet')}" disabled />
        </div>
        <div class="field">
          <label for="sd-dept">Department</label>
          <select id="sd-dept" name="department"><option value="">Select department</option>${deptOptions}</select>
        </div>
        <div class="field">
          <label for="sd-year">Academic Year</label>
          <select id="sd-year" name="academicYear"><option value="">Select year</option>${yearOptions}</select>
        </div>
        <div class="field">
          <label for="sd-interest">Primary Interest</label>
          <select id="sd-interest" name="primaryInterest"><option value="">Select interest</option>${intOptions}</select>
        </div>
        <div class="sd-form-actions">
          <button type="submit" class="btn btn-outline-sm">Save Profile</button>
          <span class="mono text-muted">${user.emailVerified ? 'EMAIL VERIFIED ✓' : 'EMAIL NOT VERIFIED'}</span>
        </div>
      </form>`;

    document.getElementById('sd-profile-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await updateOwnProfile({
          displayName: f.elements.displayName.value,
          department: f.elements.department.value || null,
          academicYear: f.elements.academicYear.value || null,
          primaryInterest: f.elements.primaryInterest.value || null
        });
        showToast('Profile updated.');
      } catch (err) {
        showToast(friendlyFirebaseError(err));
      }
    });
  }

  // Membership Status card
  const memEl = document.getElementById('sd-membership-view');
  if (memEl) {
    const status = currentApp?.status || 'none';
    const adminNote = isAdmin
      ? `<p class="mono pill pill-cyan" style="margin-bottom:0.75rem">ACTIVE ADMIN ACCESS ENABLED</p>`
      : '';
    const feedback =
      status === 'rejected' && currentApp?.rejectionReason
        ? `<p class="sd-feedback"><strong>Admin feedback:</strong> ${escapeHtml(currentApp.rejectionReason)}</p>`
        : '';
    const cta =
      status === 'none'
        ? `<button type="button" class="btn btn-liquid btn-sm" id="sd-apply-btn">Submit Application</button>`
        : status === 'rejected'
        ? `<button type="button" class="btn btn-liquid btn-sm" id="sd-resubmit-btn">Revise &amp; Resubmit</button>`
        : '';

    memEl.innerHTML = `
      ${adminNote}
      <div class="sd-status-line">
        ${status === 'none' ? '<span class="status-pill status-none">Not Applied</span>' : statusBadgeHtml(status)}
        <p>${escapeHtml(getMembershipStatusCopy(status))}</p>
      </div>
      ${feedback}
      ${cta}`;

    document.getElementById('sd-apply-btn')?.addEventListener('click', () => {
      closeModalById('portal-modal');
      openMembershipModal({});
    });
    document.getElementById('sd-resubmit-btn')?.addEventListener('click', () => {
      closeModalById('portal-modal');
      openMembershipModal({ resubmit: true });
    });
  }

  // Application Details & Review History
  const appEl = document.getElementById('sd-application-view');
  if (appEl) {
    if (!currentApp) {
      appEl.innerHTML = `<p class="text-muted">No application submitted yet.</p>`;
    } else {
      const reviewsHtml = currentReviews.length
        ? `<div class="sd-reviews"><h4>Review History</h4>${currentReviews
            .map(
              (r) => `
            <div class="review-item">
              <div class="review-meta">${statusBadgeHtml(r.decision)} <span class="mono">${escapeHtml(formatTimestamp(r.createdAt))}</span></div>
              ${r.reason ? `<p>${escapeHtml(r.reason)}</p>` : ''}
            </div>`
            )
            .join('')}</div>`
        : '';
      appEl.innerHTML = `
        <dl class="pm-specs sd-specs">
          <div><dt>Full Name</dt><dd>${escapeHtml(currentApp.fullName)}</dd></div>
          <div><dt>Student ID</dt><dd>${escapeHtml(currentApp.studentId)} ${currentApp.studentIdVerified ? '✓' : '(Unverified)'}</dd></div>
          <div><dt>Department</dt><dd>${escapeHtml(currentApp.department)}</dd></div>
          <div><dt>Year</dt><dd>${escapeHtml(currentApp.academicYear)}</dd></div>
          <div><dt>Interest</dt><dd>${escapeHtml(currentApp.primaryInterest)}</dd></div>
          <div><dt>Submitted</dt><dd>${escapeHtml(formatTimestamp(currentApp.submittedAt))}</dd></div>
        </dl>
        ${reviewsHtml}`;
    }
  }

  // My Event Registrations
  const regsEl = document.getElementById('sd-registrations-list');
  if (regsEl) {
    if (!currentMyRegs.length) {
      regsEl.innerHTML = `<p class="text-muted">You have not registered for any events yet.</p>`;
    } else {
      regsEl.innerHTML = currentMyRegs
        .map(
          (r) => `
        <div class="sd-list-row">
          <div>
            <strong>${escapeHtml(r.eventTitle || r.eventId)}</strong>
            <span class="mono text-muted">${escapeHtml(formatTimestamp(r.registeredAt))}</span>
          </div>
          <span class="status-pill status-${r.status === 'registered' ? 'approved' : 'pending'}">${escapeHtml(r.status)}</span>
        </div>`
        )
        .join('');
    }
  }

  // Member-Only Resources
  const resEl = document.getElementById('sd-resources-list');
  if (resEl) {
    if (currentApp?.status !== 'approved' && !isAdmin) {
      resEl.innerHTML = `<p class="text-muted">🔒 Member-only resources unlock once your membership application is approved.</p>`;
    } else if (!memberResources.length) {
      resEl.innerHTML = `<p class="text-muted">No published member resources yet. Admins can add links from the Admin Panel.</p>`;
    } else {
      resEl.innerHTML = memberResources
        .map((r) => {
          const href = safeExternalUrl(r.url);
          return `
            <div class="sd-list-row">
              <div>
                <span class="mono pill pill-blue">${escapeHtml(r.category)}</span>
                <strong>${escapeHtml(r.title)}</strong>
                <p class="text-muted">${escapeHtml(r.description)}</p>
              </div>
              ${href ? `<a class="btn btn-outline-sm" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">Open ↗</a>` : ''}
            </div>`;
        })
        .join('');
    }
  }
}

/* --------------------------------------------------------------------------
   6. Equal-Permission Admin Panel
   -------------------------------------------------------------------------- */
async function renderAdminPanel() {
  const { isAdmin } = getAuthState();
  const body = document.getElementById('admin-panel-body');
  if (!body || !isAdmin || !db) return;

  body.innerHTML = `<p class="mono text-muted">Loading ${escapeHtml(activeAdminTab)}...</p>`;

  try {
    if (activeAdminTab === 'applications') await renderAdminApplications(body);
    else if (activeAdminTab === 'events') await renderAdminEvents(body);
    else if (activeAdminTab === 'projects') await renderAdminProjects(body);
    else if (activeAdminTab === 'announcements') await renderAdminAnnouncements(body);
    else if (activeAdminTab === 'resources') await renderAdminResources(body);
  } catch (err) {
    body.innerHTML = `<p class="form-error">${escapeHtml(friendlyFirebaseError(err))}</p>`;
  }
}

async function renderAdminApplications(container) {
  const q =
    activeAdminAppFilter === 'all'
      ? query(collection(db, 'membershipApplications'), orderBy('submittedAt', 'desc'))
      : query(
          collection(db, 'membershipApplications'),
          where('status', '==', activeAdminAppFilter),
          orderBy('submittedAt', 'desc')
        );
  const snap = await getDocs(q);
  const apps = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

  container.innerHTML = `
    <div class="admin-toolbar">
      ${['all', 'pending', 'approved', 'rejected']
        .map(
          (f) =>
            `<button type="button" class="filter-tab ${activeAdminAppFilter === f ? 'is-active' : ''}" data-admin-app-filter="${f}">${f}</button>`
        )
        .join('')}
    </div>
    ${
      apps.length
        ? apps
            .map(
              (a) => `
          <article class="admin-item glass-card">
            <div class="admin-item-head">
              <div>
                <strong>${escapeHtml(a.fullName)}</strong>
                <span class="mono text-muted">${escapeHtml(a.email)} · ID: ${escapeHtml(a.studentId)}</span>
              </div>
              ${statusBadgeHtml(a.status)}
            </div>
            <p class="mono text-muted">${escapeHtml(a.department)} · ${escapeHtml(a.academicYear)} · ${escapeHtml(a.primaryInterest)}</p>
            ${a.rejectionReason ? `<p class="sd-feedback">Reason: ${escapeHtml(a.rejectionReason)}</p>` : ''}
            <div class="admin-item-controls">
              <label class="admin-check">
                <input type="checkbox" data-verify-id="${escapeHtml(a.uid)}" ${a.studentIdVerified ? 'checked' : ''} />
                <span>Roll number verified</span>
              </label>
              <input type="text" class="admin-reason-input" data-reason-for="${escapeHtml(a.uid)}" placeholder="Optional rejection reason" maxlength="500" value="${escapeHtml(a.rejectionReason || '')}" />
              <div class="admin-btn-group">
                <button type="button" class="btn btn-outline-sm" data-app-decision="approved" data-app-uid="${escapeHtml(a.uid)}">Approve</button>
                <button type="button" class="btn btn-outline-sm danger-btn" data-app-decision="rejected" data-app-uid="${escapeHtml(a.uid)}">Reject &amp; Release ID</button>
                <button type="button" class="btn btn-outline-sm" data-view-reviews="${escapeHtml(a.uid)}">History</button>
              </div>
            </div>
            <div class="admin-review-drawer" id="rev-drawer-${escapeHtml(a.uid)}" hidden></div>
          </article>`
            )
            .join('')
        : `<p class="text-muted">No ${escapeHtml(activeAdminAppFilter)} applications found.</p>`
    }`;

  container.querySelectorAll('[data-admin-app-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeAdminAppFilter = btn.dataset.adminAppFilter;
      renderAdminPanel();
    });
  });

  container.querySelectorAll('[data-app-decision]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const uid = btn.dataset.appUid;
      const decision = btn.dataset.appDecision;
      const verified = !!container.querySelector(`[data-verify-id="${uid}"]`)?.checked;
      if (decision === 'approved' && !verified) {
        window.alert('Verify the student's college roll number before approving this application.');
        return;
      }
      const reasonInput = container.querySelector(`[data-reason-for="${uid}"]`);
      const reason = decision === 'rejected' ? reasonInput?.value.trim() || null : null;
      await processAdminDecision(uid, decision, verified, reason);
    });
  });

  container.querySelectorAll('[data-view-reviews]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const uid = btn.dataset.viewReviews;
      const drawer = container.querySelector(`#rev-drawer-${uid}`);
      if (!drawer) return;
      if (!drawer.hidden) {
        drawer.hidden = true;
        return;
      }
      const revSnap = await getDocs(
        query(collection(db, 'membershipApplications', uid, 'reviews'), orderBy('createdAt', 'desc'))
      );
      drawer.innerHTML = revSnap.docs.length
        ? revSnap.docs
            .map((d) => {
              const r = d.data();
              return `<div class="review-item"><span class="mono">${escapeHtml(r.decision)} · ${escapeHtml(formatTimestamp(r.createdAt))} · Admin ${escapeHtml((r.adminUid || '').slice(0, 6))}…</span>${r.reason ? `<p>${escapeHtml(r.reason)}</p>` : ''}</div>`;
            })
            .join('')
        : `<p class="text-muted">No reviews recorded yet.</p>`;
      drawer.hidden = false;
    });
  });
}

async function processAdminDecision(uid, decision, verified, reason) {
  const { user: adminUser } = getAuthState();
  if (!adminUser || !db) return;

  const appRef = doc(db, 'membershipApplications', uid);
  const reviewRef = doc(collection(db, 'membershipApplications', uid, 'reviews'));

  try {
    await runTransaction(db, async (tx) => {
      const appSnap = await tx.get(appRef);
      if (!appSnap.exists()) throw new Error('Application not found.');
      const appData = appSnap.data();
      const normId = appData.normalizedStudentId;
      const claimRef = normId ? doc(db, 'studentIdClaims', normId) : null;
      const claimSnap = claimRef ? await tx.get(claimRef) : null;

      tx.update(appRef, {
        status: decision,
        studentIdVerified: decision === 'rejected' ? false : verified,
        rejectionReason: reason,
        reviewedBy: adminUser.uid,
        reviewedAt: serverTimestamp(),
        lastReviewId: reviewRef.id,
        updatedAt: serverTimestamp()
      });

      tx.set(reviewRef, {
        decision,
        adminUid: adminUser.uid,
        adminEmail: adminUser.email || null,
        reason,
        studentIdVerified: decision === 'rejected' ? false : verified,
        normalizedStudentId: normId || null,
        createdAt: serverTimestamp()
      });

      if (claimRef && claimSnap?.exists() && claimSnap.data().uid === uid) {
        if (decision === 'rejected') {
          // Admin releases claim on rejection so the ID can be corrected or reclaimed
          tx.delete(claimRef);
        } else {
          tx.update(claimRef, {
            verified,
            status: 'active',
            verifiedBy: adminUser.uid,
            verifiedAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
        }
      }
    });

    showToast(`Application ${decision}${decision === 'rejected' ? ' and student ID claim released' : ''}.`);
    await renderAdminPanel();
  } catch (err) {
    showToast(friendlyFirebaseError(err));
  }
}

async function renderAdminEvents(container) {
  const snap = await getDocs(query(collection(db, 'events'), orderBy('updatedAt', 'desc')));
  const events = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

  container.innerHTML = `
    <form id="admin-event-form" class="admin-create-form glass-card">
      <h4>Create Event</h4>
      <div class="sd-grid-form">
        <input name="title" placeholder="Event title" required maxlength="120" />
        <select name="category">
          <option>WORKSHOP</option><option>HACKATHON</option><option>STUDIO LAB</option><option>SHOWCASE</option><option>MEETUP</option>
        </select>
        <input name="dateLabel" placeholder="Date label (e.g. Oct 12)" required maxlength="80" />
        <input name="venue" placeholder="Venue / Room" required maxlength="120" />
      </div>
      <textarea name="description" rows="2" placeholder="Event description" required maxlength="1200"></textarea>
      <div class="admin-item-controls">
        <label class="admin-check"><input type="checkbox" name="memberOnly" /><span>Member-only</span></label>
        <label class="admin-check"><input type="checkbox" name="registrationOpen" checked /><span>Registration open</span></label>
        <label class="admin-check"><input type="checkbox" name="published" /><span>Publish immediately</span></label>
        <button type="submit" class="btn btn-liquid btn-sm">Add Event</button>
      </div>
    </form>
    ${events
      .map(
        (ev) => `
      <article class="admin-item glass-card">
        <div class="admin-item-head">
          <div><strong>${escapeHtml(ev.title)}</strong> <span class="mono text-muted">${escapeHtml(ev.category)} · ${escapeHtml(ev.dateLabel)}</span></div>
          <span class="status-pill ${ev.published ? 'status-approved' : 'status-none'}">${ev.published ? 'Published' : 'Draft'}</span>
        </div>
        <div class="admin-btn-group">
          <button type="button" class="btn btn-outline-sm" data-ev-toggle="${escapeHtml(ev.id)}" data-ev-field="published" data-ev-val="${!ev.published}">${ev.published ? 'Unpublish' : 'Publish'}</button>
          <button type="button" class="btn btn-outline-sm" data-ev-toggle="${escapeHtml(ev.id)}" data-ev-field="registrationOpen" data-ev-val="${!ev.registrationOpen}">${ev.registrationOpen ? 'Close Reg' : 'Open Reg'}</button>
          <button type="button" class="btn btn-outline-sm" data-ev-regs="${escapeHtml(ev.id)}">View Registrations</button>
        </div>
        <div class="admin-review-drawer" id="ev-regs-${escapeHtml(ev.id)}" hidden></div>
      </article>`
      )
      .join('')}`;

  document.getElementById('admin-event-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const { user } = getAuthState();
    await addDoc(collection(db, 'events'), {
      title: f.title.value.trim(),
      category: f.category.value,
      dateLabel: f.dateLabel.value.trim(),
      venue: f.venue.value.trim(),
      description: f.description.value.trim(),
      memberOnly: f.memberOnly.checked,
      registrationOpen: f.registrationOpen.checked,
      published: f.published.checked,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    showToast('Event created.');
    await loadPublicContent();
    renderAdminPanel();
  });

  container.querySelectorAll('[data-ev-toggle]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.evToggle;
      const field = btn.dataset.evField;
      const val = btn.dataset.evVal === 'true';
      await updateDoc(doc(db, 'events', id), { [field]: val, updatedAt: serverTimestamp() });
      showToast('Event updated.');
      await loadPublicContent();
      renderAdminPanel();
    });
  });

  container.querySelectorAll('[data-ev-regs]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.evRegs;
      const drawer = container.querySelector(`#ev-regs-${id}`);
      if (!drawer) return;
      if (!drawer.hidden) { drawer.hidden = true; return; }
      const regSnap = await getDocs(
        query(collection(db, 'eventRegistrations'), where('eventId', '==', id), orderBy('registeredAt', 'desc'))
      );
      drawer.innerHTML = regSnap.docs.length
        ? regSnap.docs
            .map((d) => {
              const r = d.data();
              return `<div class="review-item"><span class="mono">${escapeHtml(r.studentName || r.uid)} · ${escapeHtml(r.studentEmail || '')} · ${escapeHtml(r.status)}</span></div>`;
            })
            .join('')
        : `<p class="text-muted">No registrations yet.</p>`;
      drawer.hidden = false;
    });
  });
}

async function renderAdminProjects(container) {
  const snap = await getDocs(query(collection(db, 'projects'), orderBy('updatedAt', 'desc')));
  const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const imgOptions = CLUB_OPTIONS.localImages
    .map((img) => `<option value="${escapeHtml(img.value)}">${escapeHtml(img.label)}</option>`)
    .join('');

  container.innerHTML = `
    <form id="admin-project-form" class="admin-create-form glass-card">
      <h4>Add Project</h4>
      <div class="sd-grid-form">
        <input name="title" placeholder="Project title" required maxlength="120" />
        <input name="badge" placeholder="Badge (e.g. VR · UNITY)" required maxlength="50" />
        <input name="technologies" placeholder="Technologies used" required maxlength="160" />
        <select name="imagePath">${imgOptions}</select>
        <input name="teamLabel" placeholder="Team label (optional)" maxlength="120" />
        <input name="projectUrl" type="url" placeholder="https://... (optional)" />
      </div>
      <textarea name="description" rows="2" placeholder="Project description" required maxlength="1000"></textarea>
      <div class="admin-item-controls">
        <label class="admin-check"><input type="checkbox" name="categoryVr" checked /><span>VR</span></label>
        <label class="admin-check"><input type="checkbox" name="categoryAr" /><span>AR</span></label>
        <label class="admin-check"><input type="checkbox" name="categoryMr" /><span>MR</span></label>
        <label class="admin-check"><input type="checkbox" name="category3d" /><span>3D</span></label>
        <label class="admin-check"><input type="checkbox" name="published" /><span>Publish</span></label>
        <button type="submit" class="btn btn-liquid btn-sm">Save Project</button>
      </div>
    </form>
    ${items
      .map(
        (p) => `
      <article class="admin-item glass-card">
        <div class="admin-item-head">
          <div><strong>${escapeHtml(p.title)}</strong> <span class="mono text-muted">${escapeHtml(p.badge)}</span></div>
          <span class="status-pill ${p.published ? 'status-approved' : 'status-none'}">${p.published ? 'Published' : 'Draft'}</span>
        </div>
        <button type="button" class="btn btn-outline-sm" data-proj-pub="${escapeHtml(p.id)}" data-proj-val="${!p.published}">${p.published ? 'Unpublish' : 'Publish'}</button>
      </article>`
      )
      .join('')}`;

  document.getElementById('admin-project-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const { user } = getAuthState();
    const cats = [];
    if (f.categoryVr.checked) cats.push('vr');
    if (f.categoryAr.checked) cats.push('ar');
    if (f.categoryMr.checked) cats.push('mr');
    if (f.category3d.checked) cats.push('3d');
    await addDoc(collection(db, 'projects'), {
      title: f.title.value.trim(),
      badge: f.badge.value.trim(),
      description: f.description.value.trim(),
      technologies: f.technologies.value.trim(),
      teamLabel: f.teamLabel.value.trim() || null,
      targetPlatform: 'Meta Quest',
      projectUrl: f.projectUrl.value.trim() || '',
      imagePath: f.imagePath.value,
      category: cats.length ? cats : ['vr'],
      published: f.published.checked,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    showToast('Project saved.');
    await loadPublicContent();
    renderAdminPanel();
  });

  container.querySelectorAll('[data-proj-pub]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await updateDoc(doc(db, 'projects', btn.dataset.projPub), {
        published: btn.dataset.projVal === 'true',
        updatedAt: serverTimestamp()
      });
      showToast('Project updated.');
      await loadPublicContent();
      renderAdminPanel();
    });
  });
}

async function renderAdminAnnouncements(container) {
  const snap = await getDocs(query(collection(db, 'announcements'), orderBy('updatedAt', 'desc')));
  const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

  container.innerHTML = `
    <form id="admin-ann-form" class="admin-create-form glass-card">
      <h4>Create Announcement</h4>
      <input name="title" placeholder="Headline" required maxlength="120" />
      <textarea name="message" rows="2" placeholder="Announcement message" required maxlength="1500"></textarea>
      <div class="admin-item-controls">
        <label class="admin-check"><input type="checkbox" name="published" /><span>Publish immediately</span></label>
        <button type="submit" class="btn btn-liquid btn-sm">Save Announcement</button>
      </div>
    </form>
    ${items
      .map(
        (a) => `
      <article class="admin-item glass-card">
        <div class="admin-item-head">
          <div><strong>${escapeHtml(a.title)}</strong><p class="text-muted">${escapeHtml(a.message)}</p></div>
          <span class="status-pill ${a.published ? 'status-approved' : 'status-none'}">${a.published ? 'Published' : 'Draft'}</span>
        </div>
        <button type="button" class="btn btn-outline-sm" data-ann-pub="${escapeHtml(a.id)}" data-ann-val="${!a.published}">${a.published ? 'Unpublish' : 'Publish'}</button>
      </article>`
      )
      .join('')}`;

  document.getElementById('admin-ann-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const { user } = getAuthState();
    await addDoc(collection(db, 'announcements'), {
      title: f.title.value.trim(),
      message: f.message.value.trim(),
      published: f.published.checked,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    showToast('Announcement saved.');
    await loadPublicContent();
    renderAdminPanel();
  });

  container.querySelectorAll('[data-ann-pub]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await updateDoc(doc(db, 'announcements', btn.dataset.annPub), {
        published: btn.dataset.annVal === 'true',
        updatedAt: serverTimestamp()
      });
      showToast('Announcement updated.');
      await loadPublicContent();
      renderAdminPanel();
    });
  });
}

async function renderAdminResources(container) {
  const snap = await getDocs(query(collection(db, 'resources'), orderBy('updatedAt', 'desc')));
  const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

  container.innerHTML = `
    <form id="admin-res-form" class="admin-create-form glass-card">
      <h4>Add Member-Only Resource</h4>
      <div class="sd-grid-form">
        <input name="title" placeholder="Resource title" required maxlength="120" />
        <select name="category">
          <option>Tutorial</option><option>Workshop Notes</option><option>Recording</option><option>Project Docs</option><option>Announcement</option><option>External Link</option>
        </select>
        <input name="url" type="url" placeholder="https://... external link" required />
      </div>
      <textarea name="description" rows="2" placeholder="Short description" required maxlength="600"></textarea>
      <div class="admin-item-controls">
        <label class="admin-check"><input type="checkbox" name="published" checked /><span>Publish for members</span></label>
        <button type="submit" class="btn btn-liquid btn-sm">Save Resource</button>
      </div>
    </form>
    ${items
      .map(
        (r) => `
      <article class="admin-item glass-card">
        <div class="admin-item-head">
          <div><strong>${escapeHtml(r.title)}</strong> <span class="mono text-muted">${escapeHtml(r.category)}</span></div>
          <span class="status-pill ${r.published ? 'status-approved' : 'status-none'}">${r.published ? 'Published' : 'Draft'}</span>
        </div>
        <button type="button" class="btn btn-outline-sm" data-res-pub="${escapeHtml(r.id)}" data-res-val="${!r.published}">${r.published ? 'Unpublish' : 'Publish'}</button>
      </article>`
      )
      .join('')}`;

  document.getElementById('admin-res-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const { user } = getAuthState();
    await addDoc(collection(db, 'resources'), {
      title: f.title.value.trim(),
      category: f.category.value,
      url: f.url.value.trim(),
      description: f.description.value.trim(),
      published: f.published.checked,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    showToast('Member resource saved.');
    await loadStudentData(user);
    renderAdminPanel();
  });

  container.querySelectorAll('[data-res-pub]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await updateDoc(doc(db, 'resources', btn.dataset.resPub), {
        published: btn.dataset.resVal === 'true',
        updatedAt: serverTimestamp()
      });
      showToast('Resource updated.');
      renderAdminPanel();
    });
  });
}

function wirePortalModal() {
  wireModalBasics('portal-modal');

  document.querySelectorAll('[data-portal-tab]').forEach((tab) => {
    tab.addEventListener('click', () => switchPortalView(tab.dataset.portalTab));
  });

  document.querySelectorAll('[data-admin-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      activeAdminTab = tab.dataset.adminTab;
      document.querySelectorAll('[data-admin-tab]').forEach((t) => {
        t.classList.toggle('is-active', t === tab);
        t.setAttribute('aria-selected', String(t === tab));
      });
      renderAdminPanel();
    });
  });

  document.getElementById('portal-signout-btn')?.addEventListener('click', async () => {
    await signOutUser();
    clearPrivateState();
    closeModalById('portal-modal');
    showToast('Signed out safely.');
  });

  document.getElementById('nav-portal-btn')?.addEventListener('click', () => {
    const { user } = getAuthState();
    if (user) openPortalModal('student');
    else openAuthModal('login');
  });

  document.getElementById('mobile-portal-btn')?.addEventListener('click', () => {
    const { user } = getAuthState();
    if (user) openPortalModal('student');
    else openAuthModal('login');
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      ['auth-modal', 'join-modal', 'portal-modal'].forEach((id) => {
        const m = document.getElementById(id);
        if (m?.classList.contains('is-open')) closeModalById(id);
      });
    }
  });
}

/* --------------------------------------------------------------------------
   7. Auth State -> Navbar & Live UI Sync
   -------------------------------------------------------------------------- */
function updateNavAuthUI(state) {
  const navBtn = document.getElementById('nav-portal-btn');
  const mobileBtn = document.getElementById('mobile-portal-btn');
  const nameBadge = state.user
    ? (state.isAdmin ? 'Admin Portal' : (state.profile?.displayName || state.user.displayName || 'Dashboard').split(' ')[0])
    : 'Sign In';

  if (navBtn) navBtn.textContent = nameBadge;
  if (mobileBtn) mobileBtn.textContent = state.user ? `${nameBadge} (${state.isAdmin ? 'Admin' : 'Student'})` : 'Student Sign In';
}

/* --------------------------------------------------------------------------
   Boot Portal Module
   -------------------------------------------------------------------------- */
function boot() {
  wireAuthModal();
  wireMembershipModal();
  wirePortalModal();

  subscribeAuth(async (state) => {
    updateNavAuthUI(state);
    if (!state.user) {
      clearPrivateState();
      if (publicEvents.length) renderPublicEvents();
      return;
    }
    await loadStudentData(state.user);
    if (publicEvents.length) renderPublicEvents();
    const portalModal = document.getElementById('portal-modal');
    if (portalModal?.classList.contains('is-open')) {
      renderStudentDashboard();
      const adminTabBtn = document.getElementById('portal-tab-admin');
      if (adminTabBtn) adminTabBtn.hidden = !state.isAdmin;
    }
  });

  initAuth();
  loadPublicContent();
}

boot();
