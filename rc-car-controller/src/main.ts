/**
 * main.ts — Application entry point.
 *
 * Wires together the BLE manager, D-pad inputs, keyboard controls,
 * speed slider, and UI telemetry.
 */

import { BLEManager, ConnectionState } from './bluetooth';
import './style.css';

/* ================================================================
   Direction mapping (matches ESP32 firmware)
   ================================================================ */
const Direction = {
  STOP: 0,
  FORWARD: 1,
  BACKWARD: 2,
  LEFT: 3,
  RIGHT: 4,
} as const;

type DirectionValue = (typeof Direction)[keyof typeof Direction];

const DIRECTION_LABELS: Record<number, string> = {
  [Direction.STOP]: '—',
  [Direction.FORWARD]: '↑ Forward',
  [Direction.BACKWARD]: '↓ Reverse',
  [Direction.LEFT]: '← Left',
  [Direction.RIGHT]: '→ Right',
};

/* ================================================================
   DOM references
   ================================================================ */

const connectBtn    = document.getElementById('connect-btn')!;
const connectText   = document.getElementById('connect-text')!;
const statusDot     = document.getElementById('status-dot')!;
const statusText    = document.getElementById('status-text')!;
const controller    = document.getElementById('controller')!;
const speedSlider   = document.getElementById('speed-slider') as HTMLInputElement;
const speedVal      = document.getElementById('speed-val')!;
const telDir        = document.getElementById('tel-dir')!;
const telSpeed      = document.getElementById('tel-speed')!;
const stopBtn       = document.getElementById('stop-btn')!;

const dpadBtns = document.querySelectorAll('.dpad-btn');

/* ================================================================
   State Variables
   ================================================================ */

const ble = new BLEManager();
let currentSpeedPercent = parseInt(speedSlider.value, 10); // 10-100%
let activeDirection: DirectionValue = Direction.STOP;
let lastSentDirection: DirectionValue = Direction.STOP;
let lastSentSpeed = 0;
let commandIntervalId: number | null = null;

/* ================================================================
   BLE connection handling
   ================================================================ */

connectBtn.addEventListener('click', async () => {
  if (ble.isConnected) {
    await ble.disconnect();
  } else {
    await ble.connect();
  }
});

ble.onConnectionChange((state: ConnectionState, name?: string) => {
  updateConnectionUI(state, name);
  if (state !== 'connected') {
    stopMovement();
  }
});

function updateConnectionUI(state: ConnectionState, name?: string): void {
  connectBtn.classList.remove('connected', 'connecting');
  statusDot.classList.remove('connected', 'connecting');

  switch (state) {
    case 'connected':
      connectText.textContent = 'Disconnect';
      connectBtn.classList.add('connected');
      statusDot.classList.add('connected');
      statusText.textContent = `Connected to ${name ?? 'RC-Car'}`;
      break;

    case 'connecting':
      connectText.textContent = 'Connecting…';
      connectBtn.classList.add('connecting');
      statusDot.classList.add('connecting');
      statusText.textContent = 'Scanning for RC-Car…';
      break;

    case 'disconnected':
    default:
      connectText.textContent = 'Connect';
      statusText.textContent = 'Not connected';
      break;
  }
}

/* ================================================================
   Command Sending & Loop (20 Hz)
   ================================================================ */

function startCommandLoop() {
  if (commandIntervalId !== null) return;
  
  // Send immediately first
  sendCurrentState(true);
  
  // Loop at 20 Hz (every 50ms) to maintain connection / safety timeout
  commandIntervalId = window.setInterval(() => {
    sendCurrentState(false);
  }, 50);
}

function stopCommandLoop() {
  if (commandIntervalId !== null) {
    clearInterval(commandIntervalId);
    commandIntervalId = null;
  }
  sendCurrentState(true); // force immediate STOP command
}

function sendCurrentState(force = false) {
  // Convert 0-100% to 0-255 speed byte
  const speedByte = activeDirection === Direction.STOP ? 0 : Math.round((currentSpeedPercent / 100) * 255);
  
  const isMoving = activeDirection !== Direction.STOP;
  const changed = activeDirection !== lastSentDirection || speedByte !== lastSentSpeed;
  
  // Send if forced, if state changed, or always if moving (heartbeat)
  if (force || isMoving || changed) {
    lastSentDirection = activeDirection;
    lastSentSpeed = speedByte;
    ble.sendCommand(activeDirection, speedByte);
  }
}

/* ================================================================
   D-Pad Button Handlers
   ================================================================ */

function handleButtonPress(dir: DirectionValue) {
  activeDirection = dir;
  controller.classList.add('active');
  updateTelemetryUI();
  startCommandLoop();
}

function handleButtonRelease(dir: DirectionValue) {
  if (activeDirection === dir) {
    activeDirection = Direction.STOP;
    controller.classList.remove('active');
    updateTelemetryUI();
    stopCommandLoop();
  }
}

function stopMovement() {
  activeDirection = Direction.STOP;
  controller.classList.remove('active');
  dpadBtns.forEach(btn => btn.classList.remove('active'));
  updateTelemetryUI();
  stopCommandLoop();
}

// Bind Touch / Mouse Events
dpadBtns.forEach(btn => {
  const dir = parseInt(btn.getAttribute('data-dir') || '0', 10) as DirectionValue;
  
  // Mouse down/up
  btn.addEventListener('mousedown', (e) => {
    e.preventDefault();
    btn.classList.add('active');
    handleButtonPress(dir);
  });
  
  btn.addEventListener('mouseup', () => {
    btn.classList.remove('active');
    handleButtonRelease(dir);
  });
  
  btn.addEventListener('mouseleave', () => {
    if (btn.classList.contains('active')) {
      btn.classList.remove('active');
      handleButtonRelease(dir);
    }
  });

  // Touch start/end
  btn.addEventListener('touchstart', (e) => {
    e.preventDefault();
    btn.classList.add('active');
    handleButtonPress(dir);
    if (navigator.vibrate) navigator.vibrate(15);
  }, { passive: false });

  btn.addEventListener('touchend', (e) => {
    e.preventDefault();
    btn.classList.remove('active');
    handleButtonRelease(dir);
  }, { passive: false });

  btn.addEventListener('touchcancel', (e) => {
    e.preventDefault();
    btn.classList.remove('active');
    handleButtonRelease(dir);
  }, { passive: false });
});

/* ================================================================
   Speed Slider Handling
   ================================================================ */

speedSlider.addEventListener('input', () => {
  currentSpeedPercent = parseInt(speedSlider.value, 10);
  speedVal.innerHTML = `${currentSpeedPercent}<span class="speed-unit">%</span>`;
  updateTelemetryUI();
  
  // If moving, immediately update speed
  if (activeDirection !== Direction.STOP) {
    sendCurrentState(true);
  }
});

/* ================================================================
   UI Updating
   ================================================================ */

function updateTelemetryUI() {
  telDir.textContent = DIRECTION_LABELS[activeDirection];
  telSpeed.innerHTML = `${activeDirection === Direction.STOP ? 0 : currentSpeedPercent}<span class="tel-unit">%</span>`;

  // Dynamic text color based on speed
  if (activeDirection !== Direction.STOP) {
    const hue = 190 - currentSpeedPercent * 0.6; // cyan to green-cyan
    telSpeed.style.color = `hsl(${hue}, 100%, 62%)`;
  } else {
    telSpeed.style.color = '';
  }
}

/* ================================================================
   Emergency stop
   ================================================================ */

stopBtn.addEventListener('click', () => {
  stopMovement();

  // Flash visual feedback
  stopBtn.classList.add('flash');
  setTimeout(() => stopBtn.classList.remove('flash'), 300);

  if (navigator.vibrate) navigator.vibrate(100);
});

/* ================================================================
   Keyboard Inputs (WASD / Arrows)
   ================================================================ */

const keyMap: Record<string, { dir: DirectionValue; elId: string }> = {
  ArrowUp:    { dir: Direction.FORWARD,  elId: 'btn-up' },
  w:          { dir: Direction.FORWARD,  elId: 'btn-up' },
  W:          { dir: Direction.FORWARD,  elId: 'btn-up' },
  
  ArrowDown:  { dir: Direction.BACKWARD, elId: 'btn-down' },
  s:          { dir: Direction.BACKWARD, elId: 'btn-down' },
  S:          { dir: Direction.BACKWARD, elId: 'btn-down' },
  
  ArrowLeft:  { dir: Direction.LEFT,     elId: 'btn-left' },
  a:          { dir: Direction.LEFT,     elId: 'btn-left' },
  A:          { dir: Direction.LEFT,     elId: 'btn-left' },
  
  ArrowRight: { dir: Direction.RIGHT,    elId: 'btn-right' },
  d:          { dir: Direction.RIGHT,    elId: 'btn-right' },
  D:          { dir: Direction.RIGHT,    elId: 'btn-right' },
};

document.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  
  if (e.key === ' ') {
    e.preventDefault();
    stopBtn.click();
    return;
  }
  
  const mapping = keyMap[e.key];
  if (mapping) {
    e.preventDefault();
    const btn = document.getElementById(mapping.elId);
    if (btn) btn.classList.add('active');
    handleButtonPress(mapping.dir);
  }
});

document.addEventListener('keyup', (e) => {
  const mapping = keyMap[e.key];
  if (mapping) {
    e.preventDefault();
    const btn = document.getElementById(mapping.elId);
    if (btn) btn.classList.remove('active');
    handleButtonRelease(mapping.dir);
  }
});

/* ================================================================
   Prevent default scrolling behavior on mobile touch interactions
   ================================================================ */

document.addEventListener('touchmove', (e) => {
  if (e.touches.length > 1) return; // Allow pinch zoom
  
  // Only block default scrolling if touch target is part of controller or stop button
  const target = e.target as HTMLElement;
  if (target.closest('#controller') || target.closest('#stop-btn') || target.closest('#speed-slider')) {
    e.preventDefault();
  }
}, { passive: false });
