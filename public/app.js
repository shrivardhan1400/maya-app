/* ==========================================================================
   AR/VR MAYA CLUB — INTERACTIVE MOTION & UI ENGINE (ADVANCED UPGRADE)
   Zero-dependency vanilla JS:
   1. Organic liquid metaball canvas + depth particles (pauses when hidden)
   2. Reactive cursor with contextual micro-labels + magnetic CTAs
   3. Multi-plane 3D hero stage with dynamic directional lighting & switcher
   4. Specular card spotlights, tilted cards, scroll-linked parallax
   5. Staggered reveal choreography, active nav spy, scroll progress rail
   6. Interactive Project Quick-View Lightbox + prev/next navigation
   7. Accessible Membership Preview modal (event context aware, no backend)
   8. Copy-to-clipboard feedback & toast notifications
   ========================================================================== */

(() => {
  'use strict';

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isFinePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  /* Project metadata for interactive quick-view lightbox */
  const PROJECTS = [
    {
      id: 0,
      slot: '[Project Slot 01]',
      badge: 'VR · UNREAL 5',
      title: 'Liquid Horizon Realm',
      desc: 'An atmospheric virtual exploration scene pairing floating obsidian monoliths with real-time ribbon shaders, reflective dark water planes, and spatial audio ambience. Ready to swap with your club’s published build and trailer.',
      stack: 'Unreal Engine 5 · Niagara · Lumen',
      target: 'PCVR / Meta Quest Link',
      team: '[Editable Student Team]',
      img: 'assets/vr-world-1.jpg',
      alt: 'Surreal 3D virtual world featuring floating obsidian monoliths and luminous electric blue and purple liquid energy ribbons'
    },
    {
      id: 1,
      slot: '[Project Slot 02]',
      badge: 'AR / MR · UNITY',
      title: 'Spatial Terrain Tabletop',
      desc: 'Interactive mixed reality topography visualizer letting students pinch, rotate, and inspect layered 3D maps anchored in room-scale passthrough. Ideal for architecture, GIS, and campus hackathon showcases.',
      stack: 'Unity 6 · OpenXR · AR Foundation',
      target: 'Meta Quest 3 / 3S Passthrough',
      team: '[Editable Student Team]',
      img: 'assets/ar-environment.jpg',
      alt: 'Holographic augmented reality terrain and wireframe spatial panels hovering in a dark studio'
    },
    {
      id: 2,
      slot: '[Project Slot 03]',
      badge: '3D · BLENDER',
      title: 'Chrome Fluid Pavilion',
      desc: 'A procedural virtual sculpture gallery crafted in Blender featuring iridescent liquid chrome metaball forms, caustic floor reflections, and baked lighting prepared for smooth 90Hz headset or web viewing.',
      stack: 'Blender · Geometry Nodes · glTF',
      target: 'Standalone VR & WebXR',
      team: '[Editable Student Team]',
      img: 'assets/vr-world-2.jpg',
      alt: 'Dark curved virtual exhibition dome featuring a floating iridescent liquid chrome metaball sculpture'
    },
    {
      id: 3,
      slot: '[Project Slot 04]',
      badge: 'MR · INTERACTION',
      title: 'Haptic Gesture Sandbox',
      desc: 'A reusable interaction toolkit experimenting with physics-driven grabs, TruTouch variable haptic pulses, and seamless hand-to-controller switching for student prototypes.',
      stack: 'Unity · XR Interaction Toolkit',
      target: 'Meta Quest Touch Plus',
      team: '[Editable Student Team]',
      img: 'assets/vr-controllers.jpg',
      alt: 'Floating pair of sleek ringless 6DoF VR motion controllers with electric blue and purple rim light'
    }
  ];

  /* Shared toast helper */
  let toastTimer = null;
  function showToast(message) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 2800);
  }

  /* ------------------------------------------------------------------------
     1. Liquid Metaball Canvas + Floating Spatial Dust Particles
     ------------------------------------------------------------------------ */
  function initLiquidCanvas() {
    if (prefersReducedMotion) return;
    const canvas = document.getElementById('liquid-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    let rafId = null;
    let isRunning = true;

    const pointer = { x: 0.5, y: 0.35, tx: 0.5, ty: 0.35, vx: 0, vy: 0 };

    const blobs = [
      { x: 0.2, y: 0.26, vx: 0.00018, vy: 0.00014, rx: 0.38, ry: 0.31, phase: 0.4, color: '56, 189, 248', alpha: 0.24 },
      { x: 0.8, y: 0.22, vx: -0.00015, vy: 0.00018, rx: 0.42, ry: 0.36, phase: 1.9, color: '139, 92, 246', alpha: 0.24 },
      { x: 0.52, y: 0.72, vx: 0.00014, vy: -0.00013, rx: 0.39, ry: 0.32, phase: 3.1, color: '79, 141, 255', alpha: 0.17 },
      { x: 0.84, y: 0.8, vx: -0.00013, vy: -0.00015, rx: 0.34, ry: 0.29, phase: 4.7, color: '168, 85, 247', alpha: 0.16 }
    ];

    const particleCount = window.innerWidth < 768 ? 18 : 34;
    const particles = Array.from({ length: particleCount }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.8 + Math.random() * 1.8,
      speed: 0.00014 + Math.random() * 0.00028,
      drift: (Math.random() - 0.5) * 0.00012,
      alpha: 0.16 + Math.random() * 0.34,
      hue: Math.random() > 0.45 ? '56, 189, 248' : '168, 85, 247'
    }));

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    resize();
    window.addEventListener('resize', resize, { passive: true });

    window.addEventListener('pointermove', (e) => {
      const nx = e.clientX / Math.max(width, 1);
      const ny = e.clientY / Math.max(height, 1);
      pointer.vx = nx - pointer.tx;
      pointer.vy = ny - pointer.ty;
      pointer.tx = nx;
      pointer.ty = ny;
    }, { passive: true });

    let time = 0;
    function frame() {
      if (!isRunning) return;
      time += 0.008;
      pointer.x += (pointer.tx - pointer.x) * 0.055;
      pointer.y += (pointer.ty - pointer.y) * 0.055;

      const scrollShift = (window.scrollY / Math.max(document.body.scrollHeight, 1)) * 0.14;

      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'screen';

      const baseDim = Math.max(width, height);

      blobs.forEach((b, i) => {
        b.x += b.vx + Math.sin(time + b.phase) * 0.00024;
        b.y += b.vy + Math.cos(time * 0.85 + b.phase) * 0.00024;

        if (b.x < -0.12 || b.x > 1.12) b.vx *= -1;
        if (b.y < -0.12 || b.y > 1.12) b.vy *= -1;

        const pullX = (pointer.x - b.x) * (0.07 + i * 0.015);
        const pullY = (pointer.y - b.y) * 0.08;
        const cx = (b.x + pullX) * width;
        const cy = (b.y + pullY - scrollShift * (i % 2 === 0 ? 1 : -0.6)) * height;
        const radius = b.rx * baseDim * (1 + Math.sin(time * 1.1 + b.phase) * 0.08);

        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
        grad.addColorStop(0, `rgba(${b.color}, ${b.alpha})`);
        grad.addColorStop(0.45, `rgba(${b.color}, ${b.alpha * 0.36})`);
        grad.addColorStop(1, `rgba(${b.color}, 0)`);

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fill();
      });

      // Soft reactive pointer aura
      const px = pointer.x * width;
      const py = pointer.y * height;
      const pr = baseDim * 0.24;
      const pGrad = ctx.createRadialGradient(px, py, 0, px, py, pr);
      pGrad.addColorStop(0, 'rgba(56, 189, 248, 0.16)');
      pGrad.addColorStop(0.48, 'rgba(139, 92, 246, 0.08)');
      pGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = pGrad;
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();

      // Subtle floating spatial dust particles
      ctx.globalCompositeOperation = 'lighter';
      particles.forEach((p) => {
        p.y -= p.speed;
        p.x += p.drift;
        if (p.y < -0.02) {
          p.y = 1.02;
          p.x = Math.random();
        }
        if (p.x < -0.02) p.x = 1.02;
        if (p.x > 1.02) p.x = -0.02;

        const sx = (p.x + (pointer.x - 0.5) * -0.025) * width;
        const sy = (p.y + (pointer.y - 0.5) * -0.02) * height;
        ctx.fillStyle = `rgba(${p.hue}, ${p.alpha})`;
        ctx.beginPath();
        ctx.arc(sx, sy, p.r, 0, Math.PI * 2);
        ctx.fill();
      });

      ctx.globalCompositeOperation = 'source-over';
      rafId = requestAnimationFrame(frame);
    }

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        isRunning = false;
        if (rafId) cancelAnimationFrame(rafId);
      } else {
        isRunning = true;
        rafId = requestAnimationFrame(frame);
      }
    });

    rafId = requestAnimationFrame(frame);
  }

  /* ------------------------------------------------------------------------
     2. Custom Reactive Cursor with Contextual Micro-Labels
     ------------------------------------------------------------------------ */
  function initCursor() {
    if (prefersReducedMotion || !isFinePointer) return;
    const dot = document.getElementById('cursor-dot');
    const ring = document.getElementById('cursor-ring');
    const label = document.getElementById('cursor-label');
    if (!dot || !ring) return;

    document.body.classList.add('has-cursor');
    let rx = window.innerWidth / 2;
    let ry = window.innerHeight / 2;
    let tx = rx;
    let ty = ry;

    window.addEventListener('pointermove', (e) => {
      tx = e.clientX;
      ty = e.clientY;
      dot.style.left = `${tx}px`;
      dot.style.top = `${ty}px`;
    }, { passive: true });

    function loop() {
      rx += (tx - rx) * 0.16;
      ry += (ty - ry) * 0.16;
      ring.style.left = `${rx}px`;
      ring.style.top = `${ry}px`;
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);

    document.addEventListener('mouseover', (e) => {
      const labeled = e.target.closest('[data-cursor]');
      if (labeled && label) {
        label.textContent = labeled.dataset.cursor;
        document.body.classList.add('cursor-label-active');
        document.body.classList.remove('cursor-hover');
        return;
      }
      if (e.target.closest('a, button, [role="tab"], .tilt-card')) {
        document.body.classList.add('cursor-hover');
      }
    });

    document.addEventListener('mouseout', (e) => {
      if (e.target.closest('[data-cursor]')) {
        document.body.classList.remove('cursor-label-active');
      }
      if (e.target.closest('a, button, [role="tab"], .tilt-card')) {
        document.body.classList.remove('cursor-hover');
      }
    });
  }

  /* ------------------------------------------------------------------------
     3. Magnetic CTA Buttons
     ------------------------------------------------------------------------ */
  function initMagneticButtons() {
    if (prefersReducedMotion || !isFinePointer) return;
    document.querySelectorAll('.btn-liquid, .btn-ghost').forEach((btn) => {
      btn.addEventListener('pointermove', (e) => {
        const rect = btn.getBoundingClientRect();
        const dx = (e.clientX - (rect.left + rect.width / 2)) * 0.16;
        const dy = (e.clientY - (rect.top + rect.height / 2)) * 0.2;
        btn.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
      });
      btn.addEventListener('pointerleave', () => {
        btn.style.transform = '';
      });
    });
  }

  /* ------------------------------------------------------------------------
     4. Multi-Plane 3D Hero Stage + Dynamic Lighting + Hardware Switcher
     ------------------------------------------------------------------------ */
  function initHero3DStage() {
    const stage = document.getElementById('hero-stage');
    const headset = document.getElementById('headset-3d');
    const glare = document.getElementById('headset-glare');
    const rim = document.getElementById('headset-rim');
    const lightA = document.getElementById('stage-light-a');
    const lightB = document.getElementById('stage-light-b');
    const chipTop = document.getElementById('hero-chip-top');
    const chipLeft = document.getElementById('hero-chip-left');
    const hwImg = document.getElementById('hero-hardware-img');
    const specEl = document.getElementById('hero-chip-spec');
    const modelEl = document.getElementById('hero-chip-model');

    if (!stage) return;

    // Hardware switcher pills (works even with reduced motion)
    const pills = stage.querySelectorAll('.stage-pill');
    pills.forEach((pill) => {
      pill.addEventListener('click', () => {
        if (pill.classList.contains('is-active')) return;
        pills.forEach((p) => {
          const active = p === pill;
          p.classList.toggle('is-active', active);
          p.setAttribute('aria-selected', String(active));
        });

        stage.dataset.accent = pill.dataset.stageAccent || 'cyan';
        if (hwImg) {
          hwImg.classList.add('is-swapping');
          setTimeout(() => {
            hwImg.src = pill.dataset.stageSrc;
            hwImg.alt = pill.dataset.stageAlt || '';
            hwImg.classList.remove('is-swapping');
          }, 220);
        }
        if (specEl) specEl.textContent = pill.dataset.stageSpec || '';
        if (modelEl) modelEl.textContent = pill.dataset.stageModel || '';
      });
    });

    if (prefersReducedMotion || !isFinePointer || !headset) return;

    let targetX = 0;
    let targetY = 0;
    let currentX = 0;
    let currentY = 0;

    stage.addEventListener('pointermove', (e) => {
      const rect = stage.getBoundingClientRect();
      targetX = (e.clientX - rect.left) / rect.width - 0.5;
      targetY = (e.clientY - rect.top) / rect.height - 0.5;

      const gx = ((targetX + 0.5) * 100).toFixed(1);
      const gy = ((targetY + 0.5) * 100).toFixed(1);
      if (glare) {
        glare.style.background = `radial-gradient(circle at ${gx}% ${gy}%, rgba(168, 224, 255, 0.28), transparent 54%)`;
      }
      if (rim) {
        const rx = (100 - parseFloat(gx)).toFixed(1);
        const ry = (100 - parseFloat(gy)).toFixed(1);
        rim.style.background = `radial-gradient(circle at ${gx}% ${gy}%, rgba(56, 189, 248, 0.2), transparent 46%), radial-gradient(circle at ${rx}% ${ry}%, rgba(168, 85, 247, 0.24), transparent 50%)`;
      }
    });

    stage.addEventListener('pointerleave', () => {
      targetX = 0;
      targetY = 0;
    });

    function animate() {
      currentX += (targetX - currentX) * 0.08;
      currentY += (targetY - currentY) * 0.08;
      const rotY = (currentX * 24).toFixed(2);
      const rotX = (-currentY * 18).toFixed(2);
      const scrollLift = Math.min(window.scrollY * 0.06, 26);

      headset.style.transform = `translateY(${scrollLift.toFixed(1)}px) rotateX(${rotX}deg) rotateY(${rotY}deg)`;
      if (lightA) lightA.style.transform = `translate(${(-currentX * 36).toFixed(1)}px, ${(-currentY * 30).toFixed(1)}px)`;
      if (lightB) lightB.style.transform = `translate(${(currentX * 42).toFixed(1)}px, ${(currentY * 34).toFixed(1)}px)`;
      if (chipTop) chipTop.style.transform = `translate(${(currentX * -18).toFixed(1)}px, ${(currentY * -14).toFixed(1)}px)`;
      if (chipLeft) chipLeft.style.transform = `translate(${(currentX * 22).toFixed(1)}px, ${(currentY * 18).toFixed(1)}px)`;

      requestAnimationFrame(animate);
    }
    requestAnimationFrame(animate);
  }

  /* ------------------------------------------------------------------------
     5. Specular Spotlight, Tilted Cards & About Image Parallax
     ------------------------------------------------------------------------ */
  function initCardInteractions() {
    if (!isFinePointer) return;

    document.querySelectorAll('.spotlight-card').forEach((card) => {
      card.addEventListener('pointermove', (e) => {
        const rect = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${e.clientX - rect.left}px`);
        card.style.setProperty('--my', `${e.clientY - rect.top}px`);
      }, { passive: true });
    });

    if (prefersReducedMotion) return;

    document.querySelectorAll('.tilt-card').forEach((card) => {
      card.addEventListener('pointermove', (e) => {
        const rect = card.getBoundingClientRect();
        const nx = (e.clientX - rect.left) / rect.width - 0.5;
        const ny = (e.clientY - rect.top) / rect.height - 0.5;
        card.style.transform = `perspective(900px) rotateX(${(-ny * 7).toFixed(2)}deg) rotateY(${(nx * 7).toFixed(2)}deg) translateY(-5px)`;
      });
      card.addEventListener('pointerleave', () => {
        card.style.transform = '';
      });
    });
  }

  /* ------------------------------------------------------------------------
     6. Header Scroll State, Progress Rail, Parallax & Nav Spy
     ------------------------------------------------------------------------ */
  function initScrollUI() {
    const header = document.getElementById('site-header');
    const progress = document.getElementById('scroll-progress');
    const aboutImg = document.querySelector('.about-visual img');
    const navLinks = Array.from(document.querySelectorAll('.primary-nav a'));
    const sections = navLinks
      .map((a) => document.querySelector(a.getAttribute('href')))
      .filter(Boolean);

    function onScroll() {
      const y = window.scrollY;
      if (header) header.classList.toggle('is-scrolled', y > 24);

      if (progress) {
        const docH = document.documentElement.scrollHeight - window.innerHeight;
        const pct = docH > 0 ? Math.min((y / docH) * 100, 100) : 0;
        progress.style.width = `${pct.toFixed(2)}%`;
      }

      if (aboutImg && !prefersReducedMotion) {
        const rect = aboutImg.parentElement.getBoundingClientRect();
        if (rect.top < window.innerHeight && rect.bottom > 0) {
          const offset = (rect.top / window.innerHeight - 0.5) * 28;
          aboutImg.style.transform = `scale(1.08) translateY(${offset.toFixed(1)}px)`;
        }
      }

      let activeId = '';
      sections.forEach((sec) => {
        if (y >= sec.offsetTop - 160) activeId = `#${sec.id}`;
      });
      navLinks.forEach((link) => {
        link.classList.toggle('is-active', link.getAttribute('href') === activeId);
      });
    }

    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  /* ------------------------------------------------------------------------
     7. Staggered Scroll Reveals (IntersectionObserver)
     ------------------------------------------------------------------------ */
  function initReveals() {
    const gridSelectors = '.tech-grid, .events-list, .projects-grid, .equipment-grid, .team-grid, .pillars-row';
    document.querySelectorAll(gridSelectors).forEach((grid) => {
      grid.querySelectorAll('.reveal').forEach((item, idx) => {
        item.style.setProperty('--reveal-delay', `${Math.min(idx * 70, 320)}ms`);
      });
    });

    const elements = document.querySelectorAll('.reveal');
    if (prefersReducedMotion || !('IntersectionObserver' in window)) {
      elements.forEach((el) => el.classList.add('is-visible'));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.1, rootMargin: '0px 0px -36px 0px' }
    );

    elements.forEach((el) => observer.observe(el));
  }

  /* ------------------------------------------------------------------------
     8. Mobile Navigation Drawer
     ------------------------------------------------------------------------ */
  function initMobileMenu() {
    const toggle = document.getElementById('menu-toggle');
    const drawer = document.getElementById('mobile-drawer');
    if (!toggle || !drawer) return;

    function setOpen(open) {
      toggle.setAttribute('aria-expanded', String(open));
      drawer.setAttribute('aria-hidden', String(!open));
      drawer.classList.toggle('is-open', open);
      document.body.style.overflow = open ? 'hidden' : '';
    }

    toggle.addEventListener('click', () => {
      setOpen(toggle.getAttribute('aria-expanded') !== 'true');
    });

    drawer.querySelectorAll('a, button').forEach((item) => {
      item.addEventListener('click', () => setOpen(false));
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && drawer.classList.contains('is-open')) {
        setOpen(false);
        toggle.focus();
      }
    });
  }

  /* ------------------------------------------------------------------------
     9. Project Filtering + Interactive Quick-View Lightbox
     ------------------------------------------------------------------------ */
  function initProjects() {
    const tabs = document.querySelectorAll('.filter-tab[data-filter]');
    const getCards = () => Array.from(document.querySelectorAll('.project-card'));
    const countEl = document.getElementById('project-count');
    const modal = document.getElementById('project-modal');
    const closeBtn = document.getElementById('project-modal-close');
    const prevBtn = document.getElementById('pm-prev');
    const nextBtn = document.getElementById('pm-next');

    const pmImg = document.getElementById('pm-img');
    const pmBadge = document.getElementById('pm-badge');
    const pmSlot = document.getElementById('pm-slot');
    const pmTitle = document.getElementById('pm-title');
    const pmDesc = document.getElementById('pm-desc');
    const pmStack = document.getElementById('pm-stack');
    const pmTarget = document.getElementById('pm-target');
    const pmTeam = document.getElementById('pm-team');

    let activeProjects = PROJECTS.slice();
    let activeIds = activeProjects.map((p) => p.id);
    let currentPos = 0;
    let lastFocused = null;

    function updateCount() {
      if (countEl) {
        countEl.textContent = `Showing ${activeIds.length} of ${activeProjects.length}`;
      }
    }

    function bindCards() {
      const cards = getCards();
      cards.forEach((card) => {
        const id = Number(card.dataset.projectId);
        card.addEventListener('click', () => openProject(id));
        card.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openProject(id);
          }
        });
        if (isFinePointer && !prefersReducedMotion) {
          card.addEventListener('pointermove', (e) => {
            const rect = card.getBoundingClientRect();
            const nx = (e.clientX - rect.left) / rect.width - 0.5;
            const ny = (e.clientY - rect.top) / rect.height - 0.5;
            card.style.transform = `perspective(900px) rotateX(${(-ny * 7).toFixed(2)}deg) rotateY(${(nx * 7).toFixed(2)}deg) translateY(-5px)`;
          });
          card.addEventListener('pointerleave', () => { card.style.transform = ''; });
        }
      });
    }

    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        const filter = tab.dataset.filter || 'all';
        tabs.forEach((t) => {
          const active = t === tab;
          t.classList.toggle('is-active', active);
          t.setAttribute('aria-selected', String(active));
        });

        activeIds = [];
        getCards().forEach((card) => {
          const cats = (card.dataset.category || '').split(/\s+/);
          const match = filter === 'all' || cats.includes(filter);
          card.classList.toggle('is-hidden', !match);
          if (match) activeIds.push(Number(card.dataset.projectId));
        });
        updateCount();
      });
    });

    function renderProject(id) {
      const p = activeProjects.find((item) => item.id === id);
      if (!p) return;
      if (pmImg) { pmImg.src = p.img; pmImg.alt = p.alt; }
      if (pmBadge) pmBadge.textContent = p.badge;
      if (pmSlot) pmSlot.textContent = p.slot;
      if (pmTitle) pmTitle.textContent = p.title;
      if (pmDesc) pmDesc.textContent = p.desc;
      if (pmStack) pmStack.textContent = p.stack;
      if (pmTarget) pmTarget.textContent = p.target;
      if (pmTeam) pmTeam.textContent = p.team;
    }

    function openProject(id) {
      if (!modal) return;
      lastFocused = document.activeElement;
      const idx = activeIds.indexOf(id);
      currentPos = idx >= 0 ? idx : 0;
      renderProject(id);
      modal.classList.add('is-open');
      modal.setAttribute('aria-hidden', 'false');
      document.body.style.overflow = 'hidden';
      if (closeBtn) setTimeout(() => closeBtn.focus(), 40);
    }

    function closeProject() {
      if (!modal) return;
      modal.classList.remove('is-open');
      modal.setAttribute('aria-hidden', 'true');
      document.body.style.overflow = '';
      if (lastFocused && typeof lastFocused.focus === 'function') {
        lastFocused.focus();
      }
    }

    bindCards();

    if (prevBtn) {
      prevBtn.addEventListener('click', () => {
        if (!activeIds.length) return;
        currentPos = (currentPos - 1 + activeIds.length) % activeIds.length;
        renderProject(activeIds[currentPos]);
      });
    }

    if (nextBtn) {
      nextBtn.addEventListener('click', () => {
        if (!activeIds.length) return;
        currentPos = (currentPos + 1) % activeIds.length;
        renderProject(activeIds[currentPos]);
      });
    }

    if (closeBtn) closeBtn.addEventListener('click', closeProject);
    if (modal) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) closeProject();
      });
    }

    document.addEventListener('keydown', (e) => {
      if (modal && modal.classList.contains('is-open')) {
        if (e.key === 'Escape') closeProject();
        if (e.key === 'ArrowLeft' && prevBtn) prevBtn.click();
        if (e.key === 'ArrowRight' && nextBtn) nextBtn.click();
      }
    });

    return (nextProjects) => {
      if (Array.isArray(nextProjects) && nextProjects.length) {
        activeProjects = nextProjects;
        activeIds = nextProjects.map((p) => p.id);
        bindCards();
        updateCount();
      }
    };
  }

  /* ------------------------------------------------------------------------
     10. Accessible Membership Preview Modal (Event Context Aware)
     ------------------------------------------------------------------------ */
  function initJoinModal() {
    const modal = document.getElementById('join-modal');
    const closeBtn = document.getElementById('modal-close');
    const doneBtn = document.getElementById('modal-done-btn');
    const form = document.getElementById('join-form');
    const formView = document.getElementById('join-form-view');
    const successView = document.getElementById('join-success-view');
    const successMsg = document.getElementById('join-success-msg');
    const errorEl = document.getElementById('form-error');
    const contextNote = document.getElementById('join-context-note');
    if (!modal || !form) return;

    let lastFocused = null;
    let activeContext = '';

    function openModal(trigger) {
      lastFocused = document.activeElement;
      formView.hidden = false;
      successView.hidden = true;
      errorEl.textContent = '';

      activeContext = trigger && trigger.dataset.joinContext ? trigger.dataset.joinContext : '';
      if (contextNote) {
        if (activeContext) {
          contextNote.textContent = `Selected: ${activeContext}`;
          contextNote.hidden = false;
        } else {
          contextNote.textContent = '';
          contextNote.hidden = true;
        }
      }

      if (trigger && trigger.dataset.joinTrack && form.elements.track) {
        form.elements.track.value = trigger.dataset.joinTrack;
      }

      modal.classList.add('is-open');
      modal.setAttribute('aria-hidden', 'false');
      document.body.style.overflow = 'hidden';
      const firstInput = document.getElementById('member-name');
      if (firstInput) setTimeout(() => firstInput.focus(), 60);
    }

    function closeModal() {
      modal.classList.remove('is-open');
      modal.setAttribute('aria-hidden', 'true');
      document.body.style.overflow = '';
      if (lastFocused && typeof lastFocused.focus === 'function') {
        lastFocused.focus();
      }
    }

    document.querySelectorAll('[data-open-join]').forEach((btn) => {
      btn.addEventListener('click', () => openModal(btn));
    });

    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (doneBtn) doneBtn.addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });

    document.addEventListener('keydown', (e) => {
      if (!modal.classList.contains('is-open')) return;
      if (e.key === 'Escape') {
        closeModal();
        return;
      }
      if (e.key === 'Tab') {
        const focusable = Array.from(
          modal.querySelectorAll('button:not([hidden]), input, select, a[href]')
        ).filter((el) => el.offsetParent !== null);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = form.elements.name.value.trim();
      const email = form.elements.email.value.trim();
      const track = form.elements.track.value;

      if (!name) {
        errorEl.textContent = 'Please enter your name.';
        form.elements.name.focus();
        return;
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        errorEl.textContent = 'Please enter a valid email address.';
        form.elements.email.focus();
        return;
      }

      errorEl.textContent = '';
      const ctxPart = activeContext ? ` (${activeContext})` : '';
      successMsg.textContent = `Thanks, ${name}! Track: ${track}${ctxPart}. Preview only — nothing was sent to a database.`;
      formView.hidden = true;
      successView.hidden = false;
      form.reset();
    });
  }

  /* ------------------------------------------------------------------------
     11. Copy Email & Placeholder Link Toasts
     ------------------------------------------------------------------------ */
  function initUtilityFeedback() {
    const copyBtn = document.getElementById('copy-email-btn');
    const emailEl = document.getElementById('club-email');
    if (copyBtn && emailEl) {
      copyBtn.addEventListener('click', async () => {
        const text = emailEl.textContent.trim();
        try {
          await navigator.clipboard.writeText(text);
          copyBtn.textContent = 'Copied';
          showToast(`Copied placeholder email: ${text}`);
          setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1800);
        } catch {
          showToast('Copy unavailable — update placeholder manually.');
        }
      });
    }

    document.querySelectorAll('[data-placeholder-link]').forEach((link) => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        showToast('Placeholder link — update with your official club URL.');
      });
    });
  }

  /* Boot all modules (Firebase portal module manages #join-modal & auth) */
  initLiquidCanvas();
  initCursor();
  initMagneticButtons();
  initHero3DStage();
  initCardInteractions();
  initScrollUI();
  initReveals();
  initMobileMenu();
  const refreshProjects = initProjects();
  initUtilityFeedback();

  /* Clean bridge for portal.js */
  window.mayaApp = { showToast, refreshProjects };
})();
