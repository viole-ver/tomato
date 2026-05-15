const Mode = Object.freeze({
  WORK:        { id: 'work',        label: '专注工作', defaultDuration: 25 },
  SHORT_BREAK: { id: 'shortBreak',  label: '短时休息', defaultDuration: 5  },
  LONG_BREAK:  { id: 'longBreak',   label: '长时休息', defaultDuration: 15 }
});

const MODE_COLORS = {
  work:       { accent: '#E85D3A', track: '#F0E0DB', bg: '#FDF8F5' },
  shortBreak: { accent: '#3CB371', track: '#D8EDE0', bg: '#F5FDF8' },
  longBreak:  { accent: '#4A90D9', track: '#DBE8F5', bg: '#F5F8FD' }
};

const TIMER_STATES = Object.freeze({
  IDLE:      'IDLE',
  RUNNING:   'RUNNING',
  PAUSED:    'PAUSED',
  COMPLETED: 'COMPLETED'
});

const DEFAULT_SETTINGS = {
  workDuration: 25,
  shortBreakDuration: 5,
  longBreakDuration: 15,
  longBreakInterval: 4,
  soundEnabled: true,
  notificationsEnabled: true,
  autoStartBreaks: false,
  autoStartPomodoros: false,
  soundVolume: 0.7,
  totalCompletedSessions: 0,
  todayCompletedSessions: 0,
  todayDate: ''
};

class TomatoTimer {
  constructor() {
    this._settings = this._loadSettings();
    this._listeners = {};
    this._intervalId = null;
    this._state = null;

    this._resetState();
  }

  // ── State ────────────────────────────────────────────────────
  _resetState() {
    this._state = {
      mode: Mode.WORK,
      timerState: TIMER_STATES.IDLE,
      remainingSeconds: this._getModeDuration(Mode.WORK),
      targetEndTime: null,
      completedSessions: 0
    };
  }

  get state() {
    return { ...this._state };
  }

  get settings() {
    return { ...this._settings };
  }

  get isRunning() {
    return this._state.timerState === TIMER_STATES.RUNNING;
  }

  get isPaused() {
    return this._state.timerState === TIMER_STATES.PAUSED;
  }

  // ── Settings persistence ─────────────────────────────────────
  _loadSettings() {
    try {
      const raw = localStorage.getItem('tomato-pomodoro-settings');
      if (!raw) return { ...DEFAULT_SETTINGS };
      return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  _saveSettings() {
    try {
      localStorage.setItem('tomato-pomodoro-settings', JSON.stringify(this._settings));
    } catch { /* silently fail */ }
  }

  updateSetting(key, value) {
    this._settings[key] = value;
    this._saveSettings();
    this._emit('settingsChange', { key, value });

    if (this._state.timerState === TIMER_STATES.IDLE) {
      this._state.remainingSeconds = this._getModeDuration(this._state.mode);
      this._emit('tick', this._tickData());
    }
  }

  resetSettings() {
    this._settings = { ...DEFAULT_SETTINGS };
    this._saveSettings();
    this._state.remainingSeconds = this._getModeDuration(this._state.mode);
    this._emit('settingsChange', { key: null, value: null });
    this._emit('tick', this._tickData());
  }

  // ── Mode ─────────────────────────────────────────────────────
  _getModeDuration(mode) {
    switch (mode) {
      case Mode.WORK:        return this._settings.workDuration * 60;
      case Mode.SHORT_BREAK: return this._settings.shortBreakDuration * 60;
      case Mode.LONG_BREAK:  return this._settings.longBreakDuration * 60;
    }
  }

  switchMode(newMode, force = false) {
    if (!force && (this._state.timerState === TIMER_STATES.RUNNING ||
                   this._state.timerState === TIMER_STATES.PAUSED)) {
      this._emit('confirmSwitch', { newMode, currentMode: this._state.mode });
      return;
    }
    this._clearInterval();
    const oldMode = this._state.mode;
    this._state.mode = newMode;
    this._state.timerState = TIMER_STATES.IDLE;
    this._state.remainingSeconds = this._getModeDuration(newMode);
    this._state.targetEndTime = null;
    this._emit('modeChange', { oldMode, newMode });
    this._emit('tick', this._tickData());
  }

  // ── Timer engine ─────────────────────────────────────────────
  _tickData() {
    const { mode, timerState, remainingSeconds, completedSessions } = this._state;
    const totalSeconds = this._getModeDuration(mode);
    const elapsedSeconds = totalSeconds - remainingSeconds;
    return {
      mode,
      timerState,
      remainingSeconds,
      totalSeconds,
      elapsedSeconds,
      progress: totalSeconds > 0 ? elapsedSeconds / totalSeconds : 0,
      completedSessions
    };
  }

  _tick() {
    if (this._state.timerState !== TIMER_STATES.RUNNING) return;

    const now = Date.now();
    const remaining = Math.max(0, Math.ceil((this._state.targetEndTime - now) / 1000));
    this._state.remainingSeconds = remaining;

    const data = this._tickData();
    this._emit('tick', data);

    if (remaining <= 0) {
      this._onComplete();
    }
  }

  _clearInterval() {
    if (this._intervalId !== null) {
      clearInterval(this._intervalId);
      this._intervalId = null;
    }
  }

  start() {
    if (this._state.timerState === TIMER_STATES.RUNNING) return;
    this._state.targetEndTime = Date.now() + this._state.remainingSeconds * 1000;
    this._state.timerState = TIMER_STATES.RUNNING;
    this._intervalId = setInterval(() => this._tick(), 200);
    this._emit('tick', this._tickData());
  }

  pause() {
    if (this._state.timerState !== TIMER_STATES.RUNNING) return;
    this._clearInterval();
    const remaining = Math.max(0, Math.ceil((this._state.targetEndTime - Date.now()) / 1000));
    this._state.remainingSeconds = remaining;
    this._state.timerState = TIMER_STATES.PAUSED;
    this._state.targetEndTime = null;
    this._emit('tick', this._tickData());
  }

  resume() {
    if (this._state.timerState !== TIMER_STATES.PAUSED) return;
    this._state.targetEndTime = Date.now() + this._state.remainingSeconds * 1000;
    this._state.timerState = TIMER_STATES.RUNNING;
    this._intervalId = setInterval(() => this._tick(), 200);
    this._emit('tick', this._tickData());
  }

  reset() {
    this._clearInterval();
    this._state.timerState = TIMER_STATES.IDLE;
    this._state.remainingSeconds = this._getModeDuration(this._state.mode);
    this._state.targetEndTime = null;
    this._emit('tick', this._tickData());
  }

  // ── Completion ───────────────────────────────────────────────
  _onComplete() {
    this._clearInterval();
    this._state.timerState = TIMER_STATES.COMPLETED;
    this._state.remainingSeconds = 0;
    this._emit('tick', this._tickData());

    const completedMode = this._state.mode;

    if (this._state.mode === Mode.WORK) {
      this._recordCompletedSession();
      this._state.completedSessions += 1;

      if (this._state.completedSessions >= this._settings.longBreakInterval) {
        this._state.completedSessions = 0;
        this._state.mode = Mode.LONG_BREAK;
      } else {
        this._state.mode = Mode.SHORT_BREAK;
      }
    } else {
      this._state.mode = Mode.WORK;
    }

    this._state.timerState = TIMER_STATES.IDLE;
    this._state.remainingSeconds = this._getModeDuration(this._state.mode);
    this._state.targetEndTime = null;

    this._emit('complete', { completedMode, nextMode: this._state.mode });
    this._emit('modeChange', { oldMode: completedMode, newMode: this._state.mode });
    this._emit('tick', this._tickData());

    // Auto-start
    if (completedMode === Mode.WORK && this._settings.autoStartBreaks) {
      this._scheduleAutoStart();
    } else if (completedMode !== Mode.WORK && this._settings.autoStartPomodoros) {
      this._scheduleAutoStart();
    }
  }

  _scheduleAutoStart() {
    setTimeout(() => {
      if (this._state.timerState === TIMER_STATES.IDLE) {
        this.start();
      }
    }, 1500);
  }

  // ── Stats ────────────────────────────────────────────────────
  _recordCompletedSession() {
    const today = new Date().toISOString().slice(0, 10);
    this._settings.totalCompletedSessions += 1;

    if (this._settings.todayDate !== today) {
      this._settings.todayDate = today;
      this._settings.todayCompletedSessions = 0;
    }
    this._settings.todayCompletedSessions += 1;
    this._saveSettings();
    this._emit('sessionRecorded', {
      today: this._settings.todayCompletedSessions,
      total: this._settings.totalCompletedSessions
    });
  }

  // ── Visibility recovery ──────────────────────────────────────
  handleVisibilityRestore() {
    if (this._state.timerState === TIMER_STATES.RUNNING) {
      const remaining = Math.max(0, Math.ceil((this._state.targetEndTime - Date.now()) / 1000));
      this._state.remainingSeconds = remaining;
      if (remaining <= 0) {
        this._onComplete();
      } else {
        this._emit('tick', this._tickData());
      }
    }
  }

  // ── Initialization ───────────────────────────────────────────
  init() {
    const today = new Date().toISOString().slice(0, 10);
    if (this._settings.todayDate === today) {
      this._state.completedSessions = this._settings.todayCompletedSessions % this._settings.longBreakInterval;
    }
    this._state.remainingSeconds = this._getModeDuration(this._state.mode);
    this._emit('modeChange', { oldMode: null, newMode: this._state.mode });
    this._emit('tick', this._tickData());
  }

  // ── Event system ─────────────────────────────────────────────
  on(event, callback) {
    if (!this._listeners[event]) this._listeners[event] = [];
    this._listeners[event].push(callback);
  }

  _emit(event, data) {
    (this._listeners[event] || []).forEach(cb => cb(data));
  }
}
