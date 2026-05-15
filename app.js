(function () {
  // ── Constants ──────────────────────────────────────────────
  const CIRCUMFERENCE = 2 * Math.PI * 120;

  // ── DOM refs ───────────────────────────────────────────────
  const $ = (sel) => document.querySelector(sel);
  const card = $('#card');
  const timerDigits = $('#timerDigits');
  const timerLabel = $('#timerLabel');
  const progressArc = $('#progressArc');
  const timerRing = $('#timerRing');
  const btnStart = $('#btnStart');
  const btnPause = $('#btnPause');
  const btnResume = $('#btnResume');
  const btnReset = $('#btnReset');
  const sessionDots = $('#sessionDots');
  const modeTabs = $('#modeTabs');
  const settingsBtn = $('#settingsBtn');
  const settingsModal = $('#settingsModal');
  const modalClose = $('#modalClose');
  const btnResetSettings = $('#btnResetSettings');
  const todayCount = $('#todayCount');
  const totalCount = $('#totalCount');

  // ── Timer instance ─────────────────────────────────────────
  const timer = new TomatoTimer();

  // ── Audio ──────────────────────────────────────────────────
  let audioCtx = null;

  function getAudioCtx() {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    return audioCtx;
  }

  function playTone(freq, startTime, duration, vol) {
    const ctx = getAudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(vol, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration);
  }

  function playWorkCompleteSound() {
    const settings = timer.settings;
    if (!settings.soundEnabled) return;
    const vol = settings.soundVolume * 0.3;
    const ctx = getAudioCtx();
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => playTone(freq, now + i * 0.18, 0.45, vol));
  }

  function playBreakCompleteSound() {
    const settings = timer.settings;
    if (!settings.soundEnabled) return;
    const vol = settings.soundVolume * 0.25;
    const ctx = getAudioCtx();
    const now = ctx.currentTime;
    [783.99, 659.25].forEach((freq, i) => playTone(freq, now + i * 0.2, 0.35, vol));
  }

  function playTickSound() {
    const settings = timer.settings;
    if (!settings.soundEnabled) return;
    const ctx = getAudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 800;
    gain.gain.setValueAtTime(settings.soundVolume * 0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  // ── Notifications ──────────────────────────────────────────
  let titleIntervalId = null;

  function requestNotificationPermission() {
    if (!('Notification' in window)) return;
    if (Notification.permission === 'default') {
      Notification.requestPermission();
    }
  }

  function sendNotification(title, body) {
    const settings = timer.settings;
    if (!settings.notificationsEnabled || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;
    new Notification(title, { body, silent: true, requireInteraction: false });
  }

  function flashTitle(msg) {
    if (titleIntervalId) clearInterval(titleIntervalId);
    const original = document.title;
    let count = 0;
    titleIntervalId = setInterval(() => {
      document.title = (count++ % 2 === 0) ? msg : original;
    }, 800);
    setTimeout(() => {
      clearInterval(titleIntervalId);
      titleIntervalId = null;
      document.title = original;
    }, 8000);
  }

  // ── Visual effects ─────────────────────────────────────────
  function triggerCompleteBurst() {
    card.classList.remove('complete-burst');
    void card.offsetWidth;
    card.classList.add('complete-burst');
  }

  function triggerVisualAlert() {
    card.classList.remove('visual-alert');
    void card.offsetWidth;
    card.classList.add('visual-alert');
    setTimeout(() => card.classList.remove('visual-alert'), 3500);
  }

  // ── UI update ──────────────────────────────────────────────
  function applyModeColors(modeId) {
    const colors = MODE_COLORS[modeId];
    document.documentElement.style.setProperty('--ring-accent', colors.accent);
    document.documentElement.style.setProperty('--ring-track', colors.track);
    document.documentElement.style.setProperty('--body-bg', colors.bg);
  }

  function updateUI(data) {
    const { mode, timerState, remainingSeconds, completedSessions, progress } = data;
    const settings = timer.settings;

    // Timer digits
    const mins = Math.floor(remainingSeconds / 60);
    const secs = remainingSeconds % 60;
    const timeStr = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    timerDigits.textContent = timeStr;
    document.title = `${timeStr} - 番茄钟`;

    // Progress ring
    progressArc.style.strokeDashoffset = CIRCUMFERENCE * (1 - progress);

    // Urgency pulse
    timerRing.classList.toggle('urgent', timerState === 'RUNNING' && remainingSeconds <= 10 && remainingSeconds > 0);

    // Mode label
    timerLabel.textContent = mode.label;

    // Buttons
    const isIdleOrDone = timerState === 'IDLE' || timerState === 'COMPLETED';
    btnStart.style.display = isIdleOrDone ? '' : 'none';
    btnPause.style.display = timerState === 'RUNNING' ? '' : 'none';
    btnResume.style.display = timerState === 'PAUSED' ? '' : 'none';
    btnReset.disabled = timerState === 'IDLE';

    // Session dots
    sessionDots.querySelectorAll('.dot').forEach((dot, i) => {
      dot.classList.toggle('filled', i < completedSessions);
    });

    // Mode tabs
    modeTabs.querySelectorAll('.mode-tab').forEach(tab => {
      tab.classList.toggle('active', tab.dataset.mode === mode.id);
    });

    // Stats
    todayCount.textContent = settings.todayCompletedSessions;
    totalCount.textContent = settings.totalCompletedSessions;
  }

  // ── Event wiring ───────────────────────────────────────────

  // Tick: main UI update, plus tick sound
  timer.on('tick', (data) => {
    updateUI(data);
    if (data.timerState === 'RUNNING' && data.remainingSeconds <= 10 && data.remainingSeconds > 0) {
      playTickSound();
    }
  });

  // Mode change
  timer.on('modeChange', ({ newMode }) => {
    applyModeColors(newMode.id);
  });

  // Completion
  timer.on('complete', ({ completedMode }) => {
    if (completedMode === Mode.WORK) {
      playWorkCompleteSound();
      sendNotification('工作时间结束', '该休息一下了 ☕');
      flashTitle('⏰ 时间到！');
    } else {
      playBreakCompleteSound();
      sendNotification('休息结束', '准备开始新的番茄钟 🍅');
      flashTitle('🍅 开始工作！');
    }
    triggerCompleteBurst();
  });

  // Session recorded
  timer.on('sessionRecorded', ({ today, total }) => {
    todayCount.textContent = today;
    totalCount.textContent = total;
  });

  // Confirm mode switch while running
  timer.on('confirmSwitch', ({ newMode }) => {
    if (confirm('切换模式将重置当前计时，确定吗？')) {
      timer.switchMode(newMode, true);
    }
  });

  // ── Button handlers ────────────────────────────────────────
  let lastClickTime = 0;
  function debounceClick(fn) {
    const now = Date.now();
    if (now - lastClickTime < 200) return;
    lastClickTime = now;
    fn();
  }

  btnStart.addEventListener('click', () => {
    requestNotificationPermission();
    getAudioCtx();
    debounceClick(() => timer.start());
  });
  btnPause.addEventListener('click', () => debounceClick(() => timer.pause()));
  btnResume.addEventListener('click', () => debounceClick(() => timer.resume()));
  btnReset.addEventListener('click', () => debounceClick(() => timer.reset()));

  // ── Mode tabs ──────────────────────────────────────────────
  modeTabs.addEventListener('click', (e) => {
    const tab = e.target.closest('.mode-tab');
    if (!tab) return;
    const modeMap = {
      work: Mode.WORK,
      shortBreak: Mode.SHORT_BREAK,
      longBreak: Mode.LONG_BREAK
    };
    const newMode = modeMap[tab.dataset.mode];
    if (newMode && newMode.id !== timer.state.mode.id) {
      timer.switchMode(newMode, false);
    }
  });

  // ── Keyboard shortcuts ─────────────────────────────────────
  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' && e.target.type === 'range') return;

    const state = timer.state;

    switch (e.code) {
      case 'Space':
        e.preventDefault();
        if (state.timerState === 'RUNNING') timer.pause();
        else if (state.timerState === 'PAUSED') timer.resume();
        else {
          requestNotificationPermission();
          getAudioCtx();
          timer.start();
        }
        break;
      case 'KeyR':
        e.preventDefault();
        timer.reset();
        break;
      case 'Digit1':
        if (!e.ctrlKey && !e.metaKey) { e.preventDefault(); timer.switchMode(Mode.WORK, false); }
        break;
      case 'Digit2':
        if (!e.ctrlKey && !e.metaKey) { e.preventDefault(); timer.switchMode(Mode.SHORT_BREAK, false); }
        break;
      case 'Digit3':
        if (!e.ctrlKey && !e.metaKey) { e.preventDefault(); timer.switchMode(Mode.LONG_BREAK, false); }
        break;
      case 'Escape':
        if (!settingsModal.hidden) closeSettings();
        break;
    }
  });

  // ── Settings modal ─────────────────────────────────────────
  function populateSettingsForm() {
    const s = timer.settings;
    $('#workDuration').value = s.workDuration;
    $('#workDurationVal').textContent = s.workDuration + ' 分钟';
    $('#shortBreakDuration').value = s.shortBreakDuration;
    $('#shortBreakDurationVal').textContent = s.shortBreakDuration + ' 分钟';
    $('#longBreakDuration').value = s.longBreakDuration;
    $('#longBreakDurationVal').textContent = s.longBreakDuration + ' 分钟';
    $('#longBreakInterval').value = s.longBreakInterval;
    $('#longBreakIntervalVal').textContent = s.longBreakInterval + ' 个番茄';
    $('#soundEnabled').checked = s.soundEnabled;
    $('#notificationsEnabled').checked = s.notificationsEnabled;
    $('#soundVolume').value = s.soundVolume * 100;
    $('#soundVolumeVal').textContent = Math.round(s.soundVolume * 100) + '%';
    $('#autoStartPomodoros').checked = s.autoStartPomodoros;
    $('#autoStartBreaks').checked = s.autoStartBreaks;
  }

  function openSettings() {
    populateSettingsForm();
    settingsModal.hidden = false;
  }

  function closeSettings() {
    settingsModal.hidden = true;
  }

  settingsBtn.addEventListener('click', openSettings);
  modalClose.addEventListener('click', closeSettings);
  settingsModal.addEventListener('click', (e) => {
    if (e.target === settingsModal) closeSettings();
  });

  btnResetSettings.addEventListener('click', () => {
    timer.resetSettings();
    populateSettingsForm();
  });

  // Settings form change handlers
  $('#workDuration').addEventListener('input', function () {
    $('#workDurationVal').textContent = this.value + ' 分钟';
    timer.updateSetting('workDuration', parseInt(this.value));
  });

  $('#shortBreakDuration').addEventListener('input', function () {
    $('#shortBreakDurationVal').textContent = this.value + ' 分钟';
    timer.updateSetting('shortBreakDuration', parseInt(this.value));
  });

  $('#longBreakDuration').addEventListener('input', function () {
    $('#longBreakDurationVal').textContent = this.value + ' 分钟';
    timer.updateSetting('longBreakDuration', parseInt(this.value));
  });

  $('#longBreakInterval').addEventListener('input', function () {
    $('#longBreakIntervalVal').textContent = this.value + ' 个番茄';
    timer.updateSetting('longBreakInterval', parseInt(this.value));
  });

  $('#soundEnabled').addEventListener('change', function () {
    timer.updateSetting('soundEnabled', this.checked);
  });

  $('#notificationsEnabled').addEventListener('change', function () {
    timer.updateSetting('notificationsEnabled', this.checked);
  });

  $('#soundVolume').addEventListener('input', function () {
    const vol = parseInt(this.value) / 100;
    $('#soundVolumeVal').textContent = Math.round(vol * 100) + '%';
    timer.updateSetting('soundVolume', vol);
  });

  $('#autoStartPomodoros').addEventListener('change', function () {
    timer.updateSetting('autoStartPomodoros', this.checked);
  });

  $('#autoStartBreaks').addEventListener('change', function () {
    timer.updateSetting('autoStartBreaks', this.checked);
  });

  // ── Settings change from external ──────────────────────────
  timer.on('settingsChange', () => {
    updateUI(timer.state);
  });

  // ── Close confirmation ─────────────────────────────────────
  window.addEventListener('beforeunload', (e) => {
    if (timer.isRunning || timer.isPaused) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  // ── Visibility change ──────────────────────────────────────
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      timer.handleVisibilityRestore();
    }
  });

  // ── Initialize ─────────────────────────────────────────────
  timer.init();
})();
