
(function () {
  'use strict';

  // Global project & site fallback declarations
  const SITE = window.SITE || {};
  const PROJECTS = window.PROJECTS || [];

  // Configuration Constants — Michael Gatt-style 3D Spatial Field
  const CONFIG = {
    // Reference Space View Dimensions (5760x3100 desktop matching reference Three.js camera)
    REF_WIDTH: 5760,              // Reference space field horizontal length (px)
    REF_HEIGHT: 3100,             // Reference space field vertical length (px)
    REF_ASPECT: 5760 / 3100,      // 1.858 reference aspect ratio
    REF_MOBILE_WIDTH: 2400,       // Mobile horizontal length (px)
    REF_MOBILE_HEIGHT: 1800,      // Mobile vertical length (px)
    REF_MOBILE_ASPECT: 2400 / 1800, // 1.333333 mobile aspect ratio

    // 3D Spatial Field Geometry (matching calibrated cylindrical space)
    CYLINDER_MIN_RADIUS: 2500,
    CYLINDER_MAX_RADIUS: 5500,
    POPULATED_ANGLE: 270,          // deg

    STAGE_PERSPECTIVE: 1150,       // px, expansive 3D camera perspective field
    CONCAVE_CURVE_STRENGTH: 160,   // px, subtle concave fisheye depth
    PITCH_COEFF: 5.5,              // deg, gentle pitch tilt along concave curve
    YAW_COEFF: -14.0,              // deg, inverted yaw rotation matching reference
    CAMERA_LERP: 0.048,            // responsive camera easing with smooth inertia

    // Hover Interaction Timing
    HOVER_INTENT_DELAY: 25,        // ms
    HOVER_TOUCH_DELAY: 25,         // ms
    HOVER_EXIT_DELAY: 60,          // ms

    TILE_REST_BRIGHTNESS: 0.92,
    TILE_REST_SATURATE: 1.00,
  };

  // State Management
  let spaceEngine3DInstance = null;
  let activeView = 'space';
  let previousView = 'space';
  let isAudioPlaying = false;
  let audioInstance = null;
  let animationFrameId = null;
  let targetMouseX = 0;
  let targetMouseY = 0;
  let lastMouseX = null;
  let lastMouseY = null;
  let rawMouseSpeed = 0;
  let smoothMouseSpeed = 0;
  let mouseVelTimer = null;
  let cameraX = 0;
  let cameraY = 0;
  let prevCameraX = 0;
  let smoothVel = 0;
  let fieldRotX = 0;
  let fieldRotY = 0;

  // Panoramic canvas pan & drag navigation engine
  let panX = 0;
  let panY = 0;
  let targetPanX = 0;
  let targetPanY = 0;
  let panVelocityX = 0;
  let panVelocityY = 0;
  let isPointerDown = false;
  let isPointerDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let lastDragX = 0;
  let lastDragY = 0;
  let dragDistance = 0;

  let activeHoveredTile = null;
  let hoverIntentTimer = null;
  let hoverExitTimer = null;

  function getAppContainer() {
    return document.getElementById('app') || document.body;
  }
  let views = {};
  let field = null;
  let stage = null;

  /* ═══════════════════════════════════════════════════════════════════════════
     1. PERSISTENT CHROME (Brand Header, Footer Nav, Index Toggle, Sound)
     ═══════════════════════════════════════════════════════════════════════════ */

  function scrambleText(el, finalStr) {
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el.textContent = finalStr;
      return;
    }
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*';
    const duration = 420;
    const startTime = performance.now();

    function update(now) {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1.0);
      let result = '';
      for (let i = 0; i < finalStr.length; i++) {
        if (finalStr[i] === ' ') {
          result += ' ';
          continue;
        }
        const letterProgress = Math.max(0, (progress - (i * 0.03)) / (1.0 - (i * 0.03)));
        if (letterProgress >= 1.0) {
          result += finalStr[i];
        } else {
          result += chars[Math.floor(Math.random() * chars.length)];
        }
      }
      el.textContent = result;
      if (progress < 1.0) {
        requestAnimationFrame(update);
      }
    }
    requestAnimationFrame(update);
  }

  /* ═══════════════════════════════════════════════════════════════════════════
     0. SOUND GATE ENTRANCE (Continuous Full-Bleed Overlay from Stitch Reference)
     ═══════════════════════════════════════════════════════════════════════════ */

  let gatePassed = false;
  let isFlyingIn = false;
  let entranceStartTime = 0;

  // Editorial luxury ease curve: cubic-bezier(0.16, 1, 0.3, 1)
  function bezierEase(t) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    let u = t;
    for (let i = 0; i < 6; i++) {
      const u2 = u * u;
      const u3 = u2 * u;
      const oneMinusU = 1 - u;
      const currentX = 3 * oneMinusU * oneMinusU * u * 0.16 + 3 * oneMinusU * u2 * 0.3 + u3;
      const dx = 3 * oneMinusU * oneMinusU * 0.16 + 6 * oneMinusU * u * (0.3 - 0.16) + 3 * u2 * (1 - 0.3);
      if (Math.abs(dx) < 1e-6) break;
      u -= (currentX - t) / dx;
      u = Math.max(0, Math.min(1, u));
    }
    return Math.max(0, Math.min(1, 1 - Math.pow(1 - u, 3)));
  }

  function triggerEntranceFlyIn() {
    isFlyingIn = true;
    entranceStartTime = performance.now();
    if (spaceEngine3DInstance) {
      if (typeof spaceEngine3DInstance.triggerEntranceUnfold === 'function') {
        spaceEngine3DInstance.triggerEntranceUnfold();
      } else {
        spaceEngine3DInstance.isFlyingIn = true;
        spaceEngine3DInstance.entranceStartTime = performance.now();
        spaceEngine3DInstance.start();
      }
    } else if (activeView === 'space') {
      spaceLoop();
    }
  }

  function initSoundGate() {
    if (document.getElementById('soundGateOverlay')) return;
    if (sessionStorage.getItem('portfolio_gate_passed') === 'true') {
      gatePassed = true;
      return;
    }

    // Direct deep-link check (e.g. if loaded directly to #about or #contact)
    const initialHash = (location.hash.replace('#', '') || '').split('/')[0];
    if (initialHash && !['', 'space', 'home', 'work', 'gate'].includes(initialHash)) {
      gatePassed = true;
      return;
    }

    document.body.classList.add('in-gate-state');

    const isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
    const clickOrTap = isTouch ? 'TAP' : 'CLICK';

    const overlay = document.createElement('div');
    overlay.id = 'soundGateOverlay';
    overlay.innerHTML = `
      <div id="soundGateText" class="mg-intro-text">
        <div class="mg-intro-words">
          <span style="margin-left: -21em; margin-top: 0em;" class="mg-word"><span>${clickOrTap}</span></span>
          <span style="margin-left: -12em; margin-top: 0em;" class="mg-word"><span>ANYWHERE</span></span>
          <span style="margin-left: -6em; margin-top: 0em;" class="mg-word"><span>TO</span></span>
          <span style="margin-left: 0em; margin-top: -0.7em;" class="mg-word"><span>TURN</span></span>
          <span style="margin-left: 6em; margin-top: -0.7em;" class="mg-word"><span>ON</span></span>
          <span style="margin-left: 11em; margin-top: 0em;" class="mg-word"><span>YOUR</span></span>
          <span style="margin-left: 18em; margin-top: 0em;" class="mg-word"><span>SOUND</span></span>
        </div>
      </div>
      <div id="soundGateSkip" class="intro-enter-link">
        <button id="btn-enter-without-sound" aria-label="Enter without sound">
          <span>ENTER WITHOUT SOUND</span>
        </button>
      </div>
    `;

    function passGate(withSound) {
      if (gatePassed) return;
      gatePassed = true;
      sessionStorage.setItem('portfolio_gate_passed', 'true');

      if (withSound) {
        enableAudio(true);
      } else {
        disableAudio();
      }

      document.body.classList.remove('in-gate-state');

      // 1. Kinetic Word Scatter (Exact Michael Gatt reverse stagger dispersion)
      const words = overlay.querySelectorAll('.mg-word');
      const totalWords = words.length;
      words.forEach((w, idx) => {
        const revIdx = totalWords - 1 - idx; // negative stagger: last words break first
        const delayMs = 180 + (revIdx * 45);
        const rotDeg = -(12 + Math.random() * 22);
        const offX = (idx + 1) * 26;
        const offY = (idx + 1) * 32;

        w.style.transition = `transform 0.65s cubic-bezier(0.16, 1, 0.3, 1) ${delayMs}ms, opacity 0.5s ease ${delayMs}ms, filter 0.5s ease ${delayMs}ms`;
        w.style.transform = `translate3d(${offX}px, ${offY}px, 0) rotate(${rotDeg.toFixed(1)}deg)`;
        w.style.opacity = '0';
        w.style.filter = 'blur(2px)';
      });

      const skipEl = overlay.querySelector('#soundGateSkip');
      if (skipEl) {
        skipEl.style.transition = 'opacity 0.35s ease, transform 0.35s ease';
        skipEl.style.opacity = '0';
        skipEl.style.transform = 'translate(-50%, 12px)';
      }

      // 2. Black curtain fade out starting at 220ms
      setTimeout(() => {
        overlay.classList.add('gate-fade-out');
      }, 220);

      // 3. At 260ms, trigger the 3D space Origami Unfold & Camera Swoop right through the dissolving curtain
      setTimeout(() => {
        triggerEntranceFlyIn();
      }, 260);

      // 4. Remove overlay from DOM once fade completes
      setTimeout(() => {
        if (overlay && overlay.parentNode) {
          overlay.parentNode.removeChild(overlay);
        }
      }, 950);
    }

    const skipBtn = overlay.querySelector('#btn-enter-without-sound');
    if (skipBtn) {
      skipBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        passGate(false);
      });
    }

    overlay.addEventListener('click', () => {
      passGate(true);
    });

    document.body.appendChild(overlay);
  }

  function initPersistentChrome() {
    document.title = `${SITE.name || 'Sriram MJ'} | ${SITE.role || 'Multidisciplinary Designer'}`;

    // Brand Header & Top Web Bar (contains centered brand and top sound toggle control)
    const brand = document.createElement('div');
    brand.className = 'brand';
    brand.innerHTML = `
      <div class="brand-inner">
        <div class="brand-text" title="Return to Front Page / Home" data-cursor="Home">
          <span class="name"></span>
          <span class="role">${SITE.role || ''}</span>
        </div>
      </div>
    `;
    document.body.appendChild(brand);

    const brandText = brand.querySelector('.brand-text');
    if (brandText) {
      brandText.addEventListener('click', () => go('space'));
      brandText.style.cursor = 'pointer';
    }

    const nameEl = brand.querySelector('.name');
    scrambleText(nameEl, SITE.name || 'Sriram MJ');

    // Index View Toggle (Center + & INDEX VIEW with subtle translucent preview)
    const previewProj = PROJECTS.find(p => p.thumb) || PROJECTS[0] || {};
    const previewSrc = previewProj.thumb || (previewProj.media && previewProj.media.src) || SITE.aboutBg || '';
    const indexToggle = document.createElement('div');
    indexToggle.className = 'index-toggle show';
    indexToggle.setAttribute('aria-label', 'Toggle Index View');
    indexToggle.innerHTML = `
      ${previewSrc ? `<span class="index-toggle-preview" aria-hidden="true"><img src="${previewSrc}" alt="" decoding="async" /></span>` : ''}
      <span class="plus"></span>
      <span class="label">INDEX VIEW</span>
    `;
    indexToggle.addEventListener('click', () => {
      if (activeView === 'space') {
        go('index');
      } else {
        go('space');
      }
    });
    document.body.appendChild(indexToggle);

    // Footer Navigation
    const footerNav = document.createElement('nav');
    footerNav.className = 'footer-nav';
    footerNav.innerHTML = `
      <div class="footer-row">
        <span class="lead">${SITE.navLead1 || 'THE'}</span>
        <button class="nav-btn ${activeView === 'space' || activeView === 'index' ? 'active' : ''}" data-target="space">${SITE.navWork || 'WORK'}</button>
        <span class="joiner">${SITE.navLead2 || 'AND'}</span>
        <button class="nav-btn ${activeView === 'about' ? 'active' : ''}" data-target="about">ABOUT</button>
        <span class="joiner">ME</span>
      </div>
      <div class="footer-row">
        <span class="joiner">${SITE.navLead3 || 'OR'}</span>
        <button class="nav-btn ${activeView === 'contact' ? 'active' : ''}" data-target="contact">${SITE.navContact || 'CONTACT'}</button>
      </div>
    `;
    footerNav.querySelectorAll('.nav-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const target = e.currentTarget.dataset.target;
        go(target);
      });
    });
    document.body.appendChild(footerNav);

    // Sound Toggle (Small concentric circular button matching user reference)
    const soundToggle = document.createElement('button');
    soundToggle.className = 'sound-toggle';
    soundToggle.id = 'bottomSoundToggle';
    soundToggle.setAttribute('aria-label', 'Toggle Ambient Audio');
    soundToggle.setAttribute('title', 'Toggle audio');
    soundToggle.innerHTML = `
      <span class="sound-toggle-icon" aria-hidden="true">
        <svg class="icon-on" width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
          <polygon points="9 3 4.5 7 1 7 1 13 4.5 13 9 17 9 3"></polygon>
          <path d="M13.5 6.5a5 5 0 0 1 0 7"></path>
        </svg>
        <svg class="icon-off" width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="display:none;">
          <polygon points="9 3 4.5 7 1 7 1 13 4.5 13 9 17 9 3"></polygon>
          <line x1="17" y1="7.5" x2="13" y2="12.5"></line>
          <line x1="13" y1="7.5" x2="17" y2="12.5"></line>
        </svg>
      </span>
    `;
    soundToggle.addEventListener('click', toggleAudio);
    document.body.appendChild(soundToggle);

    // Init Audio persistence
    const savedAudio = localStorage.getItem('portfolio_audio');
    if (savedAudio === 'enabled') {
      enableAudio(false);
    } else {
      updateAudioUI();
    }
  }

  function toggleAudio() {
    if (isAudioPlaying) {
      disableAudio();
    } else {
      enableAudio(true);
    }
  }

  let audioCtx = null;
  let synthNodes = null;

  function initSynthDrone() {
    if (audioCtx) {
      if (audioCtx.state === 'suspended') {
        audioCtx.resume();
      }
      return;
    }
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AudioContext();

      const osc1 = audioCtx.createOscillator();
      const osc2 = audioCtx.createOscillator();
      const gainNode = audioCtx.createGain();
      const filter = audioCtx.createBiquadFilter();

      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(55, audioCtx.currentTime); // A1 note
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(110, audioCtx.currentTime); // A2 harmonic

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(450, audioCtx.currentTime);

      gainNode.gain.setValueAtTime(0.001, audioCtx.currentTime);
      gainNode.gain.exponentialRampToValueAtTime(0.06, audioCtx.currentTime + 2.5);

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(gainNode);
      gainNode.connect(audioCtx.destination);

      osc1.start();
      osc2.start();
      synthNodes = { osc1, osc2, gainNode };
    } catch (e) {
      console.warn('Web Audio synthesis drone unavailable:', e);
    }
  }

  function stopSynthDrone() {
    if (synthNodes && audioCtx) {
      try {
        synthNodes.gainNode.gain.linearRampToValueAtTime(0.0001, audioCtx.currentTime + 0.5);
      } catch (e) { }
    }
  }

  function enableAudio(userInitiated) {
    if (!audioInstance) {
      const isSubsite = window.location.pathname.includes('/uiux/') || window.location.pathname.includes('/video-editor/');
      const basePath = isSubsite ? '../' : './';
      audioInstance = new Audio(`${basePath}media/ambient.mp3`);
      audioInstance.loop = true;
      audioInstance.volume = 0.5;
    }
    audioInstance.play().then(() => {
      stopSynthDrone();
      isAudioPlaying = true;
      localStorage.setItem('portfolio_audio', 'enabled');
      updateAudioUI();
    }).catch(err => {
      // Fallback: If browser autoplay policies block media audio, synthesized drone supplies atmospheric ambiance
      initSynthDrone();
      isAudioPlaying = true;
      localStorage.setItem('portfolio_audio', 'enabled');
      updateAudioUI();
      if (userInitiated) {
        console.log('Atmospheric fallback drone active via Web Audio.');
      }
    });
  }

  function disableAudio() {
    stopSynthDrone();
    if (audioInstance) {
      audioInstance.pause();
    }
    isAudioPlaying = false;
    localStorage.setItem('portfolio_audio', 'disabled');
    updateAudioUI();
  }

  function updateAudioUI() {
    const soundToggle = document.getElementById('bottomSoundToggle') || document.querySelector('.sound-toggle');
    if (soundToggle) {
      const iconOn = soundToggle.querySelector('.icon-on');
      const iconOff = soundToggle.querySelector('.icon-off');

      if (isAudioPlaying) {
        if (iconOn) iconOn.style.display = 'block';
        if (iconOff) iconOff.style.display = 'none';
        soundToggle.classList.add('is-playing');
        soundToggle.setAttribute('title', 'Mute audio');
        soundToggle.setAttribute('aria-label', 'Mute audio');
      } else {
        if (iconOn) iconOn.style.display = 'none';
        if (iconOff) iconOff.style.display = 'block';
        soundToggle.classList.remove('is-playing');
        soundToggle.setAttribute('title', 'Play audio');
        soundToggle.setAttribute('aria-label', 'Play audio');
      }
    }
  }

  /* ═══════════════════════════════════════════════════════════════════════════
     2. 3D FIELD LAYOUT — Mapped within reference 5760x3100 space view canvas
     ═══════════════════════════════════════════════════════════════════════════ */

  const LAYOUT = [
    // Slot 1 (TNE Hero Portrait — Right Flank, like Pig in Michael Gatt reference)
    { slot: 1, x: 380, y: 70, w: 265, h: 410, zPx: 80, rx: 0.6, ry: 0, rz: -0.8, sizeClass: 'large' },
    // Slot 2 (Wheelie City — Far Upper-Left edge still, like Shark in reference)
    { slot: 2, x: -1080, y: -300, w: 290, h: 190, zPx: 20, rx: -1.6, ry: 0, rz: 0.8, sizeClass: 'medium' },
    // Slot 3 (Burnout — Far Upper-Right edge still, like Car in reference right view)
    { slot: 3, x: 1080, y: -230, w: 290, h: 190, zPx: 30, rx: -1.8, ry: 0, rz: -0.8, sizeClass: 'medium' },
    // Slot 4 (Behind The Lens — Lower-Left feature still, like Batman in reference)
    { slot: 4, x: -560, y: 270, w: 310, h: 205, zPx: 60, rx: 1.5, ry: 0, rz: 0.8, sizeClass: 'medium' },
    // Slot 5 (Reel 2026 — Mid-Right lower flank)
    { slot: 5, x: 1320, y: 240, w: 280, h: 185, zPx: 40, rx: 1.5, ry: 0, rz: -0.8, sizeClass: 'medium' },
    // Slot 6 (Luminal HR — Upper-Right peeking accent, tucked behind Pig like Joker in reference)
    { slot: 6, x: 540, y: -160, w: 185, h: 135, zPx: -50, rx: 0.8, ry: 0, rz: -0.8, sizeClass: 'small' },
    // Slot 7 (HR Admin Flow — Mid-Right upper flank)
    { slot: 7, x: 1560, y: -320, w: 240, h: 160, zPx: -70, rx: -1.8, ry: 0, rz: 0.8, sizeClass: 'small' },
    // Slot 8 (Manager Flow — Mid-Left flank)
    { slot: 8, x: -1420, y: 180, w: 240, h: 160, zPx: -50, rx: 1.2, ry: 0, rz: -1.0, sizeClass: 'small' },
    // Slot 9 (Employee Flow — Mid-Left upper flank)
    { slot: 9, x: -1550, y: -260, w: 230, h: 155, zPx: -80, rx: -1.5, ry: 0, rz: -0.8, sizeClass: 'small' },
    // Slot 10 (Hero Portrait Left / Poster Series)
    { slot: 10, x: -1850, y: -20, w: 260, h: 420, zPx: 70, rx: 0.8, ry: 0, rz: -1.0, sizeClass: 'large' },
    // Slot 11 (Brand Identity — Top-Center distant accent, like Building in reference)
    { slot: 11, x: -140, y: -390, w: 220, h: 150, zPx: -190, rx: -1.5, ry: 0, rz: 0.5, sizeClass: 'small' },
    // Slot 12 (Illustration Set — Mid-Left outer upper)
    { slot: 12, x: -2120, y: -340, w: 230, h: 155, zPx: -120, rx: -1.5, ry: 0, rz: 1.0, sizeClass: 'small' },
    // Slot 13 (Cinema Stills — Far-Left lower wing)
    { slot: 13, x: -2350, y: 300, w: 230, h: 155, zPx: -140, rx: 1.8, ry: 0, rz: -1.0, sizeClass: 'small' },
    // Slot 14 (Interface Craft — Far-Left mid wing)
    { slot: 14, x: -2600, y: -60, w: 220, h: 150, zPx: -180, rx: 0.0, ry: 0, rz: 1.0, sizeClass: 'small' },
    // Slot 15 (Editorial Layout — Far-Left upper wing)
    { slot: 15, x: -2850, y: -340, w: 220, h: 150, zPx: -210, rx: -1.8, ry: 0, rz: 0.8, sizeClass: 'small' },
    // Slot 16 (Motion Graphics — Under-Center dark still, like Dragon in reference)
    { slot: 16, x: -30, y: 380, w: 310, h: 200, zPx: 10, rx: 1.6, ry: 0, rz: -0.5, sizeClass: 'medium' },
    // Slot 17 (Hero Right Still / TNE Precision Cut)
    { slot: 17, x: 1750, y: -10, w: 270, h: 180, zPx: 40, rx: 0.6, ry: 0, rz: -0.8, sizeClass: 'medium' },
    // Slot 18 (Night Drift — Upper-Right mid flank)
    { slot: 18, x: 1860, y: -300, w: 260, h: 175, zPx: -40, rx: -1.6, ry: 0, rz: -1.0, sizeClass: 'medium' },
    // Slot 19 (Stunt Telemetry HUD — Mid-Left peeking still, like Darkseid in reference)
    { slot: 19, x: -680, y: -80, w: 260, h: 175, zPx: 30, rx: 0.5, ry: 0, rz: 0.8, sizeClass: 'small' },
    // Slot 20 (Urban Velocity — Far-Left deep ceiling)
    { slot: 20, x: -1720, y: -480, w: 210, h: 140, zPx: -150, rx: -2.0, ry: 0, rz: -0.8, sizeClass: 'small' },
    // Slot 21 (Sound Design Lab — Mid-Right mid flank)
    { slot: 21, x: 2050, y: 120, w: 240, h: 160, zPx: -60, rx: -0.5, ry: 0, rz: -0.8, sizeClass: 'small' },
    // Slot 22 (Aperture Study — Far-Right upper wing)
    { slot: 22, x: 2320, y: -320, w: 230, h: 155, zPx: -130, rx: -1.8, ry: 0, rz: 1.0, sizeClass: 'small' },
    // Slot 23 (Chromatic Flow — Far-Right lower wing)
    { slot: 23, x: 2420, y: 340, w: 230, h: 155, zPx: -140, rx: 1.8, ry: 0, rz: -1.0, sizeClass: 'small' },
    // Slot 24 (Slow-Mo Mechanics — Under-Center delicate accent, like Minion in reference)
    { slot: 24, x: -45, y: 165, w: 90, h: 125, zPx: -90, rx: 0.5, ry: 0, rz: 0.5, sizeClass: 'small' },
    // Slot 25 (Telemetry Dashboard — Mid-Right outer lower)
    { slot: 25, x: 2680, y: 180, w: 220, h: 150, zPx: -170, rx: 1.2, ry: 0, rz: -0.8, sizeClass: 'small' },
    // Slot 26 (Atmospheric Foley — Far-Right mid wing)
    { slot: 26, x: 2920, y: -70, w: 210, h: 140, zPx: -200, rx: 0.0, ry: 0, rz: -1.0, sizeClass: 'small' },
    // Slot 27 (Street Optics — Far-Left deep horizon)
    { slot: 27, x: -3100, y: 150, w: 200, h: 135, zPx: -240, rx: 1.0, ry: 0, rz: 0.5, sizeClass: 'small' },
    // Slot 28 (Lighting Architecture — Far-Right deep ceiling)
    { slot: 28, x: 3150, y: -260, w: 200, h: 135, zPx: -230, rx: -1.5, ry: 0, rz: 0.8, sizeClass: 'small' },
    // Slot 29 (Kinetic Titles — Far-Right deep floor)
    { slot: 29, x: 3350, y: 220, w: 190, h: 130, zPx: -250, rx: 1.5, ry: 0, rz: -0.8, sizeClass: 'small' },
    // Slot 30 (Raw Velocity — Mid-Right foreground accent)
    { slot: 30, x: 1880, y: 260, w: 260, h: 175, zPx: 50, rx: 1.0, ry: 0, rz: -0.8, sizeClass: 'medium' }
  ];

  function getTileLayoutPos(i) {
    if (i < LAYOUT.length) {
      return LAYOUT[i];
    }
    // Procedural cylinder placement for any tiles beyond predefined slots across extended canvas
    const angle = ((i - LAYOUT.length) * 37) % 240 - 120;
    const rad = (angle * Math.PI) / 180;
    const dist = 3600 + ((i * 180) % 900);
    const x = Math.round(Math.sin(rad) * dist);
    const y = ((i * 280) % 2100) - 1050;
    const zPx = -80 - ((i * 35) % 200);
    return {
      x, y, w: 300, h: 200, zPx,
      rx: Number((-y / 600).toFixed(1)),
      ry: Number((-x / 550).toFixed(1)),
      rz: 0,
      sizeClass: 'small'
    };
  }

  /* Helper to retrieve 3D space tiles:
     Renders individual images from the project groups in window.PROJECTS (each project containing title, description, category, images[]).
     Supports slot assignment (1 to 30) or sequential layout, and falls back to window.SPACE_TILES or PROJECTS if images[] is omitted. */
  function getSpaceTiles() {
    const collectedFromProjects = [];
    PROJECTS.forEach(proj => {
      if (Array.isArray(proj.images) && proj.images.length > 0) {
        proj.images.forEach(img => {
          const imgSrc = typeof img === 'string' ? img : (img.src || img.thumb || img.image || '');
          const imgObj = typeof img === 'object' && img !== null ? img : {};
          collectedFromProjects.push({
            ...imgObj,
            id: imgObj.id || (collectedFromProjects.length + 1),
            thumb: imgSrc,
            src: imgSrc,
            targetSlug: proj.slug,
            projectSlug: proj.slug,
            projectTitle: proj.title,
            projectDesc: proj.description || proj.short,
            projectCategory: proj.category
          });
        });
      }
    });

    if (collectedFromProjects.length > 0) {
      const maxSlots = Math.max(collectedFromProjects.length, 30);
      const slotted = new Array(maxSlots);
      const unslotted = [];

      collectedFromProjects.forEach(tile => {
        if (typeof tile.slot === 'number' && tile.slot >= 1 && tile.slot <= maxSlots && !slotted[tile.slot - 1]) {
          slotted[tile.slot - 1] = tile;
        } else {
          unslotted.push(tile);
        }
      });

      let unslottedIdx = 0;
      for (let i = 0; i < maxSlots; i++) {
        if (!slotted[i] && unslottedIdx < unslotted.length) {
          slotted[i] = unslotted[unslottedIdx++];
        }
      }
      return slotted.filter(Boolean);
    }

    if (window.SPACE_TILES && Array.isArray(window.SPACE_TILES) && window.SPACE_TILES.length > 0) {
      return window.SPACE_TILES;
    }

    if (PROJECTS.some(p => typeof p.slot === 'number')) {
      const maxSlots = Math.max(PROJECTS.length, 30);
      const slotted = new Array(maxSlots);
      const unslotted = [];

      PROJECTS.forEach(tile => {
        if (typeof tile.slot === 'number' && tile.slot >= 1 && tile.slot <= maxSlots && !slotted[tile.slot - 1]) {
          slotted[tile.slot - 1] = tile;
        } else {
          unslotted.push(tile);
        }
      });

      let unslottedIdx = 0;
      for (let i = 0; i < maxSlots; i++) {
        if (!slotted[i] && unslottedIdx < unslotted.length) {
          slotted[i] = unslotted[unslottedIdx++];
        }
      }
      return slotted.filter(Boolean);
    }

    return PROJECTS;
  }

  /* Helper to retrieve Index View projects: only primary description titles (not tile-only / targetSlug items) */
  function getIndexProjects() {
    return PROJECTS.filter(p => !p.isTileOnly && !p.targetSlug);
  }

  /* ═══════════════════════════════════════════════════════════════════════════
     3. TILE MEDIA GENERATOR
     ═══════════════════════════════════════════════════════════════════════════ */

  function getTileMedia(proj, index) {
    if (!proj) return '';
    const src = proj.thumb || proj.image || proj.src || (proj.media && proj.media.src) || '';
    const isVideo = proj.thumbType === 'video' || proj.type === 'video' || (proj.media && proj.media.type === 'video') || (typeof src === 'string' && src.endsWith('.mp4'));

    if (isVideo) {
      return `<video src="${src}" autoplay loop muted playsinline poster="${proj.media ? proj.media.poster || '' : ''}"></video>`;
    }

    if (src) {
      return `<img src="${src}" alt="${proj.title || ''}" loading="lazy" />`;
    }

    // High-fidelity fallback SVG thumbnail
    const colors = ['#1a1918', '#22201e', '#1c1b1a', '#242220', '#1e1c1b'];
    const bgCol = colors[index % colors.length];
    return `
      <svg width="100%" height="100%" viewBox="0 0 400 260" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
        <rect width="400" height="260" fill="${bgCol}"/>
        <circle cx="200" cy="130" r="70" fill="none" stroke="rgba(201,168,117,0.15)" stroke-width="1.5"/>
        <path d="M160 130 L240 130 M200 90 L200 170" stroke="rgba(233,231,226,0.2)" stroke-width="1"/>
        <text x="200" y="134" font-family="Cinzel, serif" font-size="12" fill="#c9a875" letter-spacing="3" text-anchor="middle" opacity="0.6">${(proj.title || 'PROJECT').toUpperCase()}</text>
      </svg>
    `;
  }

  /* ═══════════════════════════════════════════════════════════════════════════
     4. RENDER SPACE FIELD & CENTER DESCRIPTION FADE-IN SYSTEM
     ═══════════════════════════════════════════════════════════════════════════ */

  function showCenterDesc(proj) {
    const descEl = document.getElementById('spaceCenterDesc');
    const indexToggleEl = document.querySelector('.index-toggle');
    if (!descEl || !proj) return;

    // Resolve connected primary description title project
    const targetSlug = proj.targetSlug || proj.targetProject || proj.project || proj.slug || '';
    const targetProj = PROJECTS.find(p => p.slug === targetSlug) || proj;

    const titleEl = document.getElementById('spaceCenterTitle');
    const descTextEl = document.getElementById('spaceCenterDescText') || descEl.querySelector('.sc-desc');
    const catEl = document.getElementById('spaceCenterCat') || descEl.querySelector('.sc-cat');

    if (titleEl) titleEl.textContent = targetProj.title || proj.title || '';
    if (descTextEl) descTextEl.textContent = targetProj.description || targetProj.short || proj.description || proj.short || '';
    if (catEl) catEl.textContent = targetProj.category || proj.category || '';

    descEl.dataset.slug = targetProj.slug || targetSlug || proj.slug || '';
    descEl.classList.add('is-active');
    if (indexToggleEl) indexToggleEl.classList.add('hide-for-desc');
  }

  function hideCenterDesc() {
    const descEl = document.getElementById('spaceCenterDesc');
    const indexToggleEl = document.querySelector('.index-toggle');
    if (descEl) descEl.classList.remove('is-active');
    if (indexToggleEl) indexToggleEl.classList.remove('hide-for-desc');
  }

  /* ═══════════════════════════════════════════════════════════════════════════
     ASPECT-RATIO & REFERENCE SPACE GEOMETRY ENGINE
     Calibrated for extended ultra-wide 8640x4800 spatial canvas
     ═══════════════════════════════════════════════════════════════════════════ */
  function getSpatialScaleFactor() {
    const isMobile = window.innerWidth < 768;
    const refW = isMobile ? CONFIG.REF_MOBILE_WIDTH : CONFIG.REF_WIDTH;
    const refH = isMobile ? CONFIG.REF_MOBILE_HEIGHT : CONFIG.REF_HEIGHT;
    const refAspect = refW / refH;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const vpAspect = vw / vh;

    // Visible viewport window in reference space corresponds to 25% of the 5760x3100 field
    const baseW = refW * 0.25; // 1440px desktop, 534.25px mobile
    const baseH = refH * 0.25; // 775px desktop, 411px mobile

    const baseScale = vpAspect > refAspect ? (vh / baseH) : (vw / baseW);
    return isMobile ? 0.72 : Math.max(0.78, Math.min(1.15, baseScale));
  }

  function renderField() {
    if (!field) return;
    field.style.display = 'block';
    field.innerHTML = '';

    const isMobile = window.innerWidth < 768;
    const scaleFactor = getSpatialScaleFactor();
    const tiles = getSpaceTiles();
    const totalSlots = tiles.length;

    for (let i = 0; i < totalSlots; i++) {
      const pos = getTileLayoutPos(i);
      const tileData = tiles[i] || {};
      const targetSlug = tileData.targetSlug || tileData.targetProject || tileData.project || tileData.slug || '';
      const targetProj = PROJECTS.find(p => p.slug === targetSlug) || tileData;

      const sizeClass = tileData.sizeClass || pos.sizeClass || 'medium';
      const tile = document.createElement('div');
      tile.className = `tile ${sizeClass}${tileData.orientation ? ' ' + tileData.orientation : ''}`;
      tile.dataset.slug = tileData.slug || targetSlug;
      tile.dataset.targetSlug = targetSlug;
      tile.dataset.x = pos.x;
      tile.dataset.y = pos.y;
      tile.dataset.zpx = pos.zPx;
      tile.dataset.rx = pos.rx || 0;
      tile.dataset.ry = pos.ry || 0;
      tile.dataset.rz = pos.rz || 0;
      tile.dataset.index = i;
      tile.setAttribute('data-cursor', 'Learn More');
      if (pos.x > 60) {
        tile.setAttribute('data-x-pos', 'right');
      }

      // Responsive tile dimensions (+25% scale and expanded by +10%)
      const TILE_SCALE = 1.25 * 1.10; // 1.375 (+10% expansion)
      const finalW = Math.round((tileData.w || pos.w || 220) * scaleFactor * TILE_SCALE);
      let finalH = (tileData.h || pos.h) ? Math.round((tileData.h || pos.h) * scaleFactor * TILE_SCALE) : Math.round(finalW * 0.65);
      if (tileData.orientation === 'portrait' && pos.sizeClass !== 'large' && !tileData.h) {
        finalH = Math.round(finalW * 1.35);
      }
      tile.style.setProperty('--tile-w', `${finalW}px`);
      tile.style.setProperty('--tile-h', `${finalH}px`);
      tile.style.width = `${finalW}px`;
      tile.style.height = `${finalH}px`;

      const mediaHTML = getTileMedia(tileData, i);

      tile.innerHTML = `
        <div class="frame">
          ${mediaHTML}
        </div>
      `;

      // Hover event handling (triggers smooth fade-in of description in the center)
      tile.addEventListener('mouseenter', () => {
        clearTimeout(hoverExitTimer);
        hoverIntentTimer = setTimeout(() => {
          activeHoveredTile = tile;
          field.classList.add('has-hover');
          field.querySelectorAll('.tile').forEach(t => {
            if (t === tile) {
              t.classList.add('is-hovered');
            } else {
              t.classList.remove('is-hovered');
            }
          });
          showCenterDesc(targetProj);
        }, CONFIG.HOVER_INTENT_DELAY);
      });

      tile.addEventListener('mouseleave', () => {
        clearTimeout(hoverIntentTimer);
        hoverExitTimer = setTimeout(() => {
          if (activeHoveredTile === tile) {
            activeHoveredTile = null;
          }
          field.classList.remove('has-hover');
          field.querySelectorAll('.tile').forEach(t => t.classList.remove('is-hovered'));
          hideCenterDesc();
        }, CONFIG.HOVER_EXIT_DELAY);
      });

      // Navigation click: routes to connected description title project page
      tile.addEventListener('click', (e) => {
        if (isPointerDragging || dragDistance > 6) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        const dest = targetSlug || tileData.slug;
        if (dest) {
          go('project', dest);
        }
      });

      field.appendChild(tile);
    }
  }

  /* ═══════════════════════════════════════════════════════════════════════════
     EXPANDED PANORAMIC CANVAS & HIT-TESTING ENGINE
     Supports click & drag, wheel/trackpad scrolling, edge-panning, and double-click recenter
     ═══════════════════════════════════════════════════════════════════════════ */

  window.addEventListener('pointerdown', (e) => {
    if (activeView !== 'space') return;
    const targetEl = (e.target && typeof e.target.closest === 'function') ? e.target : null;
    if (targetEl && targetEl.closest('button, a, .fixed-footer, .brand-header, .index-toggle, .audio-toggle, .space-center-desc')) {
      return;
    }
    isPointerDown = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    lastDragX = e.clientX;
    lastDragY = e.clientY;
    dragDistance = 0;
    panVelocityX = 0;
    panVelocityY = 0;
  });

  window.addEventListener('pointermove', (e) => {
    // Track normalized mouse coordinates across reference space (-1.0 to +1.0)
    targetMouseX = (e.clientX / window.innerWidth) * 2 - 1;
    targetMouseY = (e.clientY / window.innerHeight) * 2 - 1;

    if (activeView !== 'space' || !field) return;

    if (isPointerDown) {
      const dx = e.clientX - lastDragX;
      const dy = e.clientY - lastDragY;
      dragDistance += Math.hypot(dx, dy);

      if (dragDistance > 6) {
        isPointerDragging = true;
        if (stage) stage.classList.add('is-dragging');
      }

      // Moving cursor right moves camera right (reveals left tiles, panX decreases)
      // Moving cursor left moves camera left (reveals right tiles, panX increases)
      targetPanX -= dx * 1.5;
      targetPanY -= dy * 1.5;
      panVelocityX = -dx * 1.5;
      panVelocityY = -dy * 1.5;

      lastDragX = e.clientX;
      lastDragY = e.clientY;
    }

    if (isPointerDragging) {
      if (activeHoveredTile) {
        activeHoveredTile = null;
        field.classList.remove('has-hover');
        field.querySelectorAll('.tile').forEach(t => t.classList.remove('is-hovered'));
        hideCenterDesc();
      }
      return;
    }

    const hitElement = document.elementFromPoint(e.clientX, e.clientY);
    const hitTile = (hitElement && typeof hitElement.closest === 'function') ? hitElement.closest('.tile') : null;

    if (hitTile) {
      if (activeHoveredTile !== hitTile) {
        clearTimeout(hoverExitTimer);
        clearTimeout(hoverIntentTimer);

        hoverIntentTimer = setTimeout(() => {
          activeHoveredTile = hitTile;
          field.classList.add('has-hover');
          field.querySelectorAll('.tile').forEach(t => {
            if (t === hitTile) {
              t.classList.add('is-hovered');
            } else {
              t.classList.remove('is-hovered');
            }
          });
          const targetSlug = hitTile.dataset.targetSlug || hitTile.dataset.slug;
          const hitProj = PROJECTS.find(p => p.slug === targetSlug) || getSpaceTiles().find(t => (t.slug === targetSlug || t.targetSlug === targetSlug));
          if (hitProj) {
            const resolved = PROJECTS.find(p => p.slug === (hitProj.targetSlug || hitProj.slug)) || hitProj;
            showCenterDesc(resolved);
          }
        }, 20);
      }
    } else if (activeHoveredTile) {
      clearTimeout(hoverIntentTimer);
      clearTimeout(hoverExitTimer);
      hoverExitTimer = setTimeout(() => {
        activeHoveredTile = null;
        field.classList.remove('has-hover');
        field.querySelectorAll('.tile').forEach(t => t.classList.remove('is-hovered'));
        hideCenterDesc();
      }, CONFIG.HOVER_EXIT_DELAY);
    }
  });

  window.addEventListener('pointerup', () => {
    if (!isPointerDown) return;
    isPointerDown = false;
    if (stage) stage.classList.remove('is-dragging');
    setTimeout(() => {
      isPointerDragging = false;
    }, 60);
  });

  window.addEventListener('pointercancel', () => {
    isPointerDown = false;
    if (stage) stage.classList.remove('is-dragging');
    isPointerDragging = false;
  });

  // Double-click anywhere on empty stage to smoothly recenter canvas
  window.addEventListener('dblclick', (e) => {
    if (activeView !== 'space') return;
    const targetEl = (e.target && typeof e.target.closest === 'function') ? e.target : null;
    if (targetEl && targetEl.closest('button, a, .fixed-footer, .brand-header, .index-toggle, .audio-toggle, .tile')) return;
    targetPanX = 0;
    targetPanY = 0;
    panVelocityX = 0;
    panVelocityY = 0;
  });

  // Wheel and trackpad gesture support for panning across wide canvas
  window.addEventListener('wheel', (e) => {
    if (activeView !== 'space') return;
    const targetEl = (e.target && typeof e.target.closest === 'function') ? e.target : null;
    if (targetEl && targetEl.closest('.project-page, .about-page, .contact-view, .index-page-inner')) return;

    e.preventDefault();
    const mult = 1.0;
    if (Math.abs(e.deltaX) > 0.5) {
      targetPanX += e.deltaX * mult;
    }
    if (Math.abs(e.deltaY) > 0.5) {
      if (e.shiftKey || Math.abs(e.deltaX) === 0) {
        // Normal mouse wheel: horizontal canvas navigation with slight vertical tracking
        targetPanX += e.deltaY * 1.1;
        targetPanY += (e.deltaY * 0.25);
      } else {
        targetPanY += e.deltaY * mult;
      }
    }
  }, { passive: false });

  /* ═══════════════════════════════════════════════════════════════════════════
     5. 3D CONCAVE SPACE ANIMATION LOOP & IN-ANIMATION ENGINE
     ═══════════════════════════════════════════════════════════════════════════ */

  function spaceLoop() {
    if (activeView !== 'space' && activeView !== 'index') return;

    const isMobile = window.innerWidth < 768;
    const scaleFactor = getSpatialScaleFactor();

    // 1. Cinematic Dolly Fly-In Entrance (2.2s duration with cubic-bezier(0.16, 1, 0.3, 1))
    let flyInEase = 1.0;
    if (!gatePassed) {
      flyInEase = 0.0;
    } else if (isFlyingIn) {
      const elapsed = (performance.now() - entranceStartTime) / 2200;
      if (elapsed >= 1.0) {
        isFlyingIn = false;
        flyInEase = 1.0;
      } else {
        flyInEase = bezierEase(elapsed);
      }
    }

    // 2. Continuous edge acceleration: holding cursor near screen margins smoothly glides toward the ends
    if (!isPointerDown) {
      const edgeThresholdX = 0.74;
      const edgeThresholdY = 0.78;
      if (targetMouseX > edgeThresholdX) {
        const factor = (targetMouseX - edgeThresholdX) / (1 - edgeThresholdX);
        targetPanX += factor * 26 * scaleFactor;
      } else if (targetMouseX < -edgeThresholdX) {
        const factor = (-edgeThresholdX - targetMouseX) / (1 - edgeThresholdX);
        targetPanX -= factor * 26 * scaleFactor;
      }

      if (targetMouseY > edgeThresholdY) {
        const factor = (targetMouseY - edgeThresholdY) / (1 - edgeThresholdY);
        targetPanY += factor * 18 * scaleFactor;
      } else if (targetMouseY < -edgeThresholdY) {
        const factor = (-edgeThresholdY - targetMouseY) / (1 - edgeThresholdY);
        targetPanY -= factor * 18 * scaleFactor;
      }
    }

    // 3. Momentum coasting
    if (!isPointerDown && (Math.abs(panVelocityX) > 0.05 || Math.abs(panVelocityY) > 0.05)) {
      targetPanX += panVelocityX;
      targetPanY += panVelocityY;
      panVelocityX *= 0.90;
      panVelocityY *= 0.90;
    }

    // 4. Expanded canvas boundaries reaching all 30 slots (Slot 27 at -3100 to Slot 29 at +3350)
    const minPanX = -3600 * scaleFactor;
    const maxPanX = 3800 * scaleFactor;
    const minPanY = -650 * scaleFactor;
    const maxPanY = 650 * scaleFactor;

    targetPanX = Math.max(minPanX, Math.min(maxPanX, targetPanX));
    targetPanY = Math.max(minPanY, Math.min(maxPanY, targetPanY));

    // Smooth pan easing
    panX += (targetPanX - panX) * 0.085;
    panY += (targetPanY - panY) * 0.085;

    // 5. Dynamic mouse sway around the current pan position
    const swayCamX = isMobile ? 0 : targetMouseX * (scaleFactor * 160);
    const swayCamY = isMobile ? 0 : targetMouseY * (scaleFactor * 120);
    const swayRotY = isMobile ? 0 : targetMouseX * 4.2;

    const totalTargetCamX = panX + swayCamX;
    const totalTargetCamY = panY + swayCamY;
    const totalTargetRotY = swayRotY;

    // Smooth cinematic camera easing
    cameraX += (totalTargetCamX - cameraX) * 0.065;
    cameraY += (totalTargetCamY - cameraY) * 0.065;
    fieldRotY += (totalTargetRotY - fieldRotY) * 0.065;
    fieldRotX = 0;

    // Velocity tracking for motion deformation and softening
    const cameraVelocityX = cameraX - prevCameraX;
    prevCameraX = cameraX;
    const velMagnitude = Math.abs(cameraVelocityX);
    smoothVel += (velMagnitude - smoothVel) * 0.15;
    const motionBlurPx = Math.min(2.0, smoothVel * 0.14);

    if (field) {
      // Dolly Z and scale: smoothly zooms from translate3d(0, 0, -480px) scale(0.72) to translate3d(0, 0, 0) scale(1.0)
      const flyInZ = (1.0 - flyInEase) * -480;
      const flyInScale = 0.72 + (0.28 * flyInEase);

      field.style.transform = `translate3d(${-cameraX.toFixed(1)}px, ${-cameraY.toFixed(1)}px, ${flyInZ.toFixed(1)}px) rotateY(${fieldRotY.toFixed(2)}deg) scale(${flyInScale.toFixed(3)})`;

      const elapsedSec = isFlyingIn ? (performance.now() - entranceStartTime) / 1000 : 999;
      const halfW = (window.innerWidth * 0.5) || 720;
      const halfH = (window.innerHeight * 0.5) || 450;

      field.querySelectorAll('.tile').forEach((t, i) => {
        const rawX = isNaN(parseFloat(t.dataset.x)) ? 0 : parseFloat(t.dataset.x);
        const rawY = isNaN(parseFloat(t.dataset.y)) ? 0 : parseFloat(t.dataset.y);
        const baseZ = isNaN(parseFloat(t.dataset.zpx)) ? 0 : parseFloat(t.dataset.zpx);

        const baseRx = isNaN(parseFloat(t.dataset.rx)) ? 0 : parseFloat(t.dataset.rx);
        const baseRy = isNaN(parseFloat(t.dataset.ry)) ? 0 : parseFloat(t.dataset.ry);
        const baseRz = isNaN(parseFloat(t.dataset.rz)) ? 0 : parseFloat(t.dataset.rz);

        const posX = rawX * scaleFactor;
        const posY = rawY * scaleFactor;

        // Multi-tier depth parallax: foreground tiles move slightly faster than background
        const parallaxOffset = -cameraX * (baseZ / 850);
        const tilePosX = posX + parallaxOffset;

        // Instantaneous screen-relative coordinates taking camera sway & parallax into account
        const screenX = posX - cameraX * (1.0 + baseZ / 850);
        const screenY = posY - cameraY;

        // Normalized coordinates across viewing frustum (-1.0 to +1.0)
        const normScreenX = screenX / (halfW * 0.92);
        const normScreenY = screenY / (halfH * 0.92);

        // Dynamic horizontal surf factor (0 at rest, up to 1 during active movement)
        const surfFactor = Math.min(1.0, smoothVel * 0.20);

        // Inverted cylindrical curvature & depth progression: ONLY curves when surfing mouse right/left, normal at rest
        const radius = 3400 * scaleFactor;
        const clampedX = Math.min(Math.abs(screenX), radius * 0.94);
        const cylZ = (radius - Math.sqrt(radius * radius - clampedX * clampedX)) * 0.18 * surfFactor;
        const vertZ = Math.min(60, (screenY * screenY) / (3600 * scaleFactor)) * surfFactor;
        const totalZ = Math.min(360, baseZ + cylZ + vertZ);

        // Inverted tilts along arc: tilts into curve ONLY during surf, otherwise normal flat orientation
        const velFlex = -cameraVelocityX * 0.04;
        const cylRotY = baseRy + ((normScreenX * CONFIG.YAW_COEFF) * surfFactor) + velFlex;
        const cylRotX = baseRx + ((normScreenY * CONFIG.PITCH_COEFF) * surfFactor);
        const cylRotZ = baseRz;

        // Radial center-outward stagger bloom
        const distFromCenter = Math.sqrt((normScreenX * normScreenX) + (normScreenY * normScreenY * 0.65));
        let tileBloomEase = 1.0;
        if (!gatePassed) {
          tileBloomEase = 0.0;
        } else if (flyInEase < 1.0) {
          const staggerDelaySec = distFromCenter * 0.25;
          const tileTimeNorm = Math.max(0, Math.min(1.0, (elapsedSec - staggerDelaySec) / 1.15));
          tileBloomEase = bezierEase(tileTimeNorm);
        }

        const isHovered = t.classList.contains('is-hovered');

        // Depth-based opacity: Far (~0.88), Mid (~0.93), Near (0.98), Hovered (1.0)
        const normZ = Math.max(0, Math.min(1, (totalZ + 400) / 600));
        const depthOpacity = 0.88 + normZ * 0.10;
        const hasActiveHover = field.classList.contains('has-hover');
        const finalOpacity = isHovered ? 1.0 : ((hasActiveHover ? depthOpacity * 0.35 : depthOpacity) * tileBloomEase);
        t.style.opacity = finalOpacity.toFixed(3);

        // Dynamic 3D Z-index: Derived directly from computed 3D depth
        const uniqueStackIndex = Math.round((totalZ + 2000) * 10) + i;
        t.style.zIndex = isHovered ? 9999 : uniqueStackIndex;

        // Visual depth & velocity-based softening filter (returns to pure sharpness at rest)
        const blurFilter = (!isHovered && motionBlurPx > 0.12) ? ` blur(${motionBlurPx.toFixed(2)}px)` : '';
        t.style.filter = isHovered
          ? 'brightness(1.08) saturate(1.05) drop-shadow(0px 18px 48px rgba(0,0,0,0.98))'
          : `brightness(${CONFIG.TILE_REST_BRIGHTNESS}) saturate(${CONFIG.TILE_REST_SATURATE}) drop-shadow(0px 16px 42px rgba(0,0,0,0.88))${blurFilter}`;

        // Tiles settle into their precise cylindrical yaw/pitch angles as the camera eases to a complete rest
        const inwardSettleX = (normScreenY >= 0 ? 1 : -1) * (1.0 - tileBloomEase) * 4.0;
        const inwardSettleY = (normScreenX >= 0 ? -1 : 1) * (1.0 - tileBloomEase) * 4.0;
        const finalRotX = cylRotX + inwardSettleX;
        const finalRotY = cylRotY + inwardSettleY;

        // Pure 3D transform with dynamic camera-relative rotation and parallax
        t.style.transform = `translate(-50%, -50%) translate3d(${tilePosX.toFixed(1)}px, ${posY.toFixed(1)}px, ${totalZ.toFixed(1)}px) rotateX(${finalRotX.toFixed(2)}deg) rotateY(${finalRotY.toFixed(2)}deg) rotateZ(${cylRotZ.toFixed(2)}deg) scale(1)`;
      });
    }

    animationFrameId = requestAnimationFrame(spaceLoop);
  }

  /* ═══════════════════════════════════════════════════════════════════════════
     6. VIEW FACTORIES & SPA ROUTER
     ═══════════════════════════════════════════════════════════════════════════ */

  function makeView(name) {
    let v = document.getElementById(`view-${name}`);
    if (!v) {
      v = document.createElement('div');
      v.id = `view-${name}`;
      v.className = 'view';
      v.setAttribute('data-view', name);
      getAppContainer().appendChild(v);
    } else if (!v.getAttribute('data-view')) {
      v.setAttribute('data-view', name);
    }
    views[name] = v;
    return v;
  }

  function setupSpaceView() {
    const spaceV = makeView('space');
    spaceV.innerHTML = `
      <div class="home-stage">
        <div class="field" id="field"></div>
      </div>
      <div class="space-center-desc" id="spaceCenterDesc" aria-live="polite">
        <h2 class="sc-title" id="spaceCenterTitle">TITLE</h2>
        <p class="sc-desc" id="spaceCenterDescText"></p>
        <div class="sc-cat" id="spaceCenterCat">CATEGORY</div>
      </div>
    `;
    stage = spaceV.querySelector('.home-stage');
    if (stage) {
      updateStagePerspective();
    }
    field = spaceV.querySelector('#field');

    const centerDesc = spaceV.querySelector('#spaceCenterDesc');
    if (centerDesc) {
      centerDesc.addEventListener('click', () => {
        const slug = centerDesc.dataset.slug;
        if (slug) go('project', slug);
      });
    }

    if (window.SpaceEngine3D && stage) {
      if (spaceEngine3DInstance) {
        spaceEngine3DInstance.destroy();
        spaceEngine3DInstance = null;
      }
      if (field) field.style.display = 'none';

      const spaceTiles = getSpaceTiles();
      spaceEngine3DInstance = new window.SpaceEngine3D(stage, {
        projects: spaceTiles,
        layout: LAYOUT,
        onHoverTile: (proj) => {
          if (proj) {
            const targetSlug = proj.targetSlug || proj.targetProject || proj.project || proj.slug || '';
            const targetProj = PROJECTS.find(p => p.slug === targetSlug) || proj;
            showCenterDesc(targetProj);
          } else {
            hideCenterDesc();
          }
        },
        onClickTile: (proj) => {
          if (proj) {
            const slug = proj.targetSlug || proj.targetProject || proj.project || proj.slug || '';
            if (slug) go('project', slug);
          }
        }
      });
    } else {
      renderField();
    }
  }

  function updateStagePerspective() {
    if (!stage) return;
    const vh = window.innerHeight;
    // 50° vertical FOV matching Three.js reference camera
    const fovRad = (50 / 2) * (Math.PI / 180);
    const cameraDist = Math.round((vh / 2) / Math.tan(fovRad));
    const finalPerspective = Math.max(760, Math.min(1200, cameraDist));
    stage.style.perspective = `${finalPerspective}px`;
    stage.style.setProperty('--stage-perspective', `${finalPerspective}px`);
  }

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      updateStagePerspective();
      if (activeView === 'space' && !spaceEngine3DInstance) {
        renderField();
      }
    }, 120);
  });

  let indexPreviewRafId = null;

  function setupIndexView() {
    const indexV = makeView('index');
    indexV.innerHTML = `
      <button class="index-back-btn a-arrow-text" aria-label="Back to space view" data-cursor="Back">
        <svg class="a-arrow-text_arrow" viewBox="0 0 9 8" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <path d="M1.17188 4.08594H8.67188" stroke="currentColor" stroke-width="1.2"/>
          <path d="M4.08564 7.17218L0.999396 4.08594L4.08564 0.999698" stroke="currentColor" stroke-width="1.2"/>
        </svg>
        <span class="a-arrow-text_title">BACK</span>
        <span class="a-arrow-text_caption">TO SPACE VIEW</span>
      </button>
      <div class="index-hover-preview" id="indexHoverPreview" aria-hidden="true">
        <div class="index-preview-card" id="indexPreviewCard">
          <div class="index-preview-foreground-wrapper">
            <img class="index-preview-media img" alt="" decoding="async" style="display:none;" />
            <video class="index-preview-media vid" autoplay loop muted playsinline preload="metadata" style="display:none;"></video>
          </div>
        </div>
      </div>
      <div class="index-page-inner">
        <div class="index-list">
          ${getIndexProjects().map((p, i) => {
      const firstImg = (Array.isArray(p.images) && p.images.length > 0)
        ? (typeof p.images[0] === 'string' ? p.images[0] : (p.images[0].src || p.images[0].thumb || ''))
        : '';
      const bgSrc = p.indexThumb || p.thumb || firstImg || (p.media ? p.media.src : '');
      const poster = (p.media && p.media.poster) || p.thumb || '';
      const isVid = Boolean(bgSrc && (bgSrc.endsWith('.mp4') || bgSrc.endsWith('.webm')));
      const numSpaced = String(i + 1).padStart(3, '0').split('').join(' ');
      return `
              <div class="row" data-slug="${p.slug}" data-bg="${bgSrc}" data-poster="${poster}" data-is-vid="${isVid ? 'true' : 'false'}" data-index="${i}" data-cursor="Open" role="button" tabindex="0" aria-label="Open project ${p.title}" style="animation-delay: ${i * 38}ms;">
                <span class="n">${numSpaced}</span>
                <span class="name">${p.title}</span>
              </div>
            `;
    }).join('')}
        </div>
      </div>
    `;

    const backBtn = indexV.querySelector('.index-back-btn');
    if (backBtn) {
      backBtn.addEventListener('click', () => go('space'));
    }

    const previewWrap = indexV.querySelector('#indexHoverPreview');
    const previewCard = indexV.querySelector('#indexPreviewCard');
    const indexList = indexV.querySelector('.index-list');
    const inner = indexV.querySelector('.index-page-inner');

    let mouseX = window.innerWidth * 0.5;
    let mouseY = window.innerHeight * 0.35;
    let targetX = mouseX;
    let targetY = mouseY;
    let currentX = mouseX;
    let currentY = mouseY;
    let activeRow = null;
    let currentLayerName = 'a';
    let currentLoadedSlug = null;
    let selectedRowIdx = -1;

    const allIndexProjects = getIndexProjects();
    function preloadAdjacent(idx) {
      if (!allIndexProjects.length) return;
      const nextIdx = (idx + 1) % allIndexProjects.length;
      const prevIdx = (idx - 1 + allIndexProjects.length) % allIndexProjects.length;
      [nextIdx, prevIdx].forEach(i => {
        const p = allIndexProjects[i];
        if (!p) return;
        const firstImg = (Array.isArray(p.images) && p.images.length > 0)
          ? (typeof p.images[0] === 'string' ? p.images[0] : (p.images[0].src || p.images[0].thumb || ''))
          : '';
        const src = p.indexThumb || p.thumb || firstImg || (p.media ? p.media.src : '');
        if (src && !src.endsWith('.mp4') && !src.endsWith('.webm')) {
          const img = new Image();
          img.src = src;
        }
      });
    }

    const fgImg = previewCard ? previewCard.querySelector('.index-preview-media.img') : null;
    const fgVid = previewCard ? previewCard.querySelector('.index-preview-media.vid') : null;

    function setCardMedia(bgSrc, isVid, slug, poster) {
      if (!bgSrc || !previewCard) return;
      if (slug && slug === currentLoadedSlug) return;
      currentLoadedSlug = slug;

      if (isVid) {
        if (fgVid) {
          fgVid.src = bgSrc;
          if (poster) fgVid.poster = poster;
          fgVid.style.display = 'block';
          fgVid.currentTime = 0;
          fgVid.play().catch(() => {});
        }
        if (fgImg) {
          fgImg.style.display = 'none';
          fgImg.removeAttribute('src');
        }
      } else {
        if (fgVid) {
          fgVid.pause();
          fgVid.style.display = 'none';
          fgVid.removeAttribute('src');
        }
        if (fgImg) {
          fgImg.src = bgSrc;
          fgImg.style.display = 'block';
        }
      }
    }

    function hidePreview() {
      activeRow = null;
      currentLoadedSlug = null;
      selectedRowIdx = -1;
      if (indexList) indexList.classList.remove('has-hover');
      indexV.querySelectorAll('.row').forEach(r => r.classList.remove('is-hovered'));
      if (previewWrap) previewWrap.classList.remove('visible');
      if (fgVid) {
        fgVid.pause();
        fgVid.style.display = 'none';
        fgVid.removeAttribute('src');
      }
      if (fgImg) {
        fgImg.style.display = 'none';
        fgImg.removeAttribute('src');
      }
    }

    let lastPreviewFrameTime = performance.now();
    function renderPreviewFrame(now = performance.now()) {
      if (activeView !== 'index') {
        indexPreviewRafId = null;
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - lastPreviewFrameTime) / 1000));
      lastPreviewFrameTime = now;
      const alpha = 1 - Math.exp(-6.0 * dt);

      const dx = targetX - currentX;
      const dy = targetY - currentY;
      if (Math.abs(dx) > 0.08 || Math.abs(dy) > 0.08) {
        currentX += dx * alpha;
        currentY += dy * alpha;
        if (previewCard) {
          previewCard.style.transform = `translate3d(${currentX.toFixed(1)}px, ${currentY.toFixed(1)}px, 0)`;
        }
      }

      indexPreviewRafId = requestAnimationFrame(renderPreviewFrame);
    }

    function updateCardCoordinates(row, clientX, clientY) {
      if (!row || !previewCard) return;
      const rect = row.getBoundingClientRect();
      const cardW = previewCard.offsetWidth || 380;
      const cardH = previewCard.offsetHeight || 215;

      const rowCenterX = rect.left + (rect.width / 2);
      const rowCenterY = rect.top + (rect.height / 2);

      // Prefer cursor coordinates if valid (> 0), otherwise center on row
      const hasRealPointer = typeof clientX === 'number' && clientX > 0;
      const cursorX = hasRealPointer ? clientX : rowCenterX;
      const cursorY = typeof clientY === 'number' && clientY > 0 ? clientY : rowCenterY;

      // When hovering over the text: moving left moves the image left, moving right moves the image right
      const rawTargetX = cursorX - (cardW / 2);
      targetX = Math.max(20, Math.min(window.innerWidth - cardW - 20, rawTargetX));

      // Vertically align to hovered row with gentle cursor tracking
      const offY = (cursorY - rowCenterY) * 0.15;
      const rawTargetY = rowCenterY - (cardH / 2) + offY;
      targetY = Math.max(20, Math.min(window.innerHeight - cardH - 20, rawTargetY));
    }

    const rows = Array.from(indexV.querySelectorAll('.row[data-slug]'));

    function selectRowByIndex(idx) {
      if (idx < 0 || idx >= rows.length) return;
      selectedRowIdx = idx;
      const targetRow = rows[idx];
      activeRow = targetRow;
      rows.forEach(r => r.classList.remove('is-hovered'));
      targetRow.classList.add('is-hovered');
      if (indexList) indexList.classList.add('has-hover');

      const bgSrc = targetRow.dataset.bg;
      const isVid = targetRow.dataset.isVid === 'true';
      const poster = targetRow.dataset.poster || '';
      setCardMedia(bgSrc, isVid, targetRow.dataset.slug, poster);

      updateCardCoordinates(targetRow);

      if (previewWrap && !previewWrap.classList.contains('visible')) {
        currentX = targetX;
        currentY = targetY;
      }

      if (previewWrap) previewWrap.classList.add('visible');

      if (!indexPreviewRafId) {
        indexPreviewRafId = requestAnimationFrame(renderPreviewFrame);
      }

      preloadAdjacent(idx);
      targetRow.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }

    rows.forEach((row, i) => {
      row.addEventListener('mouseenter', (e) => {
        activeRow = row;
        selectedRowIdx = i;
        rows.forEach(r => r.classList.remove('is-hovered'));
        row.classList.add('is-hovered');
        if (indexList) indexList.classList.add('has-hover');

        const bgSrc = row.dataset.bg;
        const isVid = row.dataset.isVid === 'true';
        const poster = row.dataset.poster || '';
        setCardMedia(bgSrc, isVid, row.dataset.slug, poster);

        updateCardCoordinates(row, e.clientX, e.clientY);

        // If not already visible, snap start position so it doesn't fly from far away
        if (previewWrap && !previewWrap.classList.contains('visible')) {
          currentX = targetX;
          currentY = targetY;
        }

        if (previewWrap) previewWrap.classList.add('visible');

        if (!indexPreviewRafId) {
          indexPreviewRafId = requestAnimationFrame(renderPreviewFrame);
        }

        preloadAdjacent(i);
      });

      row.addEventListener('mousemove', (e) => {
        updateCardCoordinates(row, e.clientX, e.clientY);
      });

      row.addEventListener('mouseleave', () => {
        row.classList.remove('is-hovered');
      });

      row.addEventListener('click', () => {
        go('project', row.dataset.slug);
      });

      row.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          go('project', row.dataset.slug);
        }
      });
    });

    indexV.addEventListener('mousemove', (e) => {
      if (activeRow) {
        updateCardCoordinates(activeRow, e.clientX, e.clientY);
      }
    });

    if (indexList) {
      indexList.addEventListener('mouseleave', hidePreview);
    }

    if (inner) {
      inner.addEventListener('mouseleave', hidePreview);
      inner.addEventListener('scroll', () => {
        if (activeRow) {
          updateCardCoordinates(activeRow);
        } else {
          hidePreview();
        }
      }, { passive: true });
    }

    indexV.addEventListener('mouseleave', hidePreview);

    const handleIndexKeyNav = (e) => {
      if (activeView !== 'index') return;
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const next = (selectedRowIdx + 1) % rows.length;
        selectRowByIndex(next);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prev = (selectedRowIdx - 1 + rows.length) % rows.length;
        selectRowByIndex(prev);
      } else if (e.key === 'Enter' || e.key === ' ') {
        if (selectedRowIdx >= 0 && selectedRowIdx < rows.length) {
          e.preventDefault();
          go('project', rows[selectedRowIdx].dataset.slug);
        }
      } else if (e.key === 'Escape') {
        go('space');
      }
    };
    window.addEventListener('keydown', handleIndexKeyNav);
  }

  function setupProjectView(slug) {
    const projV = makeView('project');
    const normalizedSlug = slug ? decodeURIComponent(slug).trim().toLowerCase().replace(/\s+/g, '-') : '';
    const resolvedSlug = (normalizedSlug === 'luminal-hr' || normalizedSlug === 'ui-ux-design') ? 'ui-and-ux-design' : (normalizedSlug === 'promotion-videos' || normalizedSlug === 'burnout' ? 'promotion-videos' : (normalizedSlug === 'behind-the-lens' ? 'modern-design-and-typography' : normalizedSlug));
    let p = PROJECTS.find(item => item.slug === resolvedSlug || item.slug === slug || item.slug === normalizedSlug) || PROJECTS[0];
    if (p && p.targetSlug) {
      const referred = PROJECTS.find(item => item.slug === p.targetSlug);
      if (referred) p = referred;
    }
    if (!p) return;

    const projIndex = PROJECTS.findIndex(item => item.slug === p.slug);
    const nextProj = PROJECTS[(projIndex + 1) % PROJECTS.length];

    const allItems = p.items || [];
    const mediaSrc = (p.media && p.media.src) ? p.media.src : (p.thumb || '');
    const isProjectAllVideo = allItems.length > 0 && allItems.every(it => it.type === 'play' || (it.src && it.src.endsWith('.mp4')));
    const isVideo = isProjectAllVideo || (allItems.length === 0 && ((p.media && p.media.type === 'video') || p.thumbType === 'video' || (mediaSrc && mediaSrc.endsWith('.mp4'))));

    const imageItems = !isVideo ? allItems : [];
    const isCarousel = imageItems.length > 1;
    const videoItems = isVideo ? allItems : [];

    const mediaHTML = isVideo
      ? `<video src="${mediaSrc}" controls autoplay loop muted playsinline poster="${p.media ? p.media.poster || '' : ''}"></video>`
      : (mediaSrc ? `<img src="${mediaSrc}" alt="${p.title}" />` : `<div class="ph"><span>${p.title}</span></div>`);

    let mediaSectionHTML = '';
    if (isCarousel) {
      const prevIdx = (imageItems.length - 1) % imageItems.length;
      const nextIdx = 1 % imageItems.length;
      const prevItem = imageItems[prevIdx];
      const curItem = imageItems[0];
      const nextItem = imageItems[nextIdx];

      mediaSectionHTML = `
        <div class="proj-stage-container">
          <div class="proj-stage-wrapper">
            <button class="proj-carousel-arrow prev-arrow" aria-label="Previous image" data-cursor="Prev">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="15 18 9 12 15 6"></polyline>
              </svg>
            </button>

            <div class="proj-stage-track">
              <div class="proj-stage-card stage-card-prev" title="Previous: ${prevItem.title}">
                <img src="${prevItem.thumb || prevItem.src || prevItem.url}" alt="${prevItem.title}" />
              </div>

              <div class="proj-stage-card stage-card-center">
                <div class="proj-media" title="Click to view full image in new tab">
                  <img class="proj-media-backdrop" src="${curItem.src || curItem.url || mediaSrc}" alt="" aria-hidden="true" />
                  <img class="proj-media-sharp" src="${curItem.src || curItem.url || mediaSrc}" alt="${curItem.title || p.title}" />
                </div>
              </div>

              <div class="proj-stage-card stage-card-next" title="Next: ${nextItem.title}">
                <img src="${nextItem.thumb || nextItem.src || nextItem.url}" alt="${nextItem.title}" />
              </div>
            </div>

            <button class="proj-carousel-arrow next-arrow" aria-label="Next image" data-cursor="Next">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="9 18 15 12 9 6"></polyline>
              </svg>
            </button>
          </div>

          <div class="proj-media-caption">
            <span class="proj-media-counter">01 / ${String(imageItems.length).padStart(2, '0')}</span>
            <span class="proj-media-title">${curItem.title || p.title}</span>
          </div>
          <div class="proj-dot-nav">
            ${imageItems.map((_, i) => `<span class="dot ${i === 0 ? 'active' : ''}" data-idx="${i}"></span>`).join('')}
          </div>
        </div>
        <div class="proj-thumb-strip">
          ${imageItems.map((it, idx) => `
            <div class="proj-thumb-card ${idx === 0 ? 'active' : ''}" data-idx="${idx}" title="${it.title}">
              <img src="${it.thumb || it.src || it.url}" alt="${it.title}" loading="lazy" />
            </div>
          `).join('')}
        </div>
      `;
    } else if (isVideo) {
      const curItem = videoItems[0] || { title: p.title, src: mediaSrc };
      const showArrows = videoItems.length > 1;
      mediaSectionHTML = `
        <div class="proj-video-stage">
          <div class="proj-stage-wrapper">
            ${showArrows ? `
              <button class="proj-carousel-arrow prev-arrow" aria-label="Previous video" data-cursor="Prev" title="Previous video (←)">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="15 18 9 12 15 6"></polyline>
                </svg>
              </button>
            ` : ''}

            <div class="proj-stage-card stage-card-center proj-media is-video">
              <div class="proj-video-player-frame">
                <video class="proj-video-main" src="${curItem.src || mediaSrc}" preload="metadata" playsinline muted autoplay poster="${p.media ? p.media.poster || '' : ''}"></video>
                <div class="proj-video-controls">
                  <button class="proj-video-play-btn" aria-label="Play or pause">
                    <svg class="icon-play" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="display:none;"><polygon points="5 3 19 12 5 21 5 3" fill="currentColor"></polygon></svg>
                    <svg class="icon-pause" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="4" width="4" height="16" fill="currentColor"></rect><rect x="14" y="4" width="4" height="16" fill="currentColor"></rect></svg>
                  </button>
                  <div class="proj-video-timeline">
                    <div class="proj-video-buffered" style="width: 0%;"></div>
                    <div class="proj-video-progress" style="width: 0%;"></div>
                    <div class="proj-video-handle" style="left: 0%;"></div>
                  </div>
                  <div class="proj-video-time">
                    <span class="proj-time-cur">0:00</span>
                    <span class="proj-video-time-sep">/</span>
                    <span class="proj-time-dur">0:00</span>
                  </div>
                </div>
              </div>
            </div>

            ${showArrows ? `
              <button class="proj-carousel-arrow next-arrow" aria-label="Next video" data-cursor="Next" title="Next video (→)">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="9 18 15 12 9 6"></polyline>
                </svg>
              </button>
            ` : ''}
          </div>

          ${videoItems.length > 0 ? `
            <div class="proj-media-caption">
              <span class="proj-media-counter">01 / ${String(videoItems.length).padStart(2, '0')}</span>
              <span class="proj-media-title">${curItem.title || p.title}</span>
            </div>
            ${videoItems.length > 1 ? `
              <div class="proj-dot-nav">
                ${videoItems.map((_, i) => `<span class="dot ${i === 0 ? 'active' : ''}" data-idx="${i}"></span>`).join('')}
              </div>
            ` : ''}
          ` : ''}
        </div>
      `;
    } else {
      mediaSectionHTML = `
        <div class="proj-stage-container proj-single-stage">
          <div class="proj-stage-wrapper">
            <div class="proj-stage-card stage-card-center">
              <div class="proj-media">
                <img class="proj-media-backdrop" src="${mediaSrc}" alt="" aria-hidden="true" />
                <img class="proj-media-sharp" src="${mediaSrc}" alt="${p.title}" />
              </div>
            </div>
          </div>
          <div class="proj-media-caption">
            <span class="proj-media-counter">01 / 01</span>
            <span class="proj-media-title">${p.title}</span>
          </div>
        </div>
      `;
    }

    const itemsHTML = (p.items || []).map((it, i) => `
      <div class="track-row ${it.type === 'view' ? 'view' : ''} ${isVideo && i === 0 ? 'is-playing' : ''}" data-idx="${i}">
        <div class="track-left">
          <span class="num">${String(i + 1).padStart(3, '0')}</span>
          <span class="tname">${it.title}</span>
        </div>
        <button class="playmini" aria-label="${it.type === 'view' ? 'View' : 'Play'}">
          ${it.type === 'view'
        ? `<span>${it.meta || 'VIEW'}</span>`
        : `
              <svg class="icon-play" viewBox="0 0 24 24" style="${isVideo && i === 0 ? 'display:none;' : ''}"><polygon points="7 5 19 12 7 19 7 5"></polygon></svg>
              <svg class="icon-pause" viewBox="0 0 24 24" style="${isVideo && i === 0 ? 'display:block;' : 'display:none;'}"><rect x="6" y="5" width="4" height="14"></rect><rect x="14" y="5" width="4" height="14"></rect></svg>
            `
      }
        </button>
        <span class="time">${it.meta || '0:00'}</span>
      </div>
    `).join('');

    projV.innerHTML = `
      <div class="project-page">
        <button class="back-link">
          <span class="back-arrow">← BACK</span>
          <span class="back-sub">TO ALL PROJECTS</span>
        </button>
        <div class="corner-badge" aria-hidden="true">
          <svg viewBox="0 0 100 100" class="badge-svg">
            <path id="projBadgeCircle" d="M 50, 50 m -37, 0 a 37,37 0 1,1 74,0 a 37,37 0 1,1 -74,0" fill="transparent" />
            <text class="badge-text">
              <textPath href="#projBadgeCircle" startOffset="0%">
                ${SITE.soundBadgeText || 'THE SOUND BEHIND CO • THE SOUND BEHIND CO • '}
              </textPath>
            </text>
          </svg>
          <span class="badge-dot"></span>
        </div>
        <header class="proj-head">
          <h1 class="title">${p.title}</h1>
          ${p.short ? `<p class="proj-short">${p.short}</p>` : ''}
          ${(p.description || p.moreInfo) ? `
            <button class="more-info-toggle">
              <span class="plus">+</span>
              <span class="lbl">MORE INFO</span>
            </button>
            <div class="more-info-panel">
              ${p.description ? `<p class="desc">${p.description}</p>` : ''}
              ${p.moreInfo ? `<p>${p.moreInfo}</p>` : ''}
            </div>
          ` : ''}
        </header>
        ${mediaSectionHTML}
        ${itemsHTML ? `<div class="track-list">${itemsHTML}</div>` : ''}
      </div>
    `;

    projV.querySelector('.back-link').addEventListener('click', () => {
      go(previousView === 'index' ? 'index' : 'space');
    });

    const moreToggle = projV.querySelector('.more-info-toggle');
    if (moreToggle) {
      moreToggle.addEventListener('click', () => {
        const panel = projV.querySelector('.more-info-panel');
        const plus = moreToggle.querySelector('.plus');
        if (panel) {
          panel.classList.toggle('open');
          if (plus) plus.textContent = panel.classList.contains('open') ? '−' : '+';
        }
      });
    }

    const nextProjBtn = projV.querySelector('.next-project');
    if (nextProjBtn) {
      nextProjBtn.addEventListener('click', () => {
        go('project', nextProj.slug);
      });
    }

    let currentGalleryIdx = 0;
    function preloadNearby(idx) {
      if (!imageItems.length) return;
      const nextIdx = (idx + 1) % imageItems.length;
      const prevIdx = (idx - 1 + imageItems.length) % imageItems.length;
      const nextItem = imageItems[nextIdx];
      const prevItem = imageItems[prevIdx];
      if (nextItem && (nextItem.src || nextItem.url)) {
        const imgA = new Image();
        imgA.src = nextItem.src || nextItem.url;
      }
      if (prevItem && (prevItem.src || prevItem.url)) {
        const imgB = new Image();
        imgB.src = prevItem.src || prevItem.url;
      }
    }

    function updateGallery(newIdx, dir = 'next') {
      if (!imageItems.length) return;
      currentGalleryIdx = (newIdx + imageItems.length) % imageItems.length;
      const cur = imageItems[currentGalleryIdx];
      const prev = imageItems[(currentGalleryIdx - 1 + imageItems.length) % imageItems.length];
      const next = imageItems[(currentGalleryIdx + 1) % imageItems.length];
      const targetSrc = cur.src || cur.url || mediaSrc;

      // Update Center Spotlight Image/Video with 400ms cross-fade and 20px horizontal slide
      const isCurVideo = cur.type === 'play' || (targetSrc && (targetSrc.endsWith('.mp4') || targetSrc.endsWith('.webm')));
      const centerMediaBox = projV.querySelector('.stage-card-center .proj-media');
      if (centerMediaBox) {
        if (isCurVideo) {
          centerMediaBox.classList.add('is-video');
          centerMediaBox.style.cursor = 'default';
          centerMediaBox.innerHTML = `
            <video class="proj-video-main" src="${targetSrc}" controls autoplay loop muted playsinline poster="${cur.poster || cur.thumb || ''}"></video>
          `;
        } else {
          centerMediaBox.classList.remove('is-video');
          centerMediaBox.style.cursor = 'pointer';
          centerMediaBox.innerHTML = `
            <img class="proj-media-backdrop" src="${targetSrc}" alt="" aria-hidden="true" />
            <img class="proj-media-sharp ${dir === 'prev' ? 'slide-enter-prev' : 'slide-enter-next'}" src="${targetSrc}" alt="${cur.title || p.title}" decoding="async" />
          `;
        }
      }

      // Update Prev Side Card
      const prevCardImg = projV.querySelector('.stage-card-prev img');
      if (prevCardImg && prev) {
        prevCardImg.src = prev.thumb || prev.src || prev.url;
        prevCardImg.alt = prev.title || '';
      }

      // Update Next Side Card
      const nextCardImg = projV.querySelector('.stage-card-next img');
      if (nextCardImg && next) {
        nextCardImg.src = next.thumb || next.src || next.url;
        nextCardImg.alt = next.title || '';
      }

      // Preload next/prev images in background for native resolution instant responsiveness
      preloadNearby(currentGalleryIdx);

      const counterEl = projV.querySelector('.proj-media-caption .proj-media-counter');
      if (counterEl) {
        counterEl.textContent = `${String(currentGalleryIdx + 1).padStart(2, '0')} / ${String(imageItems.length).padStart(2, '0')}`;
      }
      const titleEl = projV.querySelector('.proj-media-caption .proj-media-title');
      if (titleEl) {
        titleEl.textContent = cur.title || p.title;
      }
      projV.querySelectorAll('.proj-thumb-card').forEach((card, ci) => {
        card.classList.toggle('active', ci === currentGalleryIdx);
        if (ci === currentGalleryIdx) {
          card.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
        }
      });
      projV.querySelectorAll('.proj-dot-nav .dot').forEach((d, di) => {
        d.classList.toggle('active', di === currentGalleryIdx);
      });
      projV.querySelectorAll('.track-row').forEach((r, ri) => {
        r.classList.toggle('is-playing', ri === currentGalleryIdx);
      });
    }

    if (isCarousel) {
      const prevBtn = projV.querySelector('.proj-carousel-arrow.prev-arrow');
      if (prevBtn) {
        prevBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          updateGallery(currentGalleryIdx - 1, 'prev');
        });
      }

      const nextBtn = projV.querySelector('.proj-carousel-arrow.next-arrow');
      if (nextBtn) {
        nextBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          updateGallery(currentGalleryIdx + 1, 'next');
        });
      }

      const prevSideCard = projV.querySelector('.stage-card-prev');
      if (prevSideCard) {
        prevSideCard.addEventListener('click', (e) => {
          e.stopPropagation();
          updateGallery(currentGalleryIdx - 1, 'prev');
        });
      }

      const nextSideCard = projV.querySelector('.stage-card-next');
      if (nextSideCard) {
        nextSideCard.addEventListener('click', (e) => {
          e.stopPropagation();
          updateGallery(currentGalleryIdx + 1, 'next');
        });
      }

      projV.querySelectorAll('.proj-thumb-card').forEach(card => {
        card.addEventListener('click', (e) => {
          e.stopPropagation();
          const idx = parseInt(card.dataset.idx, 10);
          updateGallery(idx, idx > currentGalleryIdx ? 'next' : 'prev');
        });
      });

      projV.querySelectorAll('.proj-dot-nav .dot').forEach(dot => {
        dot.addEventListener('click', (e) => {
          e.stopPropagation();
          const idx = parseInt(dot.dataset.idx, 10);
          updateGallery(idx, idx > currentGalleryIdx ? 'next' : 'prev');
        });
      });

      const mediaBox = projV.querySelector('.stage-card-center .proj-media');
      if (mediaBox && !isVideo) {
        mediaBox.addEventListener('click', () => {
          if (mediaBox.classList.contains('is-video')) return;
          const cur = imageItems[currentGalleryIdx] || {};
          const fullSrc = cur.src || cur.url || mediaSrc;
          if (fullSrc) window.open(fullSrc, '_blank', 'noopener,noreferrer');
        });
      }

      // Touch swipe for mobile carousel
      const stageContainer = projV.querySelector('.proj-stage-container');
      if (stageContainer) {
        let touchStartX = null;
        stageContainer.addEventListener('touchstart', (e) => {
          touchStartX = e.touches[0].clientX;
        }, { passive: true });
        stageContainer.addEventListener('touchend', (e) => {
          if (touchStartX === null) return;
          const delta = e.changedTouches[0].clientX - touchStartX;
          if (delta > 40) updateGallery(currentGalleryIdx - 1, 'prev');
          else if (delta < -40) updateGallery(currentGalleryIdx + 1, 'next');
          touchStartX = null;
        }, { passive: true });
      }

      const handleKeyNav = (e) => {
        if (activeView !== 'project') return;
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
        if (e.key === 'ArrowLeft') updateGallery(currentGalleryIdx - 1, 'prev');
        if (e.key === 'ArrowRight') updateGallery(currentGalleryIdx + 1, 'next');
      };
      window.addEventListener('keydown', handleKeyNav);
    }

    let currentVideoIdx = 0;
    const formatVideoTime = (sec) => {
      if (!sec || isNaN(sec)) return '0:00';
      const m = Math.floor(sec / 60);
      const s = Math.floor(sec % 60);
      return `${m}:${s.toString().padStart(2, '0')}`;
    };

    function setupCustomVideoPlayer() {
      const videoEl = projV.querySelector('.proj-video-player-frame video.proj-video-main') || projV.querySelector('.proj-video-player-frame video:not(.proj-media-backdrop)') || projV.querySelector('.proj-video-player-frame video');
      if (!videoEl) return;

      const playBtn = projV.querySelector('.proj-video-play-btn');
      const iconPlay = playBtn ? playBtn.querySelector('.icon-play') : null;
      const iconPause = playBtn ? playBtn.querySelector('.icon-pause') : null;
      const timelineEl = projV.querySelector('.proj-video-timeline');
      const progEl = projV.querySelector('.proj-video-progress');
      const buffEl = projV.querySelector('.proj-video-buffered');
      const handEl = projV.querySelector('.proj-video-handle');
      const timeCurEl = projV.querySelector('.proj-time-cur');
      const timeDurEl = projV.querySelector('.proj-time-dur');
      const controlsEl = projV.querySelector('.proj-video-controls');

      let vAnimId = null;
      const tick = () => {
        if (videoEl && videoEl.duration) {
          const cur = videoEl.currentTime;
          const dur = videoEl.duration;
          const pct = (cur / dur) * 100;
          if (progEl) progEl.style.width = `${pct}%`;
          if (handEl) handEl.style.left = `${pct}%`;
          if (timeCurEl) timeCurEl.textContent = formatVideoTime(cur);
          if (timeDurEl) timeDurEl.textContent = formatVideoTime(dur);
          if (videoEl.buffered.length > 0 && buffEl) {
            const bPct = (videoEl.buffered.end(videoEl.buffered.length - 1) / dur) * 100;
            buffEl.style.width = `${bPct}%`;
          }
        }
        if (videoEl && !videoEl.paused && !videoEl.ended) {
          vAnimId = requestAnimationFrame(tick);
        }
      };

      const togglePlay = () => {
        if (videoEl.paused) {
          videoEl.play().catch(() => {});
        } else {
          videoEl.pause();
        }
      };

      if (playBtn) {
        playBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          togglePlay();
        });
      }

      videoEl.addEventListener('click', (e) => {
        e.stopPropagation();
        togglePlay();
      });

      videoEl.addEventListener('play', () => {
        if (iconPlay) iconPlay.style.display = 'none';
        if (iconPause) iconPause.style.display = 'block';
        vAnimId = requestAnimationFrame(tick);
      });

      videoEl.addEventListener('pause', () => {
        if (iconPlay) iconPlay.style.display = 'block';
        if (iconPause) iconPause.style.display = 'none';
        if (vAnimId) cancelAnimationFrame(vAnimId);
      });

      videoEl.addEventListener('loadedmetadata', () => {
        if (timeDurEl) timeDurEl.textContent = formatVideoTime(videoEl.duration);
        if (timeCurEl) timeCurEl.textContent = formatVideoTime(videoEl.currentTime);
      });

      videoEl.addEventListener('progress', () => {
        if (videoEl.duration && videoEl.buffered.length > 0 && buffEl) {
          const bPct = (videoEl.buffered.end(videoEl.buffered.length - 1) / videoEl.duration) * 100;
          buffEl.style.width = `${bPct}%`;
        }
      });

      // Click to seek and drag scrub
      const seek = (clientX) => {
        if (!timelineEl || !videoEl.duration) return;
        const rect = timelineEl.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        videoEl.currentTime = ratio * videoEl.duration;
        const pct = ratio * 100;
        if (progEl) progEl.style.width = `${pct}%`;
        if (handEl) handEl.style.left = `${pct}%`;
        if (timeCurEl) timeCurEl.textContent = formatVideoTime(videoEl.currentTime);
      };

      if (timelineEl) {
        timelineEl.addEventListener('mousedown', (e) => {
          e.stopPropagation();
          if (controlsEl) controlsEl.classList.add('is-scrubbing');
          timelineEl.classList.add('is-scrubbing');
          seek(e.clientX);

          const onMouseMove = (ev) => seek(ev.clientX);
          const onMouseUp = () => {
            if (controlsEl) controlsEl.classList.remove('is-scrubbing');
            timelineEl.classList.remove('is-scrubbing');
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('mouseup', onMouseUp);
          };
          window.addEventListener('mousemove', onMouseMove);
          window.addEventListener('mouseup', onMouseUp);
        });
      }

      // Spacebar play/pause
      const handleSpaceKey = (e) => {
        if (activeView !== 'project') return;
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
        if (e.code === 'Space' || e.key === ' ') {
          e.preventDefault();
          togglePlay();
        }
      };
      window.addEventListener('keydown', handleSpaceKey);
    }

    function updateVideo(newIdx) {
      if (!videoItems.length) return;
      currentVideoIdx = (newIdx + videoItems.length) % videoItems.length;
      const cur = videoItems[currentVideoIdx];
      const videoEl = projV.querySelector('.proj-video-player-frame video.proj-video-main') || projV.querySelector('.proj-video-player-frame video:not(.proj-media-backdrop)') || projV.querySelector('.proj-video-player-frame video');
      if (videoEl && cur && (cur.src || cur.url)) {
        const targetSrc = cur.src || cur.url;
        const currentSrc = videoEl.getAttribute('src');
        if (currentSrc !== targetSrc) {
          videoEl.src = targetSrc;
        }
        videoEl.currentTime = 0;
        videoEl.muted = true;
        videoEl.play().catch(() => {});
      }

      const counterEl = projV.querySelector('.proj-video-stage .proj-media-caption .proj-media-counter') || projV.querySelector('.proj-video-stage .proj-media-counter');
      if (counterEl) {
        counterEl.textContent = `${String(currentVideoIdx + 1).padStart(2, '0')} / ${String(videoItems.length).padStart(2, '0')}`;
      }
      const titleEl = projV.querySelector('.proj-video-stage .proj-media-caption .proj-media-title') || projV.querySelector('.proj-video-stage .proj-media-title');
      if (titleEl) {
        titleEl.textContent = cur.title || p.title;
      }
      const videoBackdrop = projV.querySelector('.proj-video-player-frame .proj-media-backdrop');
      if (videoBackdrop && cur) {
        if (cur.poster || cur.thumb) {
          videoBackdrop.src = cur.poster || cur.thumb;
        } else if (cur.src || cur.url) {
          videoBackdrop.src = `${cur.src || cur.url}#t=0.001`;
        }
      }
      projV.querySelectorAll('.proj-video-stage .proj-dot-nav .dot').forEach((d, di) => {
        d.classList.toggle('active', di === currentVideoIdx);
      });

      projV.querySelectorAll('.track-row').forEach((r, ri) => {
        const isMatch = ri === currentVideoIdx;
        r.classList.toggle('is-playing', isMatch);
        const iconPlay = r.querySelector('.icon-play');
        const iconPause = r.querySelector('.icon-pause');
        if (iconPlay) iconPlay.style.display = isMatch ? 'none' : 'block';
        if (iconPause) iconPause.style.display = isMatch ? 'block' : 'none';
      });
    }

    if (isVideo) {
      setupCustomVideoPlayer();

      if (videoItems.length > 1) {
        const prevVideoBtn = projV.querySelector('.proj-video-stage .prev-arrow');
        if (prevVideoBtn) {
          prevVideoBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            updateVideo(currentVideoIdx - 1);
          });
        }

        const nextVideoBtn = projV.querySelector('.proj-video-stage .next-arrow');
        if (nextVideoBtn) {
          nextVideoBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            updateVideo(currentVideoIdx + 1);
          });
        }

        projV.querySelectorAll('.proj-video-stage .proj-dot-nav .dot').forEach(dot => {
          dot.addEventListener('click', (e) => {
            e.stopPropagation();
            const idx = parseInt(dot.dataset.idx, 10);
            updateVideo(idx);
          });
        });

        // Touch swipe for mobile video
        const videoStage = projV.querySelector('.proj-video-stage');
        if (videoStage) {
          let touchStartX = null;
          videoStage.addEventListener('touchstart', (e) => {
            touchStartX = e.touches[0].clientX;
          }, { passive: true });
          videoStage.addEventListener('touchend', (e) => {
            if (touchStartX === null) return;
            const delta = e.changedTouches[0].clientX - touchStartX;
            if (delta > 40) updateVideo(currentVideoIdx - 1);
            else if (delta < -40) updateVideo(currentVideoIdx + 1);
            touchStartX = null;
          }, { passive: true });
        }

        const handleVideoKeyNav = (e) => {
          if (activeView !== 'project') return;
          if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
          if (e.key === 'ArrowLeft') updateVideo(currentVideoIdx - 1);
          if (e.key === 'ArrowRight') updateVideo(currentVideoIdx + 1);
        };
        window.addEventListener('keydown', handleVideoKeyNav);
      }
    }

    projV.querySelectorAll('.track-row').forEach(row => {
      row.addEventListener('click', () => {
        const idx = parseInt(row.dataset.idx, 10);
        if (isCarousel) {
          updateGallery(idx);
          return;
        }
        if (isVideo) {
          updateVideo(idx);
          return;
        }
        const itemData = (p.items || [])[idx];
        if (row.classList.contains('view')) {
          if (itemData && (itemData.src || itemData.url)) {
            const mediaImg = projV.querySelector('.proj-media img');
            if (mediaImg) {
              mediaImg.src = itemData.src || itemData.url;
            }
          }
          projV.querySelectorAll('.track-row').forEach(r => r.classList.remove('is-playing'));
          row.classList.add('is-playing');
          return;
        }
        const btn = row.querySelector('.playmini');
        if (!btn) return;
        const iconPlay = btn.querySelector('.icon-play');
        const iconPause = btn.querySelector('.icon-pause');
        const isPlaying = row.classList.contains('is-playing');

        projV.querySelectorAll('.track-row').forEach(r => {
          r.classList.remove('is-playing');
          const p = r.querySelector('.icon-play');
          const pa = r.querySelector('.icon-pause');
          if (p) p.style.display = 'block';
          if (pa) pa.style.display = 'none';
        });

        if (!isPlaying) {
          row.classList.add('is-playing');
          if (iconPlay) iconPlay.style.display = 'none';
          if (iconPause) iconPause.style.display = 'block';
          const videoEl = projV.querySelector('.proj-media video');
          if (videoEl && itemData && (itemData.src || itemData.url) && itemData.src !== '#' && itemData.url !== '#') {
            const targetSrc = itemData.src || itemData.url;
            const currentSrc = videoEl.getAttribute('src');
            if (currentSrc !== targetSrc) {
              videoEl.src = targetSrc;
            }
            videoEl.play().catch(() => {});
          }
        } else {
          const videoEl = projV.querySelector('.proj-media video');
          if (videoEl) {
            videoEl.pause();
          }
        }
      });
    });

    const videoEl = projV.querySelector('.proj-media video');
    if (videoEl) {
      videoEl.addEventListener('play', () => {
        const cur = videoEl.getAttribute('src') || videoEl.currentSrc || '';
        projV.querySelectorAll('.track-row').forEach((r, ri) => {
          const item = (p.items || [])[ri];
          const isCurrent = item && (cur.endsWith(encodeURI(item.src || '')) || cur.endsWith(item.src || '') || (ri === 0 && !cur));
          r.classList.toggle('is-playing', Boolean(isCurrent));
          const pIcon = r.querySelector('.icon-play');
          const paIcon = r.querySelector('.icon-pause');
          if (pIcon) pIcon.style.display = isCurrent ? 'none' : 'block';
          if (paIcon) paIcon.style.display = isCurrent ? 'block' : 'none';
        });
      });
      videoEl.addEventListener('pause', () => {
        projV.querySelectorAll('.track-row').forEach(r => {
          r.classList.remove('is-playing');
          const pIcon = r.querySelector('.icon-play');
          const paIcon = r.querySelector('.icon-pause');
          if (pIcon) pIcon.style.display = 'block';
          if (paIcon) paIcon.style.display = 'none';
        });
      });
    }
  }

  let aboutScrollAbort = null;

  function setupAboutView() {
    if (aboutScrollAbort) aboutScrollAbort.abort();
    aboutScrollAbort = new AbortController();
    const { signal } = aboutScrollAbort;
    const aboutV = makeView('about');

    // Build Zapf-Humanist Headline
    let headlineHTML = '';
    const hl = SITE.aboutHeadline;
    if (hl && typeof hl === 'object' && hl.line1 && hl.line2) {
      const line1 = `<div class="about-hero-line about-hero-line--1">
        <span class="zapf-display">${hl.line1.name || 'SRIRAM'}</span>
        <span class="about-connector">${hl.line1.connector || 'IS A'}</span>
      </div>`;
      const line2 = `<div class="about-hero-line about-hero-line--2">
        <span class="zapf-display">${hl.line2.role || 'DESIGNER'}</span>
        <span class="about-connector">${hl.line2.connector || 'FOR'}</span>
        <span class="zapf-display">${hl.line2.media || 'ALL MEDIA'}</span>
      </div>`;
      const sublineItems = Array.isArray(hl.subline) ? hl.subline.map(item => `
        <span class="about-connector">${item.connector}</span>
        <span class="zapf-sub-display">${item.text}</span>
      `).join(' ') : '';
      const subline = sublineItems ? `<div class="about-hero-subline">${sublineItems}</div>` : '';
      headlineHTML = line1 + line2 + subline;
    } else if (Array.isArray(hl)) {
      headlineHTML = hl.map(frag => {
        if (typeof frag === 'string') return `<span class="zapf-display">${frag}</span>`;
        return frag.size === 'small'
          ? `<span class="about-connector">${frag.text}</span>`
          : `<span class="zapf-display">${frag.text}</span>`;
      }).join(' ');
    } else {
      headlineHTML = `
        <div class="about-hero-line about-hero-line--1">
          <span class="zapf-display">SRIRAM</span>
          <span class="about-connector">IS A</span>
        </div>
        <div class="about-hero-line about-hero-line--2">
          <span class="zapf-display">DESIGNER</span>
          <span class="about-connector">FOR</span>
          <span class="zapf-display">ALL MEDIA</span>
        </div>
        <div class="about-hero-subline">
          <span class="about-connector">AS WELL AS</span>
          <span class="zapf-sub-display">VIDEO EDITOR</span>
          <span class="about-connector">AND</span>
          <span class="zapf-sub-display">VISUAL CRAFTSMAN</span>
        </div>
      `;
    }

    // Top projects for orbit cards in Section 3
    const orbitSlugs = ['team-never-enough', 'ui-and-ux-design', 'promotion-videos', 'graphical-design', 'modern-design-and-typography', 'creative-direction'];
    const orbitProjects = orbitSlugs.map(slug => PROJECTS.find(p => p.slug === slug)).filter(Boolean);
    const orbitCardsHTML = orbitProjects.map((p, i) => {
      const thumb = p.thumb || (p.media && p.media.src) || '';
      return `
        <div class="about-orbit-card about-orbit-card--${i + 1}" data-slug="${p.slug}" tabindex="0" role="button" aria-label="View project ${p.title}">
          <div class="orbit-card-inner">
            <div class="orbit-card-thumb-wrap">
              <img src="${thumb}" alt="${p.title}" class="orbit-card-img" loading="lazy" />
            </div>
            <div class="orbit-card-meta">
              <span class="orbit-card-num">00${i + 1}</span>
              <span class="orbit-card-title">${p.title}</span>
              <span class="orbit-card-cat">${p.category}</span>
            </div>
          </div>
        </div>
      `;
    }).join('');

    const isSubsite = window.location.pathname.includes('/uiux/') || window.location.pathname.includes('/video-editor/');
    const basePath = isSubsite ? '../' : './';
    let aboutBgSrc = SITE.aboutBg || 'media/about-hero-bg.jpg';
    if (!aboutBgSrc.startsWith('http') && !aboutBgSrc.startsWith('/') && !aboutBgSrc.startsWith('.')) {
      aboutBgSrc = basePath + aboutBgSrc;
    }

    aboutV.innerHTML = `
      <div class="about-page">
        <!-- Fixed Right-Side Custom Scrollbar for all About sections -->
        <div class="o-about-section-indicator" role="scrollbar" aria-label="About page scrollbar" aria-controls="about" aria-orientation="vertical" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" tabindex="0">
          <button type="button" class="scrollbar-cap scrollbar-cap--top" aria-label="Scroll to top" title="Top"></button>
          <div class="line-wrapper">
            <div class="o-about-section-indicator-item is-active" data-sec-idx="0" role="button" tabindex="0">
              <span class="item-indicator"></span>
              <span class="item-title">MEANING IN EVERY DETAIL</span>
            </div>
            <div class="o-about-section-indicator-item" data-sec-idx="1" role="button" tabindex="0">
              <span class="item-indicator"></span>
              <span class="item-title">FOUNDATIONS & RHYTHM</span>
            </div>
            <div class="o-about-section-indicator-item" data-sec-idx="2" role="button" tabindex="0">
              <span class="item-indicator"></span>
              <span class="item-title">INTERFACE ARCHITECTURE</span>
            </div>
            <div class="o-about-section-indicator-item" data-sec-idx="3" role="button" tabindex="0">
              <span class="item-indicator"></span>
              <span class="item-title">DISCIPLINES ORBIT</span>
            </div>
            <div class="o-about-section-indicator-item" data-sec-idx="4" role="button" tabindex="0">
              <span class="item-indicator"></span>
              <span class="item-title">OUTREACH & CONNECT</span>
            </div>
            <div class="current-section-indicator" aria-hidden="true"></div>
          </div>
          <button type="button" class="scrollbar-cap scrollbar-cap--bottom" aria-label="Scroll to bottom" title="Bottom"></button>
        </div>

        <!-- Section 0: Fullscreen Hero -->
        <section class="about-section-wrap about-section-wrap--hero" id="about-sec-0">
          <div class="about-bg-layer revealed">
            <img class="about-bg-media" src="${aboutBgSrc}" alt="${SITE.name || 'Sriram MJ'} Multidisciplinary Designer" />
            <div class="about-bg-vignette"></div>
          </div>
          <div class="about-hero-content">
            <div class="about-hero-headline-wrap">
              <h1 class="about-hero-headline">${headlineHTML}</h1>
            </div>
          </div>
          <div class="about-scroll-hint" role="presentation">
            <span>SCROLL TO EXPLORE</span>
            <div class="scroll-arrow">↓</div>
          </div>
        </section>

        <!-- Section 1: Stepped Typography (Foundations & Rhythm) -->
        <section class="about-section-wrap about-section-wrap--stepped" id="about-sec-1">
          <div class="about-section-inner">
            <div class="about-sec-eyebrow">MEANING IN EVERY DETAIL</div>
            <div class="stepped-typography" aria-label="SRIRAM BELIEVES EVERY COLOR HAS A STORY TO TELL">
              <div class="stepped-row step-0"><span class="zapf-step">SRIRAM</span></div>
              <div class="stepped-row step-1"><span class="zapf-step">BELIEVES EVERY</span></div>
              <div class="stepped-row step-2"><span class="zapf-step">COLOR HAS</span></div>
              <div class="stepped-row step-3"><span class="zapf-step">A STORY</span></div>
              <div class="stepped-row step-4"><span class="zapf-step">TO TELL</span></div>
            </div>
            <div class="about-editorial-text-wrap">
              <p class="about-editorial-p">
                Sriram has a strong belief that every color carries meaning, and every element has a purpose. He pays attention to even the smallest details, often embedding meaning within the tiniest parts of his work. He creates primarily for self-satisfaction and personal expression, which makes every production a reflection of his personality, perspective, and character.
              </p>
              <p class="about-editorial-quote">
                “My work is not just something I create; it is a reflection of who I am.”
              </p>
            </div>
          </div>
        </section>

        <!-- Section 2: Stepped Typography (Interface Architecture) -->
        <section class="about-section-wrap about-section-wrap--stepped about-section-wrap--interface" id="about-sec-2">
          <div class="about-section-inner">
            <div class="about-sec-eyebrow text-center">SYSTEMATIC INTERACTION DESIGN</div>
            <div class="stepped-typography stepped-typography--alt" aria-label="STRUCTURING IDEAS INTO UI/UX THROUGH DIGITAL ARCHITECTURE">
              <div class="stepped-row step-alt-0"><span class="zapf-step">STRUCTURING IDEAS</span></div>
              <div class="stepped-row step-alt-1"><span class="zapf-step">INTO UI/UX</span></div>
              <div class="stepped-row step-alt-2"><span class="zapf-step">THROUGH DIGITAL</span></div>
              <div class="stepped-row step-alt-3"><span class="zapf-step">ARCHITECTURE</span></div>
            </div>
            <div class="about-editorial-text-wrap">
              <p class="about-editorial-p">
                I begin by structuring the idea and breaking the work into meaningful components. This allows me to organize content, define how each element connects within the UI, and establish a clear direction before moving into design. I then execute the plan, refine the details, and continuously iterate until the final result feels clear, intentional, and complete.
              </p>
            </div>
          </div>
        </section>

        <!-- Section 3: Disciplines Orbit (Showcase Cards) -->
        <section class="about-section-wrap about-section-wrap--orbit" id="about-sec-3">
          <div class="about-section-inner about-section-inner--wide">
            <div class="about-sec-eyebrow text-center">DISCIPLINES & SHOWCASE</div>
            <div class="about-orbit-center-statement">
              <h2 class="orbit-lead-text">EDITING, ARCHITECTING, AND CRAFTING ACROSS ALL MEDIA</h2>
              <p class="orbit-sub-text">COMBINING HIGH-OCTANE VIDEO EDITING, SYSTEMIC PRODUCT DESIGN, AND EXPERIMENTAL VISUALS</p>
            </div>
            <div class="about-orbit-grid">
              ${orbitCardsHTML}
            </div>
          </div>
        </section>

        <!-- Section 4: Socials & Outreach -->
        <section class="about-section-wrap about-section-wrap--socials" id="about-sec-4">
          <div class="about-section-inner">
            <div class="about-sec-eyebrow text-center">COLLABORATIONS & OUTREACH</div>
            <div class="about-socials-block">
              <div class="about-socials-lead">FOR</div>
              <div class="about-socials-display">MORE UPDATES</div>
              <div class="about-socials-sub">FOLLOW SRIRAM ON</div>
              <div class="about-socials-row">
                <a href="https://www.instagram.com/delusional.efx?stkn=MW82b2ttZW9vdnNuaw==" target="_blank" rel="noopener noreferrer" class="about-social-pill">INSTAGRAM</a>
                <span class="about-social-or">OR</span>
                <a href="https://www.linkedin.com/in/sriram-m-j-5491a7322/" target="_blank" rel="noopener noreferrer" class="about-social-pill">LINKEDIN</a>
                <span class="about-social-or">OR</span>
                <a href="https://mail.google.com/mail/?view=cm&amp;fs=1&amp;to=srirammj221@gmail.com&amp;su=Portfolio%20Inquiry%20%E2%80%93%20Collaboration%20with%20Sriram%20MJ&amp;body=Hello%20Sriram%2C%0A%0AI%20came%20across%20your%20portfolio%20and%20would%20like%20to%20connect%20with%20you%20regarding%20a%20potential%20project%20or%20collaboration.%0A%0ALooking%20forward%20to%20hearing%20from%20you." target="_blank" rel="noopener noreferrer" class="about-social-pill">EMAIL</a>
              </div>
              <div class="about-cta-actions">
                <button class="about-action-btn about-action-btn--primary" data-nav="contact">GET IN TOUCH / CONTACT ME →</button>
                <button class="about-action-btn about-action-btn--secondary" data-nav="space">EXPLORE 3D SPACE VIEW ↗</button>
              </div>
            </div>
          </div>
        </section>
      </div>
    `;

    // Interaction & Scroll Sync with o-about-section-indicator
    const sections = aboutV.querySelectorAll('.about-section-wrap');
    const indicator = aboutV.querySelector('.o-about-section-indicator');
    const lineWrapper = indicator ? indicator.querySelector('.line-wrapper') : null;
    const indicatorItems = indicator ? indicator.querySelectorAll('.o-about-section-indicator-item') : [];
    const currentIndicatorBox = indicator ? indicator.querySelector('.current-section-indicator') : null;
    const topCapBtn = indicator ? indicator.querySelector('.scrollbar-cap--top') : null;
    const bottomCapBtn = indicator ? indicator.querySelector('.scrollbar-cap--bottom') : null;

    function getScrollMetrics() {
      const aboutScrollable = aboutV.scrollHeight > aboutV.clientHeight + 4;
      const clientH = aboutScrollable ? aboutV.clientHeight : window.innerHeight;
      const scrollH = aboutScrollable ? aboutV.scrollHeight : document.documentElement.scrollHeight;
      const scrollTop = aboutScrollable ? aboutV.scrollTop : (window.scrollY || document.documentElement.scrollTop || 0);
      const maxScroll = Math.max(1, scrollH - clientH);
      return { aboutScrollable, clientH, scrollH, scrollTop, maxScroll };
    }

    function scrollToRatio(ratio, behavior = 'auto') {
      const { aboutScrollable, maxScroll } = getScrollMetrics();
      const clampedRatio = Math.max(0, Math.min(1, ratio));
      const targetTop = clampedRatio * maxScroll;
      if (aboutScrollable) {
        if (behavior === 'auto') {
          aboutV.style.scrollBehavior = 'auto';
          aboutV.scrollTop = targetTop;
        } else {
          aboutV.style.scrollBehavior = '';
          aboutV.scrollTo({ top: targetTop, behavior });
        }
      } else {
        window.scrollTo({ top: targetTop, behavior });
      }
    }

    let activeIdx = 0;
    function updateIndicatorUI(ratio) {
      const clampedRatio = Math.max(0, Math.min(1, ratio));
      const continuous = clampedRatio * Math.max(1, sections.length - 1);
      const nearestIdx = Math.round(continuous);
      if (nearestIdx !== activeIdx) {
        activeIdx = nearestIdx;
        indicatorItems.forEach((item, i) => {
          item.classList.toggle('is-active', i === nearestIdx);
        });
      }
      if (currentIndicatorBox) {
        const { clientH, scrollH } = getScrollMetrics();
        const trackH = lineWrapper ? lineWrapper.clientHeight : 300;
        const thumbH = Math.max(36, Math.min(72, Math.round((clientH / Math.max(1, scrollH)) * trackH)));
        const maxTravel = Math.max(0, trackH - thumbH);
        currentIndicatorBox.style.height = `${thumbH}px`;
        currentIndicatorBox.style.transform = `translate3d(0, ${(clampedRatio * maxTravel).toFixed(2)}px, 0)`;
      }
      if (indicator) {
        indicator.setAttribute('aria-valuenow', String(Math.round(clampedRatio * 100)));
      }
    }

    function syncIndicatorFromScroll() {
      if (activeView !== 'about' || !sections.length) return;
      const { scrollTop, maxScroll } = getScrollMetrics();
      if (scrollTop <= 2) {
        updateIndicatorUI(0);
        return;
      }
      if (scrollTop >= maxScroll - 2) {
        updateIndicatorUI(1);
        return;
      }
      updateIndicatorUI(scrollTop / maxScroll);
    }

    // Listen on both aboutV and window so the box always moves regardless of scroll container
    let scrollTicking = false;
    const onAboutScroll = () => {
      if (!scrollTicking) {
        requestAnimationFrame(() => {
          syncIndicatorFromScroll();
          scrollTicking = false;
        });
        scrollTicking = true;
      }
    };
    aboutV.addEventListener('scroll', onAboutScroll, { passive: true, signal });
    window.addEventListener('scroll', onAboutScroll, { passive: true, signal });
    window.addEventListener('resize', () => {
      if (activeView === 'about') requestAnimationFrame(syncIndicatorFromScroll);
    }, { passive: true, signal });

    // Top & bottom endpoint markers
    if (topCapBtn) {
      topCapBtn.addEventListener('click', () => scrollToRatio(0, 'smooth'));
    }
    if (bottomCapBtn) {
      bottomCapBtn.addEventListener('click', () => scrollToRatio(1, 'smooth'));
    }

    // Keyboard support on the scrollbar container
    if (indicator) {
      indicator.addEventListener('keydown', (e) => {
        if (e.target !== indicator) return;
        const { scrollTop, maxScroll, clientH } = getScrollMetrics();
        const step = Math.max(60, clientH * 0.12);
        const pageStep = Math.max(160, clientH * 0.85);
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          scrollToRatio((scrollTop + step) / maxScroll, 'smooth');
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          scrollToRatio((scrollTop - step) / maxScroll, 'smooth');
        } else if (e.key === 'PageDown') {
          e.preventDefault();
          scrollToRatio((scrollTop + pageStep) / maxScroll, 'smooth');
        } else if (e.key === 'PageUp') {
          e.preventDefault();
          scrollToRatio((scrollTop - pageStep) / maxScroll, 'smooth');
        } else if (e.key === 'Home') {
          e.preventDefault();
          scrollToRatio(0, 'smooth');
        } else if (e.key === 'End') {
          e.preventDefault();
          scrollToRatio(1, 'smooth');
        }
      });
    }

    // Drag scrubbing & track-click along the vertical indicator line
    let didDragIndicator = false;
    if (lineWrapper) {
      let isDraggingIndicator = false;
      let dragStartY = 0;
      const scrubToClientY = (clientY, behavior = 'auto') => {
        const rect = lineWrapper.getBoundingClientRect();
        const thumbH = currentIndicatorBox ? currentIndicatorBox.offsetHeight : 48;
        const usableSpan = Math.max(1, rect.height - thumbH);
        const ratio = Math.max(0, Math.min(1, (clientY - rect.top - thumbH / 2) / usableSpan));
        scrollToRatio(ratio, behavior);
        updateIndicatorUI(ratio);
      };

      lineWrapper.addEventListener('pointerdown', (e) => {
        isDraggingIndicator = true;
        didDragIndicator = false;
        dragStartY = e.clientY;
        if (indicator) indicator.classList.add('is-dragging');
      });
      window.addEventListener('pointermove', (e) => {
        if (!isDraggingIndicator) return;
        if (Math.abs(e.clientY - dragStartY) > 4) {
          didDragIndicator = true;
          scrubToClientY(e.clientY, 'auto');
        }
      }, { signal });
      const stopIndicatorDrag = (e) => {
        if (!isDraggingIndicator) return;
        isDraggingIndicator = false;
        if (indicator) indicator.classList.remove('is-dragging');
        aboutV.style.scrollBehavior = '';
        if (didDragIndicator) {
          scrubToClientY(e.clientY, 'auto');
          setTimeout(() => { didDragIndicator = false; }, 30);
        } else if (!e.target.closest('.o-about-section-indicator-item')) {
          scrubToClientY(e.clientY, 'smooth');
        }
      };
      window.addEventListener('pointerup', stopIndicatorDrag, { signal });
      window.addEventListener('pointercancel', stopIndicatorDrag, { signal });
    }

    // Initial thumb sizing & position sync
    requestAnimationFrame(syncIndicatorFromScroll);

    // Click on indicator tick items
    indicatorItems.forEach(item => {
      item.addEventListener('click', () => {
        if (didDragIndicator) return;
        const idx = parseInt(item.dataset.secIdx, 10);
        const targetSec = sections[idx];
        if (targetSec) {
          targetSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
      item.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          item.click();
        }
      });
    });

    // Orbit card clicks
    aboutV.querySelectorAll('.about-orbit-card').forEach(card => {
      card.addEventListener('click', () => {
        const slug = card.dataset.slug;
        if (slug) go('project', slug);
      });
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          card.click();
        }
      });
    });

    // Outro CTA buttons
    aboutV.querySelectorAll('.about-action-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.nav;
        if (target) go(target);
      });
    });
  }

  function setupContactView() {
    const contactV = makeView('contact');
    const linksHTML = Array.isArray(SITE.contactLinks)
      ? SITE.contactLinks.map(link => {
        const href = link.href || link.url || '#';
        const label = link.label || link.name || 'LINK';
        const isMail = typeof href === 'string' && href.startsWith('mailto:');
        return `<a href="${href}" ${isMail ? '' : 'target="_blank" rel="noopener noreferrer" '}class="contact-pill-link">${label}</a>`;
      }).join('')
      : '';

    contactV.innerHTML = `
      <div class="contact-page">
        <div class="contact-hero-wrap">
          <div class="contact-box">
            <div class="contact-eyebrow">CONTACT & COLLABORATIONS</div>
            <h1 class="contact-main-heading">GET IN TOUCH</h1>
            <p class="contact-desc">${SITE.contactText || 'Open for select freelance projects and design leadership roles.'}</p>
            <div class="contact-pills-grid">
              ${linksHTML}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  /* ═══════════════════════════════════════════════════════════════════════════
     7. ROUTING ENGINE & 3D SPACE TRANSITION COORDINATOR
     ═══════════════════════════════════════════════════════════════════════════ */

  let activeTransitionRaf = null;
  let activeTransitionToken = 0;

  function power2InOut(t) {
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }

  function power1InOut(t) {
    return -(Math.cos(Math.PI * t) - 1) / 2;
  }

  function clearTransitionClasses(el) {
    if (!el) return;
    el.classList.remove('view--transitioning', 'view--leaving', 'view--entering');
    el.style.transform = '';
    el.style.opacity = '';
  }

  function runSpaceTransition(fromEl, toEl, onComplete) {
    activeTransitionToken += 1;
    const token = activeTransitionToken;
    if (activeTransitionRaf) {
      cancelAnimationFrame(activeTransitionRaf);
      activeTransitionRaf = null;
    }

    Object.keys(views).forEach(k => {
      if (views[k] && views[k] !== fromEl && views[k] !== toEl) {
        clearTransitionClasses(views[k]);
        views[k].classList.remove('active');
      }
    });

    if (!toEl) return;
    const isAboutContactSwap = (fromEl === views.about && toEl === views.contact) || (fromEl === views.contact && toEl === views.about);
    if (!fromEl || fromEl === toEl || isAboutContactSwap) {
      if (isAboutContactSwap && fromEl) {
        fromEl.style.transition = 'none';
        toEl.style.transition = 'none';
      }
      if (fromEl && fromEl !== toEl) {
        clearTransitionClasses(fromEl);
        fromEl.classList.remove('active');
      }
      clearTransitionClasses(toEl);
      toEl.classList.add('active');
      if (isAboutContactSwap && fromEl) {
        void toEl.offsetWidth;
        fromEl.style.transition = '';
        toEl.style.transition = '';
      }
      if (onComplete) onComplete();
      return;
    }

    const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isSpatialTransition = (fromEl === views.space || fromEl === views.index || toEl === views.space || toEl === views.index);
    const startTime = performance.now();
    const outFadeMs = reducedMotion ? 140 : (isSpatialTransition ? 400 : 320);
    const outMoveMs = reducedMotion ? 140 : (isSpatialTransition ? 900 : 320);
    const overlapDelayMs = reducedMotion ? 40 : (isSpatialTransition ? 120 : 80);
    const inFadeMs = reducedMotion ? 160 : (isSpatialTransition ? 600 : 460);
    const inMoveMs = reducedMotion ? 160 : (isSpatialTransition ? 950 : 460);
    const totalMs = overlapDelayMs + inMoveMs;

    fromEl.classList.add('active', 'view--transitioning', 'view--leaving');
    toEl.classList.add('active', 'view--transitioning', 'view--entering');
    toEl.style.opacity = '0';
    const skipFromTransform = reducedMotion || !isSpatialTransition || fromEl === views.about || (fromEl === views.space && !!spaceEngine3DInstance);
    const skipToTransform = reducedMotion || !isSpatialTransition || toEl === views.about || (toEl === views.space && !!spaceEngine3DInstance);
    if (!skipToTransform) {
      toEl.style.transform = 'translate3d(0, 0, 150px) scale(1.035)';
    }

    function step(now) {
      if (token !== activeTransitionToken) return;
      const elapsed = now - startTime;

      // Outgoing: fade out over 400ms (power1.inOut) & recede along Z over 900ms (power2.inOut)
      const outFadeT = Math.min(1, elapsed / outFadeMs);
      const outOpacity = 1 - power1InOut(outFadeT);
      fromEl.style.opacity = outOpacity.toFixed(3);
      if (!skipFromTransform) {
        const outMoveT = Math.min(1, elapsed / outMoveMs);
        const outEase = power2InOut(outMoveT);
        const outZ = -240 * outEase;
        const outScale = 1 - 0.06 * outEase;
        fromEl.style.transform = `translate3d(0, 0, ${outZ.toFixed(2)}px) scale(${outScale.toFixed(4)})`;
      }

      // Incoming: 120ms overlap, fade in over 600ms (power1.inOut) & approach along Z over 950ms (power2.inOut)
      const inElapsed = Math.max(0, elapsed - overlapDelayMs);
      const inFadeT = Math.min(1, inElapsed / inFadeMs);
      const inOpacity = power1InOut(inFadeT);
      toEl.style.opacity = inOpacity.toFixed(3);
      if (!skipToTransform) {
        const inMoveT = Math.min(1, inElapsed / inMoveMs);
        const inEase = power2InOut(inMoveT);
        const inZ = 150 * (1 - inEase);
        const inScale = 1 + 0.035 * (1 - inEase);
        toEl.style.transform = `translate3d(0, 0, ${inZ.toFixed(2)}px) scale(${inScale.toFixed(4)})`;
      }

      if (elapsed < totalMs) {
        activeTransitionRaf = requestAnimationFrame(step);
      } else {
        activeTransitionRaf = null;
        fromEl.classList.remove('active');
        clearTransitionClasses(fromEl);
        clearTransitionClasses(toEl);
        toEl.classList.add('active');
        if (onComplete) onComplete();
      }
    }

    activeTransitionRaf = requestAnimationFrame(step);
  }

  function go(viewName, arg) {
    hideCenterDesc();
    const prevViewName = activeView;
    const hadVisiblePrev = !!(views[prevViewName] && views[prevViewName].classList.contains('active'));
    const fromEl = (hadVisiblePrev && prevViewName !== viewName) ? views[prevViewName] : null;
    if (activeView !== viewName) {
      previousView = activeView;
    }
    activeView = viewName;
    cancelAnimationFrame(animationFrameId);

    const hashTarget = viewName === 'space' ? '#' : `#${viewName}${arg ? '/' + arg : ''}`;
    if (location.hash !== hashTarget && !(viewName === 'space' && (location.hash === '' || location.hash === '#'))) {
      history.pushState(null, '', hashTarget);
    }

    // Toggle scroll permissions & project view body state
    document.body.classList.toggle('project-active', viewName === 'project');
    if (viewName === 'space' || viewName === 'index') {
      document.body.classList.remove('scroll-ok');
    } else {
      document.body.classList.add('scroll-ok');
    }

    // Update nav button active states
    document.querySelectorAll('.footer-nav .nav-btn').forEach(btn => {
      const target = btn.dataset.target;
      if (target === 'space' && (viewName === 'space' || viewName === 'index')) {
        btn.classList.add('active');
      } else if (target === viewName) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });

    // Update persistent chrome & index toggle state
    const brandEl = document.querySelector('.brand');
    const footerEl = document.querySelector('.footer-nav');
    const indexToggle = document.querySelector('.index-toggle');
    const isIndexView = viewName === 'index';
    if (brandEl) brandEl.classList.remove('chrome-index-dim');
    if (footerEl) footerEl.classList.remove('chrome-index-dim');
    if (indexToggle) {
      if (viewName === 'space') {
        indexToggle.classList.remove('is-expanding');
        indexToggle.classList.add('show');
      } else {
        indexToggle.classList.toggle('is-expanding', isIndexView);
        indexToggle.classList.remove('show');
      }
    }

    if (viewName === 'space') {
      const wasExistingSpace = !!views.space;
      if (!views.space) setupSpaceView();
      if (views.space) views.space.classList.remove('space-receded');
      if (spaceEngine3DInstance) {
        if (wasExistingSpace && prevViewName === 'index' && typeof spaceEngine3DInstance.transitionIn === 'function') {
          spaceEngine3DInstance.transitionIn({ startZ: 340, startOpacity: 0.16, duration: 950 });
        } else if (wasExistingSpace && prevViewName !== 'space' && typeof spaceEngine3DInstance.transitionIn === 'function') {
          spaceEngine3DInstance.transitionIn({ startZ: 360, duration: 950 });
        } else {
          spaceEngine3DInstance.start();
        }
      } else {
        spaceLoop();
      }
      runSpaceTransition(fromEl, views.space);
    } else if (viewName === 'index') {
      if (!views.index) setupIndexView();
      if (!views.space) setupSpaceView();
      // Keep 3D space active as a living, receded architectural backdrop
      if (views.space) {
        clearTransitionClasses(views.space);
        views.space.classList.remove('active');
        views.space.classList.add('space-receded');
      }
      if (spaceEngine3DInstance) {
        if (typeof spaceEngine3DInstance.transitionOut === 'function') {
          spaceEngine3DInstance.transitionOut({ targetOpacity: 0.16, targetZ: 340, duration: 950, keepAlive: true });
        } else {
          spaceEngine3DInstance.start();
        }
      } else {
        spaceLoop();
      }
      const indexFrom = (fromEl && fromEl !== views.space) ? fromEl : null;
      runSpaceTransition(indexFrom, views.index);
    } else {
      if (spaceEngine3DInstance) {
        if (prevViewName === 'space' && typeof spaceEngine3DInstance.transitionOut === 'function') {
          spaceEngine3DInstance.transitionOut({ targetOpacity: 0.0, targetZ: 380, duration: 900, keepAlive: false });
        } else {
          spaceEngine3DInstance.stop();
        }
      }
      if (viewName === 'project') {
        if (views.space) views.space.classList.remove('space-receded');
        setupProjectView(arg);
        views.project.scrollTop = 0;
        window.scrollTo(0, 0);
        runSpaceTransition(fromEl, views.project);
      } else if (viewName === 'about') {
        if (views.space) views.space.classList.remove('space-receded');
        setupAboutView();
        views.about.style.scrollBehavior = 'auto';
        views.about.scrollTop = 0;
        views.about.style.scrollBehavior = '';
        window.scrollTo(0, 0);
        runSpaceTransition(fromEl, views.about, () => {
          views.about.dispatchEvent(new Event('scroll'));
        });
      } else if (viewName === 'contact') {
        if (views.space) views.space.classList.remove('space-receded');
        setupContactView();
        views.contact.scrollTop = 0;
        window.scrollTo(0, 0);
        runSpaceTransition(fromEl, views.contact);
      }
    }
  }

  function routeFromHash() {
    const raw = location.hash.replace('#', '') || 'space';
    const parts = raw.split('/');
    let view = parts[0];
    let arg = parts[1];

    if (view === 'home' || view === 'work' || view === 'front' || view === 'main') view = 'space';
    if (!['space', 'index', 'project', 'about', 'contact'].includes(view)) {
      view = 'space';
    }
    go(view, arg);
  }

  /* ═══════════════════════════════════════════════════════════════════════════
     8. GLOBAL EVENT LISTENERS & BOOTSTRAP
     ═══════════════════════════════════════════════════════════════════════════ */

  window.addEventListener('mousemove', (e) => {
    const normX = (e.clientX / window.innerWidth) * 2 - 1;
    const normY = (e.clientY / window.innerHeight) * 2 - 1;

    if (lastMouseX !== null && lastMouseY !== null) {
      const dx = e.clientX - lastMouseX;
      const dy = e.clientY - lastMouseY;
      rawMouseSpeed = Math.sqrt(dx * dx + dy * dy);
    }
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;

    targetMouseX = normX;
    targetMouseY = normY;

    clearTimeout(mouseVelTimer);
    mouseVelTimer = setTimeout(() => {
      rawMouseSpeed = 0;
    }, 45);
  });

  window.addEventListener('resize', () => {
    if (activeView === 'space') {
      renderField();
    }
  });

  window.addEventListener('hashchange', routeFromHash);

  /* ═══════════════════════════════════════════════════════════════════════════
     9. CUSTOM TYPOGRAPHIC CURSOR
     Desktop trailing text cursor with per-character inertia
     ═══════════════════════════════════════════════════════════════════════════ */

  function initCustomCursor() {
    const isFinePointer = window.matchMedia('(pointer: fine)').matches && window.matchMedia('(hover: hover)').matches;
    if (!isFinePointer) return;

    const cursorContainer = document.createElement('div');
    cursorContainer.className = 'a-cursor';
    cursorContainer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(cursorContainer);

    let mouseX = -1000;
    let mouseY = -1000;
    let hasMovedMouse = false;
    let currentText = '';
    let isVisible = false;
    let charData = [];

    window.addEventListener('pointermove', (e) => {
      mouseX = e.clientX;
      mouseY = e.clientY;
      hasMovedMouse = true;
    }, { passive: true });

    function setCursorText(text) {
      if (text === currentText) return;
      currentText = text;

      cursorContainer.innerHTML = '';
      charData = [];

      if (!text) return;

      const measurer = document.createElement('div');
      measurer.className = 'custom-cursor-measurer';

      const chars = Array.from(text);
      const tempSpans = chars.map(ch => {
        const span = document.createElement('span');
        span.className = 'cursor-char';
        span.textContent = ch === ' ' ? '\u00A0' : ch;
        measurer.appendChild(span);
        return span;
      });

      cursorContainer.appendChild(measurer);
      const baseOffsets = tempSpans.map(s => s.offsetLeft);
      cursorContainer.removeChild(measurer);

      chars.forEach((ch, i) => {
        const span = document.createElement('span');
        span.className = 'cursor-char';
        span.textContent = ch === ' ' ? '\u00A0' : ch;
        cursorContainer.appendChild(span);

        const baseOffX = baseOffsets[i] || (i * 8);
        const initX = mouseX + baseOffX + 14;
        const initY = mouseY + 14;

        span.style.transform = `translate3d(${initX.toFixed(2)}px, ${initY.toFixed(2)}px, 0)`;
        span.style.opacity = '0';

        charData.push({
          el: span,
          baseOffsetX: baseOffX,
          x: initX,
          y: initY,
          opacity: 0,
          targetOpacity: isVisible ? 1 : 0
        });
      });
    }

    function showCursor(text) {
      if (!text) {
        hideCursor();
        return;
      }
      if (currentText !== text) {
        setCursorText(text);
      }
      isVisible = true;
      charData.forEach(cd => cd.targetOpacity = 1);
    }

    function hideCursor() {
      isVisible = false;
      charData.forEach(cd => cd.targetOpacity = 0);
    }

    const OFFSET_X = 14;
    const OFFSET_Y = 14;

    function renderCursor() {
      if (hasMovedMouse && charData.length > 0) {
        const totalW = charData.length > 0 ? (charData[charData.length - 1].baseOffsetX + 16) : 0;
        let startX = mouseX + OFFSET_X;
        if (mouseX + totalW + 24 > window.innerWidth) {
          startX = mouseX - totalW - 14;
        }
        let targetBaseY = mouseY + OFFSET_Y;
        if (mouseY + 32 > window.innerHeight) {
          targetBaseY = mouseY - 24;
        }

        charData.forEach((cd, i) => {
          const targetX = startX + cd.baseOffsetX;
          const targetY = targetBaseY;
          const easing = Math.max(0.06, 0.22 * Math.pow(0.86, i));

          cd.x += (targetX - cd.x) * easing;
          cd.y += (targetY - cd.y) * easing;
          cd.opacity += (cd.targetOpacity - cd.opacity) * 0.2;

          cd.el.style.transform = `translate3d(${cd.x.toFixed(2)}px, ${cd.y.toFixed(2)}px, 0)`;
          cd.el.style.opacity = cd.opacity.toFixed(3);
        });
      }

      requestAnimationFrame(renderCursor);
    }

    requestAnimationFrame(renderCursor);

    document.addEventListener('pointerover', (e) => {
      const target = e.target.closest('[data-cursor]');
      if (target) {
        const text = target.getAttribute('data-cursor');
        if (text) showCursor(text);
      }
    }, { passive: true });

    document.addEventListener('pointerout', (e) => {
      const target = e.target.closest('[data-cursor]');
      if (target) {
        const related = e.relatedTarget ? e.relatedTarget.closest('[data-cursor]') : null;
        if (related) {
          const text = related.getAttribute('data-cursor');
          if (text) showCursor(text);
          else hideCursor();
        } else {
          hideCursor();
        }
      }
    }, { passive: true });
  }

  // Initialize on DOM ready or immediately if already interactive/complete
  function bootstrap() {
    initSoundGate();
    initPersistentChrome();
    initCustomCursor();
    setupSpaceView();
    setupIndexView();
    setupAboutView();
    setupContactView();
    routeFromHash();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }

})();
